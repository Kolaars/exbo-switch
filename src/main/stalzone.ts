/** STALZONE character profile, clan and stats from the official eapi.stalzone.net API. */
import { buildCharacterStats } from '../shared/stats'
import { isUuidLike } from '../shared/profile'
import type {
  CharacterClanView,
  CharacterProfileView,
  CharacterSummary,
  ClanMemberView,
  StalzoneClanInfo
} from '../shared/types'
import { StalzoneError } from './errors'

export const STALZONE_BASE = 'https://eapi.stalzone.net'
export const STALZONE_DEFAULT_REGION = 'ru'
export const STALZONE_REGIONS = ['ru', 'eu', 'na', 'sea', 'nea'] as const
export const STALZONE_TIMEOUT_SECONDS = 20
const USER_AGENT = 'ExboSwitch/1.0'

export { StalzoneError }

export interface StalzoneRequestOptions {
  base?: string
  timeoutSeconds?: number
}

export type ProfileLookup = { name: string; uuid?: never } | { uuid: string; name?: never }

type AuthKind = 'app' | 'user'

interface RequestSpec {
  token: string
  path: string
  what: string
  auth: AuthKind
  notFound?: string
  authHint?: string
  base?: string
  timeoutSeconds?: number
}

// ---------------------------------------------------------------------------
// Small parsing helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = textOf(value)
    if (text) return text
  }
  return ''
}

function firstRecord(...values: unknown[]): Record<string, unknown> | null {
  for (const value of values) {
    if (isRecord(value)) return value
  }
  return null
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const text = value.trim().replace(/\s+/g, '').replace(',', '.')
    if (!text) return null
    const n = Number(text)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** Keep API timestamps as trimmed strings; numeric epochs become ISO strings. */
function normalizeTimestamp(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = Math.abs(value) < 1e11 ? value * 1000 : value
    const dt = new Date(ms)
    return Number.isNaN(dt.getTime()) ? '' : dt.toISOString()
  }
  return ''
}

function allianceText(value: unknown): string {
  if (isRecord(value)) {
    return firstText(value.id, value.code, value.name, value.label, value.title)
  }
  return firstText(value)
}

function statusText(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'online' : 'offline'
  if (isRecord(value)) {
    return firstText(value.id, value.value, value.name, value.status, value.state)
  }
  return firstText(value)
}

function parseStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string') {
      const text = item.trim()
      if (text) out.push(text)
      continue
    }
    if (isRecord(item)) {
      const text = firstText(item.id, item.uuid, item.name, item.achievement, item.code)
      if (text) out.push(text)
    }
  }
  return out
}

/**
 * Find the first object that has at least one of the expected keys, unwrapping
 * common envelopes such as `{ data: ... }` or `{ result: { profile: ... } }`.
 */
