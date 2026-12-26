/** STALZONE emission (выброс) status from the official eapi.stalzone.net API. */
import { EmissionError } from './errors'

export const DEFAULT_BASE = 'https://eapi.stalzone.net'
export const DEFAULT_REGION = 'ru'
export const REGIONS = ['ru', 'eu', 'na', 'sea', 'nea'] as const
export const REQUEST_TIMEOUT_SECONDS = 20

export { EmissionError }

/** Monotonic clock in seconds (mirrors Python time.monotonic()). */
export function monotonicSeconds(): number {
  return performance.now() / 1000
}

/** Parse an ISO-8601 timestamp from the API into a UTC Date. */
export function parseDateTime(value: unknown): Date | null {
  if (typeof value !== 'string') return null
  let text = value.trim()
  if (!text) return null
  if (/[zZ]$/.test(text)) text = `${text.slice(0, -1)}+00:00`
  // Python's fromisoformat produces naive datetimes that are then treated as UTC;
  // JS Date parses timezone-less date-times as local time, so make them explicit.
  const hasZone = /(?:[+-]\d{2}:?\d{2}|[zZ])$/.test(text)
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text)
  if (!hasZone && !dateOnly) text += 'Z'
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed
}

export class EmissionData {
  readonly currentStart: Date | null
  readonly previousStart: Date | null
  readonly previousEnd: Date | null
  readonly reference: Date
  readonly monotonic: number

  constructor(init: {
    currentStart?: Date | null
    previousStart?: Date | null
    previousEnd?: Date | null
    reference?: Date
    monotonic?: number
  }) {
    this.currentStart = init.currentStart ?? null
    this.previousStart = init.previousStart ?? null
    this.previousEnd = init.previousEnd ?? null
    this.reference = init.reference ?? new Date()
    this.monotonic = init.monotonic ?? monotonicSeconds()
  }

  now(mono?: number): Date {
    const current = mono === undefined ? monotonicSeconds() : mono
    return new Date(this.reference.getTime() + Math.max(0, current - this.monotonic) * 1000)
  }

  get active(): boolean {
    return this.currentStart !== null
  }

  lastDuration(): number | null {
    if (this.previousStart && this.previousEnd) {
      return Math.max(0, (this.previousEnd.getTime() - this.previousStart.getTime()) / 1000)
    }
    return null
  }
}

export function parsePayload(
  payload: unknown,
  opts: { reference?: Date; monotonic?: number } = {}
): EmissionData {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new EmissionError('API вернул неожиданный ответ')
  }
  const data = payload as Record<string, unknown>
  const keys = Object.keys(data)
  if (keys.length && !keys.some((k) => ['currentStart', 'previousStart', 'previousEnd'].includes(k))) {
    throw new EmissionError('API вернул неожиданный ответ')
  }
  return new EmissionData({
    currentStart: parseDateTime(data.currentStart),
    previousStart: parseDateTime(data.previousStart),
    previousEnd: parseDateTime(data.previousEnd),
    reference: opts.reference ?? new Date(),
    monotonic: opts.monotonic ?? monotonicSeconds()
  })
}

/** Parse the Date header of a response. */
export function serverReference(headers: { get(name: string): string | null }): Date | null {
  const header = headers.get('date')
  if (!header) return null
  const parsed = new Date(header)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed
}

function transportErrorName(exc: unknown): string {
  if (exc instanceof Error) return exc.name || 'Error'
  return 'Error'
}

/** Request the current emission status from the official API. */
export async function fetchEmission(
  token: string,
  region = DEFAULT_REGION,
  base = DEFAULT_BASE,
  timeoutSeconds = REQUEST_TIMEOUT_SECONDS
): Promise<EmissionData> {
  const cleanToken = (token || '').trim()
  if (!cleanToken) throw new EmissionError('Не указан токен API STALZONE')
  const cleanRegion = (region || DEFAULT_REGION).trim().toLowerCase()
  const url = `${base.replace(/\/+$/, '')}/${cleanRegion}/emission`
  let response: Response
  let text: string
  try {
    response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        Accept: 'application/json',
        'User-Agent': 'ExboSwitch/1.0'
      },
      signal: AbortSignal.timeout(timeoutSeconds * 1000)
    })
    text = await response.text()
  } catch (exc) {
    throw new EmissionError(`Нет связи с API STALZONE (${transportErrorName(exc)})`)
  }
  const receivedMono = monotonicSeconds()
  if (response.status === 401 || response.status === 403) {
    throw new EmissionError(
      `Токен API отклонён (HTTP ${response.status}). Проверьте токен в настройках.`
    )
  }
  if (response.status === 429) {
    throw new EmissionError('Слишком много запросов к API STALZONE (HTTP 429).')
  }
  if (response.status >= 400) {
    throw new EmissionError(`API STALZONE вернул HTTP ${response.status}.`)
  }
  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new EmissionError('API STALZONE вернул не JSON')
  }
  const reference = serverReference(response.headers) || new Date()
  return parsePayload(payload, { reference, monotonic: receivedMono })
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** Elapsed stopwatch: "2:14" or "1:02:14". */
export function fmtClock(seconds: number): string {
  const total = Math.max(0, Math.trunc(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours) return `${hours}:${pad2(minutes)}:${pad2(secs)}`
  return `${minutes}:${pad2(secs)}`
}

/** Compact duration: "4 мин", "1 ч 5 мин", "42 с". */
export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return ''
  const total = Math.max(0, Math.trunc(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours) return minutes ? `${hours} ч ${minutes} мин` : `${hours} ч`
  if (minutes) return `${minutes} мин`
  return `${secs} с`
}

/** Detailed duration: "2 мин 14 с", "1 ч 5 мин", "42 с". */
export function fmtDurationLong(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return ''
  const total = Math.max(0, Math.trunc(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const parts: string[] = []
  if (hours) parts.push(`${hours} ч`)
  if (minutes || (hours && secs)) parts.push(`${minutes} мин`)
  if (secs && !hours) parts.push(`${secs} с`)
  return parts.join(' ') || '0 с'
}

/** How long ago: "только что", "12 мин назад", "1 ч 54 мин назад". */
export function fmtAgo(seconds: number): string {
  const total = Math.max(0, Math.trunc(seconds))
  if (total < 5) return 'только что'
  if (total < 60) return `${total} с назад`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes} мин назад`
  let hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    hours = hours % 24
    return hours ? `${days} дн ${hours} ч назад` : `${days} дн назад`
  }
  return remMinutes ? `${hours} ч ${remMinutes} мин назад` : `${hours} ч назад`
}

/** Format a UTC instant in the computer's local timezone. */
export function formatLocal(
  dt: Date | null | undefined,
  opts: { seconds?: boolean; reference?: Date | null } = {}
): string {
  if (!dt) return '—'
  const fmtTime = (d: Date, withSeconds: boolean): string =>
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}${withSeconds ? `:${pad2(d.getSeconds())}` : ''}`
  let text = fmtTime(dt, Boolean(opts.seconds))
  if (opts.reference && dt.toDateString() !== opts.reference.toDateString()) {
    text = `${pad2(dt.getDate())}.${pad2(dt.getMonth() + 1)} ${text}`
  }
  return text
}
