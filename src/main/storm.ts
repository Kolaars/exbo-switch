/** STALZONE snowstorm (снежная буря) status from the public lunar-zone.ru tracker. */
import { StormError } from './errors'
import { monotonicSeconds, serverReference } from './emission'

export const DEFAULT_BASE = 'https://lunar-zone.ru'
export const DEFAULT_REGION = 'ru'
export const REGIONS = ['ru', 'eu'] as const
export const REQUEST_TIMEOUT_SECONDS = 15

export const PHASE_PREPARATION = 'PREPARATION'
export const PHASE_ACTIVE = 'ACTIVE'
export const PHASE_ENDING = 'ENDING'
export const STORM_PHASES: readonly string[] = [PHASE_PREPARATION, PHASE_ACTIVE, PHASE_ENDING]

/** The tracker's status is considered confirmed when the agent is online and updated <15 s ago. */
export const AGENT_LIVE_MS = 15_000

const MIN_EPOCH_MS = 1_000_000_000_000 // 2001-09-09
const MAX_EPOCH_MS = 4_102_444_800_000 // 2100-01-01

// Observed pattern (December 2026): a storm lasts 30 min + 20 s buildup + 20 s fade-out;
// the next storm starts ~70.5 min after the previous one ended; an emission resets the
// schedule and a storm starts 3–6 min after the emission ends (emission lasts 4 min).
export const STORM_GAP_SECONDS = 70.5 * 60
export const STORM_TOTAL_SECONDS = 30 * 60 + 40
export const EMISSION_DURATION_SECONDS = 4 * 60
export const EMISSION_TO_STORM_SECONDS = 4.5 * 60

export { StormError }

const HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
  Referer: 'https://lunar-zone.ru/snowstorm/tracking',
  Origin: 'https://lunar-zone.ru',
  'Sec-Fetch-Site': 'same-origin',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Dest': 'empty',
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache'
}

export class StormData {
  region: string
  phase: string | null
  hasData: boolean
  agentLive: boolean
  fresh: boolean
  agentOnline: boolean
  gameConnected: boolean
  known: boolean
  waitingForUpdate: boolean
  startedAt: Date | null
  expectedEndAt: Date | null
  forecastAt: Date | null
  probabilityPercent: number | null
  lastStartedAt: Date | null
  lastEndedAt: Date | null
  updatedAt: Date | null
  phaseChangedAt: Date | null
  nextWindow: [Date, Date] | null
  reference: Date
  monotonic: number

  constructor(init: Partial<StormData> = {}) {
    this.region = init.region ?? DEFAULT_REGION
    this.phase = init.phase ?? null
    this.hasData = init.hasData ?? false
    this.agentLive = init.agentLive ?? false
    this.fresh = init.fresh ?? false
    this.agentOnline = init.agentOnline ?? false
    this.gameConnected = init.gameConnected ?? false
    this.known = init.known ?? false
    this.waitingForUpdate = init.waitingForUpdate ?? false
    this.startedAt = init.startedAt ?? null
    this.expectedEndAt = init.expectedEndAt ?? null
    this.forecastAt = init.forecastAt ?? null
    this.probabilityPercent = init.probabilityPercent ?? null
    this.lastStartedAt = init.lastStartedAt ?? null
    this.lastEndedAt = init.lastEndedAt ?? null
    this.updatedAt = init.updatedAt ?? null
    this.phaseChangedAt = init.phaseChangedAt ?? null
    this.nextWindow = init.nextWindow ?? null
    this.reference = init.reference ?? new Date(0)
    this.monotonic = init.monotonic ?? 0
  }

  now(mono?: number): Date {
    const current = mono === undefined ? monotonicSeconds() : mono
    return new Date(this.reference.getTime() + Math.max(0, current - this.monotonic) * 1000)
  }

  get stormActive(): boolean {
    return this.phase === PHASE_ACTIVE
  }

  get storming(): boolean {
    return this.phase !== null && STORM_PHASES.includes(this.phase)
  }
}

function toMs(value: unknown): number | null {
  if (typeof value === 'boolean' || typeof value !== 'number') return null
  if (!Number.isFinite(value) || value < MIN_EPOCH_MS || value > MAX_EPOCH_MS) return null
  return Math.trunc(value)
}

function msToDate(ms: number | null | undefined): Date | null {
  if (ms === null || ms === undefined) return null
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return null
  return d
}

function parsePhase(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const phase = value.trim().toUpperCase()
  return STORM_PHASES.includes(phase) ? phase : null
}

function parseWindow(value: unknown): [number, number] | null {
  if (Array.isArray(value) && value.length === 2) {
    const start = toMs(value[0])
    const end = toMs(value[1])
    if (start !== null && end !== null) return [start, end]
  }
  return null
}