function unwrapObject(
  payload: unknown,
  keys: string[],
  wrappers: string[],
  depth = 3
): Record<string, unknown> | null {
  let current: unknown = payload
  for (let i = 0; i < depth; i++) {
    if (!isRecord(current)) return null
    const obj = current
    if (keys.some((key) => key in obj)) return obj
    let next: unknown
    for (const wrapper of wrappers) {
      if (isRecord(obj[wrapper])) {
        next = obj[wrapper]
        break
      }
    }
    if (next === undefined) return null
    current = next
  }
  return isRecord(current) && keys.some((key) => key in current) ? current : null
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

function requireToken(token: string): string {
  const clean = String(token || '').trim()
  if (!clean) {
    throw new StalzoneError('Не указан токен API STALZONE. Укажите его в настройках.', {
      code: 'token'
    })
  }
  return clean
}

export function normalizeRegion(region: string | undefined | null): string {
  const clean = String(region || '').trim().toLowerCase()
  return clean || STALZONE_DEFAULT_REGION
}

function authRequirement(auth: AuthKind): string {
  return auth === 'app'
    ? 'токен приложения STALZONE API (AppAuth)'
    : 'пользовательский токен STALZONE API (UserAuth)'
}

/** Remove token-like strings from an error body before showing it to the user. */
function sanitizeDetail(detail: string, token: string): string {
  let text = String(detail || '')
  if (token) text = text.split(token).join('***')
  return text
    .replace(/\b[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '***')
    .slice(0, 180)
}

function apiErrorDetail(text: string, token: string): string {
  const trimmed = String(text || '').trim()
  if (!trimmed || trimmed.startsWith('<')) return ''
  let raw = ''
  try {
    const payload = JSON.parse(trimmed) as unknown
    if (isRecord(payload)) {
      raw = firstText(payload.message, payload.error, payload.detail, payload.title)
      if (!raw && isRecord(payload.error)) {
        raw = firstText(payload.error.message, payload.error.detail, payload.error.code)
      }
      if (!raw) {
        const errors = payload.errors
        if (Array.isArray(errors) && errors.length) {
          const first = errors[0]
          raw = isRecord(first)
            ? firstText(first.message, first.detail, first.msg)
            : firstText(first)
        }
      }
    }
  } catch {
    raw = trimmed.replace(/\s+/g, ' ')
  }
  return sanitizeDetail(raw, token)
}

async function requestText(spec: RequestSpec): Promise<string> {
  const token = requireToken(spec.token)
  const base = String(spec.base || STALZONE_BASE).replace(/\/+$/, '')
  const url = `${base}/${spec.path.replace(/^\/+/, '')}`
  const timeoutMs = (spec.timeoutSeconds ?? STALZONE_TIMEOUT_SECONDS) * 1000
  let response: Response
  let text: string
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'User-Agent': USER_AGENT
      },
      signal: AbortSignal.timeout(timeoutMs)
    })
    text = await response.text()
  } catch (exc) {
    const name = exc instanceof Error ? exc.name || 'Error' : 'Error'
    throw new StalzoneError(`Нет связи с API STALZONE (${name})`, { code: 'network' })
  }
  const status = response.status
  if (status === 401 || status === 403) {
    const prefix =
      status === 401
        ? 'Токен STALZONE API отклонён (HTTP 401)'
        : 'Недостаточно прав токена STALZONE API (HTTP 403)'
    const hint = spec.authHint ? ` ${spec.authHint}` : ''
    throw new StalzoneError(
      `${prefix}: ${spec.what} требует ${authRequirement(spec.auth)}.${hint} Проверьте токен в настройках.`,
      { status, code: status === 401 ? 'auth' : 'forbidden' }
    )
  }
  if (status === 404) {
    throw new StalzoneError(spec.notFound ?? `${spec.what}: не найдено (HTTP 404).`, {
      status,
      code: 'not-found'
    })
  }
  if (status === 429) {
    throw new StalzoneError(
      'Слишком много запросов к API STALZONE (HTTP 429). Подождите немного и повторите.',
      { status, code: 'rate-limit' }
    )
  }
  if (status === 400 || status === 422) {
    const detail = apiErrorDetail(text, token)
    const baseMessage =
      status === 400
        ? 'API STALZONE отклонил запрос (HTTP 400)'
        : 'API STALZONE отклонил параметры запроса (HTTP 422)'
    throw new StalzoneError(detail ? `${baseMessage}: ${detail}` : `${baseMessage}.`, {
      status,
      code: status === 400 ? 'bad-request' : 'unprocessable'
    })
  }
  if (status < 200 || status >= 300) {
    throw new StalzoneError(`API STALZONE вернул HTTP ${status} (${spec.what}).`, {
      status,
      code: 'http'
    })
  }
  return text
}

function parseJsonBody(text: string, what: string, emptyMessage: string): unknown {
  const trimmed = String(text || '').trim()
  if (!trimmed) {
    throw new StalzoneError(emptyMessage, { status: 200, code: 'empty' })
  }
  try {
    return JSON.parse(trimmed)
  } catch {
    throw new StalzoneError(`API STALZONE вернул некорректный JSON (${what}).`, {
      status: 200,
      code: 'parse'
    })
  }
}

// ---------------------------------------------------------------------------
// Clan info
// ---------------------------------------------------------------------------

function parseClanFields(source: Record<string, unknown>, fallbackId = ''): StalzoneClanInfo {
  const leaderRaw = source.leader
  const leader = isRecord(leaderRaw)
    ? firstText(leaderRaw.name, leaderRaw.username, leaderRaw.login, leaderRaw.nickname)
    : firstText(leaderRaw)
  return {
    id: firstText(source.id, source.uuid, source.clanId, source.clan_id, fallbackId),
    name: firstText(source.name, source.title),
    tag: firstText(source.tag, source.shortName, source.short_name),
    level: numberOrNull(source.level),
    levelPoints: numberOrNull(source.levelPoints ?? source.level_points),
    registrationTime: normalizeTimestamp(
      source.registrationTime ??
        source.registration_time ??
        source.createdAt ??
        source.creationTime
    ),
    alliance: allianceText(source.alliance),
    description: firstText(source.description, source.desc),
    leader,
    memberCount: numberOrNull(
      source.memberCount ?? source.member_count ?? source.membersCount
    )
  }
}

