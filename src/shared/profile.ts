/** Display labels and formatting helpers for STALZONE character profiles. */

const ALLIANCE_META: Record<string, { label: string; color: string }> = {
  stalker: { label: 'Сталкеры', color: '#38bdf8' },
  stalkers: { label: 'Сталкеры', color: '#38bdf8' },
  bandit: { label: 'Бандиты', color: '#f97316' },
  bandits: { label: 'Бандиты', color: '#f97316' },
  duty: { label: 'Долг', color: '#ef4444' },
  frontier: { label: 'Рубеж', color: '#ef4444' },
  freedom: { label: 'Свобода', color: '#22c55e' },
  rise: { label: 'Заря', color: '#22c55e' },
  merc: { label: 'Наёмники', color: '#3b82f6' },
  mercs: { label: 'Наёмники', color: '#3b82f6' },
  mercenary: { label: 'Наёмники', color: '#3b82f6' },
  mercenaries: { label: 'Наёмники', color: '#3b82f6' },
  covenant: { label: 'Завет', color: '#a855f7' },
  loners: { label: 'Одиночки', color: '#38bdf8' }
}

export const DEFAULT_ALLIANCE_COLOR = '#94a3b8'

/** True when the API value does not describe an alliance. */
export function isNoAlliance(value: string): boolean {
  const key = String(value || '').trim().toLowerCase()
  return !key || key === 'none' || key === 'null'
}

export function allianceLabel(value: string): string {
  const raw = String(value || '').trim()
  if (isNoAlliance(raw)) return 'Без группировки'
  return ALLIANCE_META[raw.toLowerCase()]?.label ?? raw
}

export function allianceColor(value: string): string {
  const key = String(value || '').trim().toLowerCase()
  return ALLIANCE_META[key]?.color ?? DEFAULT_ALLIANCE_COLOR
}

export type StatusTone = 'online' | 'offline' | 'unknown'

export function statusTone(value: string): StatusTone {
  const low = String(value || '').trim().toLowerCase()
  if (['online', 'in-game', 'ingame', 'true', '1'].includes(low)) return 'online'
  if (['offline', 'false', '0'].includes(low)) return 'offline'
  return 'unknown'
}

export function statusLabel(value: string): string {
  const raw = String(value || '').trim()
  if (!raw) return 'Статус неизвестен'
  const tone = statusTone(raw)
  if (tone === 'online') return 'В сети'
  if (tone === 'offline') return 'Не в сети'
  return raw
}

const CLAN_RANK_LABELS: Record<string, string> = {
  RECRUIT: 'Рекрут',
  COMMONER: 'Рядовой',
  SOLDIER: 'Боец',
  FIGHTER: 'Боец',
  SERGEANT: 'Сержант',
  OFFICER: 'Офицер',
  COLONEL: 'Полковник',
  LEADER: 'Лидер'
}

export function rankLabel(value: string): string {
  const raw = String(value || '').trim()
  if (!raw) return ''
  return CLAN_RANK_LABELS[raw.toUpperCase()] ?? raw
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Loose UUID check used to choose the `by-uuid` profile endpoint. */
export function isUuidLike(value: string): boolean {
  return UUID_RE.test(String(value || '').trim())
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * Parse an API timestamp into a Date. Timestamps without a timezone are
 * treated as UTC, matching the STALZONE API; numeric values may be seconds or
 * milliseconds since the Unix epoch.
 */
export function parseDateValue(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = Math.abs(value) < 1e11 ? value * 1000 : value
    const dt = new Date(ms)
    return Number.isNaN(dt.getTime()) ? null : dt
  }
  if (typeof value !== 'string') return null
  let text = value.trim()
  if (!text) return null
  if (/^\d{4}-\d{2}-\d{2} \d/.test(text)) text = text.replace(' ', 'T')
  if (/[zZ]$/.test(text)) text = `${text.slice(0, -1)}+00:00`
  const hasZone = /(?:[+-]\d{2}:?\d{2})$/.test(text)
  if (!hasZone) text += 'Z'
  const dt = new Date(text)
  return Number.isNaN(dt.getTime()) ? null : dt
}

function formatLocalDateTime(dt: Date, withTime: boolean): string {
  const date = `${pad2(dt.getDate())}.${pad2(dt.getMonth() + 1)}.${dt.getFullYear()}`
  if (!withTime) return date
  return `${date}, ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`
}

/**
 * Format an API date value for display. Date-only strings keep their calendar
 * date; timestamps are converted to the computer's local timezone.
 */
export function formatDateValue(
  value: unknown,
  opts: { time?: boolean; dateOnly?: boolean } = {}
): string | null {
  const withTime = opts.time !== false && !opts.dateOnly
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return null
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
    if (dateOnly) return `${dateOnly[3]}.${dateOnly[2]}.${dateOnly[1]}`
    const dt = parseDateValue(text)
    if (!dt) return null
    return formatLocalDateTime(dt, withTime)
  }
  const dt = parseDateValue(value)
  if (!dt) return null
  return formatLocalDateTime(dt, withTime)
}