function parsePercent(value: unknown): number | null {
  if (typeof value === 'boolean' || typeof value !== 'number') return null
  if (!Number.isFinite(value) || value < 0 || value > 100) return null
  return Math.round(value)
}

/**
 * Whether a timeline that is not `agent_live` still fits the clock.
 * Exported for unit tests.
 */
export function timelineWindowUsable(
  phase: string | null,
  startedMs: number | null,
  forecastMs: number | null,
  expectedEndMs: number | null,
  nowMs: number
): boolean {
  if (phase === PHASE_PREPARATION) {
    if (startedMs !== null) {
      const elapsed = nowMs - startedMs
      return elapsed >= -5_000 && elapsed <= 120_000
    }
    if (forecastMs !== null) {
      const until = forecastMs - nowMs
      return until >= -120_000 && until <= 120_000
    }
    return false
  }
  if (phase === PHASE_ACTIVE) {
    const maxMs = Math.trunc((STORM_TOTAL_SECONDS + 10 * 60) * 1000)
    const endSlackMs = 2 * 60_000
    if (startedMs !== null) {
      const elapsed = nowMs - startedMs
      if (!(elapsed >= -5_000 && elapsed <= maxMs)) return false
      if (expectedEndMs !== null && expectedEndMs < nowMs - endSlackMs) return false
      return true
    }
    if (expectedEndMs !== null) {
      return expectedEndMs >= nowMs - endSlackMs && expectedEndMs <= nowMs + maxMs
    }
    return false
  }
  if (phase === PHASE_ENDING) {
    if (expectedEndMs !== null) return Math.abs(expectedEndMs - nowMs) <= 120_000
    return false
  }
  // No phase: only a pending (or just missed) forecast/expected end is useful.
  const markerMs = forecastMs !== null ? forecastMs : expectedEndMs
  return markerMs !== null && markerMs > nowMs - 120_000
}

export interface ParseStormOptions {
  reference?: Date
  monotonic?: number
}

/** Parse a `/web-api/snowstorm/status` response for one region. */
export function parseStatus(payload: unknown, region = DEFAULT_REGION, opts: ParseStormOptions = {}): StormData {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new StormError('Трекер снежной бури вернул неожиданный ответ')
  }
  const root = payload as Record<string, any>
  if (!['regions', 'server_time', 'phase', 'known', 'timeline'].some((k) => k in root)) {
    throw new StormError('Трекер снежной бури вернул неожиданный ответ')
  }

  const regionKey = (region || DEFAULT_REGION).trim().toUpperCase()
  const regions = root.regions
  let regionObj: Record<string, any> | null = null
  if (regions && typeof regions === 'object' && !Array.isArray(regions)) {
    const candidate = (regions as Record<string, any>)[regionKey]
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      regionObj = candidate as Record<string, any>
    }
  }
  if (!regionObj) {
    // The tracker repeats the RU state at the top level as a fallback.
    regionObj = regionKey === 'RU' ? root : {}
  }

  const serverMs = toMs(root.server_time)
  const fallbackRef = opts.reference ?? new Date()
  const nowMs = serverMs !== null ? serverMs : Math.trunc(fallbackRef.getTime())
  const refDt = msToDate(serverMs) ?? fallbackRef

  const known = Boolean(regionObj.known)
  const fresh = Boolean(regionObj.fresh)
  const agentOnline = Boolean(regionObj.agent_online)
  const gameConnected = Boolean(regionObj.game_connected)
  const updatedMs = toMs(regionObj.updated_at)
  const startedMs = toMs(regionObj.started_at)
  const expectedEndRaw = toMs(regionObj.expected_end_at)
  const rawPhase = parsePhase(regionObj.phase)
  const lastStartedMs = toMs(regionObj.last_started_at)
  const lastEndedMs = toMs(regionObj.last_ended_at)
  const phaseChangedMs = toMs(regionObj.phase_changed_at)

  const agentRecent = agentOnline && updatedMs !== null && nowMs - updatedMs < AGENT_LIVE_MS
  const agentLive = fresh && agentRecent

  let timeline: Record<string, any> | null = null
  if (regionObj.timeline && typeof regionObj.timeline === 'object' && !Array.isArray(regionObj.timeline)) {
    timeline = regionObj.timeline as Record<string, any>
  }

  let forecastMs: number | null = null
  let expectedEndMs: number | null = null
  let nextWindow: [number, number] | null = null
  let probability: number | null = null
  let waiting = false
  let effPhase: string | null = null
  let hasData: boolean

  if (timeline !== null) {
    effPhase = parsePhase(timeline.phase)
    forecastMs = toMs(timeline.forecast_at)
    expectedEndMs = toMs(timeline.expected_end_at)
    probability = parsePercent(timeline.probability_percent)
    waiting = Boolean(timeline.waiting_for_update)
    hasData = Boolean(effPhase || forecastMs !== null || expectedEndMs !== null || agentLive)
    if (hasData && !agentLive) {
      // A cached timeline kept by the tracker after its observer went offline:
      // ignore it once its phase/forecast no longer fits the clock.
      hasData = timelineWindowUsable(effPhase, startedMs, forecastMs, expectedEndMs, nowMs)
    }
  } else {
    effPhase = rawPhase
    if (agentLive && (rawPhase === null || rawPhase === PHASE_PREPARATION)) {
      forecastMs = toMs(regionObj.forecast_at)
    }
    if (agentLive) {
      probability = parsePercent(regionObj.probability_percent)
      nextWindow = parseWindow(regionObj.next_window)
    }
    hasData =
      agentLive ||
      (agentRecent &&
        known &&
        gameConnected &&
        (rawPhase === PHASE_ACTIVE || rawPhase === PHASE_ENDING) &&
        startedMs !== null &&
        expectedEndRaw !== null &&
        expectedEndRaw > nowMs)
    if (hasData) expectedEndMs = expectedEndRaw
    waiting = Boolean(regionObj.waiting_for_update)
  }

  const phase = hasData ? effPhase : null
  let windowDt: [Date, Date] | null = null
  if (nextWindow !== null) {
    const first = msToDate(nextWindow[0])
    const second = msToDate(nextWindow[1])
    if (first && second) windowDt = [first, second]
  }

  return new StormData({
    region: regionKey.toLowerCase(),
    phase,
    hasData,
    agentLive,
    fresh,
    agentOnline,
    gameConnected,
    known,
    waitingForUpdate: waiting,
    startedAt: hasData ? msToDate(startedMs) : null,
    expectedEndAt: hasData ? msToDate(expectedEndMs) : null,
    forecastAt: hasData ? msToDate(forecastMs) : null,
    probabilityPercent: hasData ? probability : null,
    lastStartedAt: msToDate(lastStartedMs),
    lastEndedAt: msToDate(lastEndedMs),
    updatedAt: msToDate(updatedMs),
    phaseChangedAt: msToDate(phaseChangedMs),
    nextWindow: windowDt,
    reference: refDt,
    monotonic: opts.monotonic ?? monotonicSeconds()
  })
}