function hasClanIdentity(info: StalzoneClanInfo): boolean {
  return Boolean(info.id || info.name || info.tag)
}

/** Parse GET /{region}/clan/{id}/info (also accepts wrapped envelopes). */
export function parseClanInfoPayload(payload: unknown, fallbackId = ''): StalzoneClanInfo {
  const record = unwrapObject(
    payload,
    ['id', 'name', 'tag', 'level', 'levelPoints', 'memberCount', 'leader', 'description'],
    ['data', 'result', 'clan', 'info']
  )
  if (!record) {
    throw new StalzoneError('API STALZONE вернул неожиданный ответ информации о клане.', {
      status: 200,
      code: 'parse'
    })
  }
  const info = parseClanFields(record, fallbackId)
  if (!hasClanIdentity(info)) {
    throw new StalzoneError('API STALZONE вернул неожиданный ответ информации о клане.', {
      status: 200,
      code: 'parse'
    })
  }
  return info
}

// ---------------------------------------------------------------------------
// Character profile
// ---------------------------------------------------------------------------

function parseEmbeddedClan(raw: unknown): CharacterClanView | null {
  if (typeof raw === 'string') {
    const id = raw.trim()
    if (!id) return null
    return {
      ...parseClanFields({ id }),
      memberRank: '',
      memberJoinTime: '',
      members: [],
      membersLoaded: false,
      membersError: ''
    }
  }
  if (!isRecord(raw)) return null
  const infoBlock = isRecord(raw.info) ? raw.info : raw
  const clanSource = infoBlock === raw ? raw : { ...raw, ...infoBlock }
  const info = parseClanFields(
    clanSource,
    firstText(raw.id, raw.uuid, raw.clanId, raw.clan_id)
  )
  if (!hasClanIdentity(info)) return null
  const memberBlock = isRecord(raw.member) ? raw.member : raw
  return {
    ...info,
    memberRank: firstText(
      memberBlock.rank,
      memberBlock.memberRole,
      memberBlock.role,
      memberBlock.member_rank
    ),
    memberJoinTime: normalizeTimestamp(
      memberBlock.joinTime ?? memberBlock.join_time ?? memberBlock.joinedAt ?? memberBlock.joined_at
    ),
    members: [],
    membersLoaded: false,
    membersError: ''
  }
}

const PROFILE_KEYS = [
  'username',
  'uuid',
  'status',
  'alliance',
  'lastLogin',
  'displayedAchievements',
  'clan',
  'stats'
]

function unexpectedProfile(): StalzoneError {
  return new StalzoneError('API STALZONE вернул неожиданный ответ профиля.', {
    status: 200,
    code: 'parse'
  })
}

/**
 * Parse CharacterProfileData. Tolerant to missing optional fields, alternate
 * field spellings and simple envelopes; stats are formatted via the offline
 * reference in shared/stats.ts.
 */
export function parseCharacterProfile(
  payload: unknown,
  region = STALZONE_DEFAULT_REGION
): CharacterProfileView {
  const record = unwrapObject(payload, PROFILE_KEYS, ['data', 'result', 'profile', 'character'])
  if (!record) throw unexpectedProfile()
  const rawStats = record.stats ?? record.statistics ?? []
  return {
    region: normalizeRegion(region),
    username: firstText(record.username, record.name, record.nickname, record.login),
    uuid: firstText(record.uuid, record.characterId, record.character_id, record.id),
    status: statusText(record.status ?? record.state),
    alliance: allianceText(record.alliance),
    lastLogin: normalizeTimestamp(
      record.lastLogin ?? record.last_login ?? record.lastSeen ?? record.lastSeenAt
    ),
    displayedAchievements: parseStringList(
      record.displayedAchievements ?? record.displayed_achievements
    ),
    clan: parseEmbeddedClan(record.clan),
    stats: buildCharacterStats(rawStats),
    warnings: []
  }
}

export async function fetchCharacterProfile(
  token: string,
  regionInput: string | undefined,
  lookup: ProfileLookup,
  opts: StalzoneRequestOptions = {}
): Promise<CharacterProfileView> {
  requireToken(token)
  const region = normalizeRegion(regionInput)
  const uuid = String(lookup.uuid ?? '').trim()
  const name = String(lookup.name ?? '').trim()
  let path: string
  let notFound: string
  if (uuid) {
    if (!isUuidLike(uuid)) {
      throw new StalzoneError('Некорректный UUID персонажа.', { code: 'bad-request' })
    }
    path = `${region}/character/by-uuid/${encodeURIComponent(uuid)}/profile`
    notFound = `Персонаж с UUID ${uuid} не найден в регионе ${region.toUpperCase()} (HTTP 404).`
  } else if (name) {
    path = `${region}/character/by-name/${encodeURIComponent(name)}/profile`
    notFound = `Персонаж «${name}» не найден в регионе ${region.toUpperCase()} (HTTP 404).`
  } else {
    throw new StalzoneError('Укажите имя персонажа или UUID.', { code: 'bad-request' })
  }
  const text = await requestText({
    token,
    path,
    what: 'Профиль персонажа',
    auth: 'app',
    notFound,
    base: opts.base,
    timeoutSeconds: opts.timeoutSeconds
  })
  const payload = parseJsonBody(
    text,
    'профиля персонажа',
    `API STALZONE вернул пустой ответ профиля (HTTP 200). Возможно, персонаж не найден в регионе ${region.toUpperCase()} или профиль скрыт — это известная особенность API.`
  )
  const profile = parseCharacterProfile(payload, region)
  if (!profile.username && name) profile.username = name
  if (!profile.uuid && uuid) profile.uuid = uuid
  return profile
}

// ---------------------------------------------------------------------------
// Characters list
// ---------------------------------------------------------------------------

const SUMMARY_LIST_KEYS = ['characters', 'items', 'data', 'result', 'list']

function collectList(payload: unknown, keys: string[], depth = 3): unknown[] | null {
  if (Array.isArray(payload)) return payload
  if (!isRecord(payload) || depth <= 0) return null
  for (const key of keys) {
    if (Array.isArray(payload[key])) return payload[key] as unknown[]
  }
  for (const wrapper of ['data', 'result', 'response']) {
    if (wrapper in payload) {
      const nested = collectList(payload[wrapper], keys, depth - 1)
      if (nested) return nested
    }
  }
  const entries = Object.entries(payload)
  if (entries.length && entries.every(([, value]) => isRecord(value))) {
    return entries.map(([key, value]) => ({ __key: key, ...(value as Record<string, unknown>) }))
  }
  return null
}

/**
 * Parse GET /{region}/characters. Accepts a plain array, an object with a
 * known list key, wrappers like { data: ... } or an id-keyed map of objects.
 */
export function parseCharacterSummaries(payload: unknown): CharacterSummary[] {
  const items = collectList(payload, SUMMARY_LIST_KEYS)
  if (!items) {
    throw new StalzoneError('API STALZONE вернул неожиданный ответ списка персонажей.', {
      status: 200,
      code: 'parse'
    })
  }
  const out: CharacterSummary[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (!isRecord(item)) continue
    const info = firstRecord(item.information, item.info, item.character) ?? item
    const rawClan = isRecord(item.clan) ? item.clan : null
    const clanInfo = rawClan ? firstRecord(rawClan.info) ?? rawClan : null
    const fallbackKey = firstText(item.__key)
    const rawUuid = firstText(
      item.uuid,
      item.characterId,
      item.character_id,
      info.uuid,
      info.characterId,
      info.character_id,
      info.id,
      fallbackKey
    )
    const uuid = isUuidLike(rawUuid) ? rawUuid : ''
    const id = firstText(info.id, item.id, item.characterId, item.character_id, fallbackKey, rawUuid)
    const name = firstText(info.name, item.name, item.username, item.nickname)
    if (!name && !id && !uuid) continue
    const dedupeKey = (uuid || id || name).toLowerCase()
    if (dedupeKey && seen.has(dedupeKey)) continue
    if (dedupeKey) seen.add(dedupeKey)
    const createdTime = normalizeTimestamp(
      info.creationTime ??
        info.createdAt ??
        info.created_at ??
        item.creationTime ??
        item.createdAt ??
        item.created_at
    )
    out.push({
      id: id || uuid || name,
      uuid,
      name: name || id || uuid,
      clanName: clanInfo ? firstText(clanInfo.name, clanInfo.title) : '',
      clanTag: clanInfo ? firstText(clanInfo.tag, clanInfo.shortName) : '',
      createdTime
    })
  }
  return out
}