/** Request the snowstorm status from the public Lunar tracker. */
export async function fetchStorm(
  region = DEFAULT_REGION,
  base = DEFAULT_BASE,
  timeoutSeconds = REQUEST_TIMEOUT_SECONDS
): Promise<StormData> {
  const cleanRegion = (region || DEFAULT_REGION).trim().toLowerCase()
  if (cleanRegion !== 'ru' && cleanRegion !== 'eu') {
    throw new StormError(
      `Регион ${cleanRegion.toUpperCase()} не поддерживается трекером снежной бури (есть RU и EU)`
    )
  }
  const url = `${base.replace(/\/+$/, '')}/web-api/snowstorm/status`
  let response: Response
  let text: string
  try {
    response = await fetch(url, {
      headers: { ...HEADERS },
      signal: AbortSignal.timeout(timeoutSeconds * 1000)
    })
    text = await response.text()
  } catch (exc) {
    const name = exc instanceof Error ? exc.name || 'Error' : 'Error'
    throw new StormError(`Нет связи с трекером снежной бури (${name})`)
  }
  const receivedMono = monotonicSeconds()
  if (response.status === 429) {
    throw new StormError('Слишком много запросов к трекеру снежной бури (HTTP 429).')
  }
  if (response.status >= 400) {
    throw new StormError(`Трекер снежной бури вернул HTTP ${response.status}.`)
  }
  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new StormError('Трекер снежной бури вернул не JSON')
  }
  const reference = serverReference(response.headers) || new Date()
  return parseStatus(payload, cleanRegion, { reference, monotonic: receivedMono })
}

// ---------------------------------------------------------------------------
// Local reference estimate (used when the tracker has no live forecast)
// ---------------------------------------------------------------------------

/**
 * Reference start (preparation phase) of the next snowstorm.
 * Between emissions the next storm starts ~70.5 min after the previous one ended.
 * An emission resets the schedule: the first storm after it starts ~4.5 min after
 * the emission ends (emission lasts 4 min).
 */
export function estimateNextStart(lastEndedAt: Date | null, emissionStart?: Date | null): Date | null {
  let estimate: Date | null = null
  if (lastEndedAt) {
    estimate = new Date(lastEndedAt.getTime() + STORM_GAP_SECONDS * 1000)
  }
  if (emissionStart && (!lastEndedAt || emissionStart.getTime() > lastEndedAt.getTime())) {
    estimate = new Date(emissionStart.getTime() + (EMISSION_DURATION_SECONDS + EMISSION_TO_STORM_SECONDS) * 1000)
  }
  return estimate
}