export async function fetchCharacters(
  token: string,
  regionInput: string = STALZONE_DEFAULT_REGION,
  opts: StalzoneRequestOptions = {}
): Promise<CharacterSummary[]> {
  requireToken(token)
  const region = normalizeRegion(regionInput)
  const text = await requestText({
    token,
    path: `${region}/characters`,
    what: 'Список персонажей',
    auth: 'user',
    notFound: `Список персонажей не найден в регионе ${region.toUpperCase()} (HTTP 404).`,
    base: opts.base,
    timeoutSeconds: opts.timeoutSeconds
  })
  const payload = parseJsonBody(
    text,
    'списка персонажей',
    'API STALZONE вернул пустой ответ списка персонажей (HTTP 200).'
  )
  return parseCharacterSummaries(payload)
}

// ---------------------------------------------------------------------------
// Clan info / members requests
// ---------------------------------------------------------------------------

export async function fetchClanInfo(
  token: string,
  regionInput: string | undefined,
  clanId: string,
  opts: StalzoneRequestOptions = {}
): Promise<StalzoneClanInfo> {
  requireToken(token)
  const region = normalizeRegion(regionInput)
  const id = String(clanId || '').trim()
  if (!id) throw new StalzoneError('Не указан идентификатор клана.', { code: 'bad-request' })
  const text = await requestText({
    token,
    path: `${region}/clan/${encodeURIComponent(id)}/info`,
    what: 'Информация о клане',
    auth: 'app',
    notFound: `Клан ${id} не найден в регионе ${region.toUpperCase()} (HTTP 404).`,
    base: opts.base,
    timeoutSeconds: opts.timeoutSeconds
  })
  const payload = parseJsonBody(
    text,
    'информации о клане',
    'API STALZONE вернул пустой ответ информации о клане (HTTP 200).'
  )
  return parseClanInfoPayload(payload, id)
}

const MEMBER_LIST_KEYS = ['members', 'items', 'data', 'result', 'list']

/** Parse GET /{region}/clan/{id}/members. Accepts arrays and list envelopes. */
export function parseClanMembersPayload(payload: unknown): ClanMemberView[] {
  const items = collectList(payload, MEMBER_LIST_KEYS)
  if (!items) {
    throw new StalzoneError('API STALZONE вернул неожиданный ответ списка участников клана.', {
      status: 200,
      code: 'parse'
    })
  }
  const out: ClanMemberView[] = []
  for (const item of items) {
    if (!isRecord(item)) continue
    const name = firstText(
      item.name,
      item.username,
      item.nickname,
      item.character,
      item.login,
      item.characterName,
      item.character_name
    )
    if (!name) continue
    out.push({
      name,
      rank: firstText(item.rank, item.memberRole, item.role, item.member_rank, item.clanRank),
      joinTime: normalizeTimestamp(
        item.joinTime ??
          item.join_time ??
          item.joinedAt ??
          item.joined_at ??
          item.joinedTime ??
          item.joined_time
      )
    })
  }
  return out
}

export async function fetchClanMembers(
  token: string,
  regionInput: string | undefined,
  clanId: string,
  opts: StalzoneRequestOptions = {}
): Promise<ClanMemberView[]> {
  requireToken(token)
  const region = normalizeRegion(regionInput)
  const id = String(clanId || '').trim()
  if (!id) throw new StalzoneError('Не указан идентификатор клана.', { code: 'bad-request' })
  const text = await requestText({
    token,
    path: `${region}/clan/${encodeURIComponent(id)}/members`,
    what: 'Список участников клана',
    auth: 'user',
    authHint: 'Список участников доступен только владельцу токена, у которого есть персонаж в этом клане.',
    notFound: `Клан ${id} не найден в регионе ${region.toUpperCase()} (HTTP 404).`,
    base: opts.base,
    timeoutSeconds: opts.timeoutSeconds
  })
  const payload = parseJsonBody(
    text,
    'списка участников клана',
    'API STALZONE вернул пустой ответ списка участников клана (HTTP 200).'
  )
  return parseClanMembersPayload(payload)
}
