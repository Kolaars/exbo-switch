/** Rewards Worker request handler: device registration, calendar and claims. */
import { DAY_REWARDS, EVENT, MILESTONES } from './manifest.js'

const MSK_OFFSET_MS = EVENT.utcOffsetMinutes * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const MILESTONE_DAY_BASE = 100
const MAX_BODY_BYTES = 4096
const TOKEN_TTL_MS = 180 * DAY_MS
const STEAM_OPENID_ENDPOINT = 'https://steamcommunity.com/openid/login'
const STEAM_OPENID_NS = 'http://specs.openid.net/auth/2.0'
const STEAM_OPENID_IDENTIFIER_SELECT = 'http://specs.openid.net/auth/2.0/identifier_select'
const STEAM_ID_PATTERN = /^\d{17}$/
const STEAM_STATE_TTL_MS = 10 * 60 * 1000
const STEAM_CODE_TTL_MS = 2 * 60 * 1000
const STEAM_OPENID_SIGNED_FIELDS = [
  'mode',
  'identity',
  'return_to',
  'response_nonce',
  'assoc_handle',
  'claimed_id',
  'op_endpoint'
]
const RATE_LIMITS = {
  register: { limit: 10, windowSec: 600 },
  calendar: { limit: 180, windowSec: 60 },
  claim: { limit: 60, windowSec: 600 },
  me: { limit: 120, windowSec: 60 },
  steamStart: { limit: 20, windowSec: 600 },
  steamCallback: { limit: 60, windowSec: 60 },
  steamExchange: { limit: 30, windowSec: 600 }
}

class HttpError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message)
    this.status = status
    this.code = code
    this.headers = headers
  }
}

export function eventStartMs(year = EVENT.year) {
  return Date.UTC(year, 0, 1) - MSK_OFFSET_MS
}

export function eventEndMs(year = EVENT.year) {
  return Date.UTC(year, 1, 1) - MSK_OFFSET_MS
}

export function dayStartMs(day, year = EVENT.year) {
  return eventStartMs(year) + (day - 1) * DAY_MS
}

export function eventPhase(nowMs) {
  if (nowMs < eventStartMs()) return 'before'
  if (nowMs >= eventEndMs()) return 'ended'
  return 'active'
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

export function mskInfo(nowMs) {
  const date = new Date(nowMs + MSK_OFFSET_MS)
  return {
    iso: new Date(nowMs).toISOString(),
    unix_ms: nowMs,
    date_msk: `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`,
    time_msk: `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`
  }
}

function toHex(bytes) {
  let out = ''
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0')
  return out
}

function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return toHex(bytes)
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return toHex(new Uint8Array(digest))
}

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...headers
    }
  })
}

function errorResponse(error) {
  return jsonResponse(
    { error: { code: error.code, message: error.message } },
    error.status,
    error.headers
  )
}

export function clientIp(request) {
  const direct = request.headers.get('cf-connecting-ip')
  if (direct && direct.trim()) return direct.trim()
  return 'local'
}

async function readJsonBody(request) {
  const declared = Number(request.headers.get('content-length') || '0')
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Слишком большой запрос.')
  }
  const text = await request.text()
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Слишком большой запрос.')
  }
  if (!text.trim()) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Пустое тело запроса.')
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new HttpError(400, 'INVALID_REQUEST', 'Некорректный JSON в теле запроса.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Тело запроса должно быть JSON-объектом.')
  }
  return parsed
}

async function enforceRateLimit(env, bucket, identity, nowMs) {
  const rule = RATE_LIMITS[bucket]
  const windowMs = rule.windowSec * 1000
  const windowStart = Math.floor(nowMs / windowMs)
  const identityHash = await sha256Hex(`${bucket}|${identity}`)
  const key = `${bucket}:${identityHash.slice(0, 32)}:${windowStart}`
  const row = await env.DB.prepare(
    'INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ' +
      'ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count'
  )
    .bind(key, windowStart)
    .first()
  const count = Number(row && row.count ? row.count : 1)
  if (count === 1) {
    await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?')
      .bind(windowStart - 2)
      .run()
  }
  if (count > rule.limit) {
    const retryMs = (windowStart + 1) * windowMs - nowMs
    const retrySec = Math.max(1, Math.ceil(retryMs / 1000))
    throw new HttpError(429, 'RATE_LIMITED', 'Слишком много запросов. Попробуйте немного позже.', {
      'Retry-After': String(retrySec)
    })
  }
}

function bearerToken(request) {
  const header = String(request.headers.get('authorization') || '').trim()
  const match = /^Bearer\s+([A-Fa-f0-9]{64})$/.exec(header)
  return match ? match[1].toLowerCase() : ''
}

async function authenticate(request, env, nowMs) {
  const token = bearerToken(request)
  if (!token) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Сессия наград недействительна. Обновите календарь.')
  }
  const tokenHash = await sha256Hex(token)
  const row = await env.DB.prepare(
    'SELECT user_id, expires_at, revoked_at FROM tokens WHERE token_hash = ?'
  )
    .bind(tokenHash)
    .first()
  const expiresAt = row ? Date.parse(row.expires_at) : NaN
  if (!row || row.revoked_at || !Number.isFinite(expiresAt) || expiresAt <= nowMs) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Сессия наград недействительна. Обновите календарь.')
  }
  return { tokenHash, userId: row.user_id }
}

async function grantMilestones(env, userId, nowIso) {
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS count FROM claims WHERE user_id = ? AND event_year = ? AND day BETWEEN 1 AND ?'
  )
    .bind(userId, EVENT.year, EVENT.days)
    .first()
  const claimedDays = Number(row && row.count ? row.count : 0)
  for (const milestone of MILESTONES) {
    if (claimedDays < milestone.threshold) continue
    await env.DB.prepare(
      'INSERT OR IGNORE INTO claims (user_id, event_year, day, reward_id, claimed_at) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(userId, EVENT.year, MILESTONE_DAY_BASE + milestone.threshold, milestone.id, nowIso)
      .run()
  }
}

async function findUserByDevice(env, deviceHash, nowIso) {
  const mapped = await env.DB.prepare(
    'SELECT u.id FROM user_devices d JOIN users u ON u.id = d.user_id WHERE d.device_hash = ?'
  )
    .bind(deviceHash)
    .first()
  if (mapped) return mapped
  const legacy = await env.DB.prepare('SELECT id FROM users WHERE device_hash = ?')
    .bind(deviceHash)
    .first()
  if (!legacy) return null
  try {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO user_devices (device_hash, user_id, created_at) VALUES (?, ?, ?)'
    )
      .bind(deviceHash, legacy.id, nowIso)
      .run()
  } catch {
    // ignore mapping race
  }
  return legacy
}

async function mergeUserInto(env, fromUserId, toUserId, nowIso) {
  await env.DB.prepare(
    'INSERT OR IGNORE INTO claims (user_id, event_year, day, reward_id, claimed_at) ' +
      'SELECT ?, event_year, day, reward_id, claimed_at FROM claims WHERE user_id = ?'
  )
    .bind(toUserId, fromUserId)
    .run()
  await env.DB.prepare('DELETE FROM claims WHERE user_id = ?').bind(fromUserId).run()
  await env.DB.prepare('UPDATE user_devices SET user_id = ? WHERE user_id = ?')
    .bind(toUserId, fromUserId)
    .run()
  await env.DB.prepare(
    'UPDATE tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL'
  )
    .bind(nowIso, fromUserId)
    .run()
  await env.DB.prepare('UPDATE users SET updated_at = ? WHERE id = ?')
    .bind(nowIso, toUserId)
    .run()
  await env.DB.prepare('UPDATE users SET updated_at = ? WHERE id = ?')
    .bind(nowIso, fromUserId)
    .run()
  await grantMilestones(env, toUserId, nowIso)
}

export async function buildCalendar(env, userId, nowMs) {
  const phase = eventPhase(nowMs)
  const userRow = await env.DB.prepare('SELECT steam_id FROM users WHERE id = ?')
    .bind(userId)
    .first()
  const steamId =
    userRow && typeof userRow.steam_id === 'string' && STEAM_ID_PATTERN.test(userRow.steam_id)
      ? userRow.steam_id
      : null
  const result = await env.DB.prepare(
    'SELECT day, reward_id, claimed_at FROM claims WHERE user_id = ? AND event_year = ? ORDER BY day'
  )
    .bind(userId, EVENT.year)
    .all()
  const rows = result && Array.isArray(result.results) ? result.results : []
  const dayClaims = new Map()
  const milestoneClaims = new Map()
  for (const row of rows) {
    const day = Number(row.day)
    if (day >= 1 && day <= EVENT.days) dayClaims.set(day, row)
    else if (day > MILESTONE_DAY_BASE) milestoneClaims.set(day - MILESTONE_DAY_BASE, row)
  }
  const days = DAY_REWARDS.map((reward) => {
    const claim = dayClaims.get(reward.day)
    let status = 'locked'
    if (claim) status = 'claimed'
    else if (phase === 'active' && nowMs >= dayStartMs(reward.day)) status = 'available'
    return {
      day: reward.day,
      reward_id: reward.id,
      kind: reward.kind,
      title: reward.title,
      status,
      claimed_at: claim ? claim.claimed_at : null
    }
  })
  const unlocked = []
  for (const reward of DAY_REWARDS) {
    if (dayClaims.has(reward.day)) unlocked.push(reward.id)
  }
  const milestones = MILESTONES.map((milestone) => {
    const claim = milestoneClaims.get(milestone.threshold)
    const achieved = dayClaims.size >= milestone.threshold
    if (achieved) unlocked.push(milestone.id)
    return {
      threshold: milestone.threshold,
      reward_id: milestone.id,
      kind: milestone.kind,
      title: milestone.title,
      achieved,
      achieved_at: claim ? claim.claimed_at : achieved ? null : null
    }
  })
  return {
    event_year: EVENT.year,
    phase,
    now: mskInfo(nowMs),
    progress: { claimed: dayClaims.size, total: EVENT.days },
    days,
    milestones,
    steam: { linked: Boolean(steamId), steam_id: steamId },
    unlocked
  }
}

async function handleRegister(request, env, nowMs) {
  await enforceRateLimit(env, 'register', clientIp(request), nowMs)
  const body = await readJsonBody(request)
  const rawDevice = typeof body.device_id === 'string' ? body.device_id.trim() : ''
  if (!/^[a-fA-F0-9]{64}$/.test(rawDevice)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Некорректный идентификатор устройства.')
  }
  const deviceHash = await sha256Hex(rawDevice.toLowerCase())
  const nowIso = new Date(nowMs).toISOString()
  let user = await findUserByDevice(env, deviceHash, nowIso)
  let created = false
  if (!user) {
    const id = crypto.randomUUID()
    try {
      await env.DB.prepare(
        'INSERT INTO users (id, device_hash, steam_id, created_at, updated_at) VALUES (?, ?, NULL, ?, ?)'
      )
        .bind(id, deviceHash, nowIso, nowIso)
        .run()
      await env.DB.prepare(
        'INSERT INTO user_devices (device_hash, user_id, created_at) VALUES (?, ?, ?)'
      )
        .bind(deviceHash, id, nowIso)
        .run()
      user = { id }
      created = true
    } catch {
      user = await findUserByDevice(env, deviceHash, nowIso)
      if (!user) throw new Error('user insert failed')
    }
  } else {
    await env.DB.prepare('UPDATE users SET updated_at = ? WHERE id = ?')
      .bind(nowIso, user.id)
      .run()
  }
  await env.DB.prepare('UPDATE tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
    .bind(nowIso, user.id)
    .run()
  const token = randomHex(32)
  const tokenHash = await sha256Hex(token)
  const expiresAt = new Date(nowMs + TOKEN_TTL_MS).toISOString()
  await env.DB.prepare(
    'INSERT INTO tokens (token_hash, user_id, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, NULL)'
  )
    .bind(tokenHash, user.id, nowIso, expiresAt)
    .run()
  return jsonResponse({ user_id: user.id, token, expires_at: expiresAt, created })
}

async function handleCalendar(request, env, nowMs) {
  const auth = await authenticate(request, env, nowMs)
  await enforceRateLimit(env, 'calendar', auth.tokenHash, nowMs)
  const calendar = await buildCalendar(env, auth.userId, nowMs)
  return jsonResponse(calendar)
}

async function handleClaim(request, env, nowMs) {
  const auth = await authenticate(request, env, nowMs)
  await enforceRateLimit(env, 'claim', auth.tokenHash, nowMs)
  const body = await readJsonBody(request)
  const day = body.day
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > EVENT.days) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Укажите день вахты от 1 до 31.')
  }
  const phase = eventPhase(nowMs)
  if (phase === 'before') {
    throw new HttpError(
      409,
      'EVENT_NOT_STARTED',
      'Вахта ещё не началась: первая награда откроется 1 января 2027 в 00:00 МСК.'
    )
  }
  if (phase === 'ended') {
    throw new HttpError(
      409,
      'EVENT_ENDED',
      'Вахта завершена 31 января 2027. Забрать награды больше нельзя.'
    )
  }
  if (nowMs < dayStartMs(day)) {
    throw new HttpError(409, 'DAY_LOCKED', `Награда за ${day} января ещё закрыта.`)
  }
  const reward = DAY_REWARDS[day - 1]
  const nowIso = new Date(nowMs).toISOString()
  const existing = await env.DB.prepare(
    'SELECT reward_id, claimed_at FROM claims WHERE user_id = ? AND event_year = ? AND day = ?'
  )
    .bind(auth.userId, EVENT.year, day)
    .first()
  let alreadyClaimed = Boolean(existing)
  let claimedAt = existing ? existing.claimed_at : ''
  if (!existing) {
    try {
      await env.DB.prepare(
        'INSERT INTO claims (user_id, event_year, day, reward_id, claimed_at) VALUES (?, ?, ?, ?, ?)'
      )
        .bind(auth.userId, EVENT.year, day, reward.id, nowIso)
        .run()
      claimedAt = nowIso
    } catch {
      const raced = await env.DB.prepare(
        'SELECT claimed_at FROM claims WHERE user_id = ? AND event_year = ? AND day = ?'
      )
        .bind(auth.userId, EVENT.year, day)
        .first()
      if (!raced) throw new Error('claim insert failed')
      alreadyClaimed = true
      claimedAt = raced.claimed_at
    }
  }
  await grantMilestones(env, auth.userId, nowIso)
  const calendar = await buildCalendar(env, auth.userId, nowMs)
  return jsonResponse({
    already_claimed: alreadyClaimed,
    day,
    reward_id: reward.id,
    claimed_at: claimedAt,
    calendar
  })
}

async function handleMe(request, env, nowMs) {
  const auth = await authenticate(request, env, nowMs)
  await enforceRateLimit(env, 'me', auth.tokenHash, nowMs)
  const calendar = await buildCalendar(env, auth.userId, nowMs)
  return jsonResponse({
    user_id: auth.userId,
    event_year: calendar.event_year,
    phase: calendar.phase,
    now: calendar.now,
    progress: calendar.progress,
    steam: calendar.steam,
    unlocked: calendar.unlocked
  })
}

function validateLoopbackCallback(raw) {
  const message = 'Укажите корректный loopback-адрес для возврата после Steam.'
  if (typeof raw !== 'string') throw new HttpError(400, 'INVALID_REQUEST', message)
  const value = raw.trim()
  if (!value || value.length > 512) throw new HttpError(400, 'INVALID_REQUEST', message)
  let url
  try {
    url = new URL(value)
  } catch {
    throw new HttpError(400, 'INVALID_REQUEST', message)
  }
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/steam/callback'
  ) {
    throw new HttpError(400, 'INVALID_REQUEST', message)
  }
  const port = Number(url.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new HttpError(400, 'INVALID_REQUEST', message)
  }
  return `http://127.0.0.1:${port}/steam/callback`
}

function redirectResponse(location) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff'
    }
  })
}

function callbackRedirect(callbackUrl, params) {
  const target = new URL(callbackUrl)
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value)
  return redirectResponse(target.toString())
}

async function markLinkUsed(env, stateHash, nowIso) {
  await env.DB.prepare(
    'UPDATE steam_links SET used_at = ? WHERE state_hash = ? AND used_at IS NULL'
  )
    .bind(nowIso, stateHash)
    .run()
}

async function verifySteamOpenId(requestUrl, state, deps) {
  const params = requestUrl.searchParams
  const origin = requestUrl.origin
  const expectedReturnTo = `${origin}/v1/steam/callback?state=${state}`
  const failed = { ok: false, reason: 'verification_failed' }
  if (params.get('openid.ns') !== STEAM_OPENID_NS) return failed
  if (params.get('openid.op_endpoint') !== STEAM_OPENID_ENDPOINT) return failed
  if (params.get('openid.return_to') !== expectedReturnTo) return failed
  if (params.get('openid.realm') !== origin) return failed
  const claimedId = params.get('openid.claimed_id') || ''
  const identity = params.get('openid.identity') || ''
  const match = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/.exec(claimedId)
  if (!match || identity !== claimedId || !STEAM_ID_PATTERN.test(match[1])) return failed
  const signed = String(params.get('openid.signed') || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  if (!STEAM_OPENID_SIGNED_FIELDS.every((field) => signed.includes(field))) return failed
  if (!params.get('openid.sig') || !params.get('openid.response_nonce') || !params.get('openid.assoc_handle')) {
    return failed
  }
  const body = new URLSearchParams()
  for (const [key, value] of params.entries()) {
    if (key.startsWith('openid.')) body.set(key, value)
  }
  body.set('openid.mode', 'check_authentication')
  const fetchImpl =
    deps && typeof deps.fetchImpl === 'function'
      ? deps.fetchImpl
      : (input, init) => fetch(input, init)
  let response
  try {
    response = await fetchImpl(STEAM_OPENID_ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'text/plain'
      },
      body: body.toString(),
      redirect: 'error'
    })
  } catch {
    return { ok: false, reason: 'steam_unavailable' }
  }
  if (!response || !response.ok) return { ok: false, reason: 'steam_unavailable' }
  let text = ''
  try {
    text = await response.text()
  } catch {
    return { ok: false, reason: 'steam_unavailable' }
  }
  if (!/^is_valid:true\s*$/m.test(text)) return failed
  return { ok: true, steamId: match[1] }
}

async function handleSteamStart(request, env, nowMs) {
  const auth = await authenticate(request, env, nowMs)
  await enforceRateLimit(env, 'steamStart', auth.tokenHash, nowMs)
  const body = await readJsonBody(request)
  const callbackUrl = validateLoopbackCallback(body.callback_url)
  const state = randomHex(32)
  const stateHash = await sha256Hex(state)
  const nowIso = new Date(nowMs).toISOString()
  const expiresAt = new Date(nowMs + STEAM_STATE_TTL_MS).toISOString()
  await env.DB.prepare('DELETE FROM steam_links WHERE expires_at < ?')
    .bind(new Date(nowMs - DAY_MS).toISOString())
    .run()
  await env.DB.prepare(
    'INSERT INTO steam_links (state_hash, user_id, callback_url, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(stateHash, auth.userId, callbackUrl, nowIso, expiresAt)
    .run()
  const base = new URL(request.url).origin
  const params = new URLSearchParams({
    'openid.ns': STEAM_OPENID_NS,
    'openid.mode': 'checkid_setup',
    'openid.return_to': `${base}/v1/steam/callback?state=${state}`,
    'openid.realm': base,
    'openid.identity': STEAM_OPENID_IDENTIFIER_SELECT,
    'openid.claimed_id': STEAM_OPENID_IDENTIFIER_SELECT
  })
  return jsonResponse({
    auth_url: `${STEAM_OPENID_ENDPOINT}?${params.toString()}`,
    expires_at: expiresAt
  })
}

async function handleSteamCallback(request, env, nowMs, deps) {
  await enforceRateLimit(env, 'steamCallback', clientIp(request), nowMs)
  const url = new URL(request.url)
  const rawState = url.searchParams.get('state') || ''
  if (!/^[a-fA-F0-9]{64}$/.test(rawState)) {
    throw new HttpError(
      400,
      'INVALID_STATE',
      'Некорректная сессия привязки Steam. Начните привязку заново.'
    )
  }
  const state = rawState.toLowerCase()
  const stateHash = await sha256Hex(state)
  const link = await env.DB.prepare(
    'SELECT user_id, callback_url, expires_at, used_at FROM steam_links WHERE state_hash = ?'
  )
    .bind(stateHash)
    .first()
  if (!link) {
    throw new HttpError(400, 'INVALID_STATE', 'Сессия привязки Steam недействительна. Начните заново.')
  }
  if (link.used_at) {
    throw new HttpError(
      409,
      'LINK_ALREADY_USED',
      'Сессия привязки Steam уже использована. Начните привязку заново.'
    )
  }
  const expiresAt = Date.parse(link.expires_at)
  if (!Number.isFinite(expiresAt) || expiresAt <= nowMs) {
    throw new HttpError(410, 'LINK_EXPIRED', 'Сессия привязки Steam истекла. Начните привязку заново.')
  }
  const callbackUrl = validateLoopbackCallback(link.callback_url)
  const nowIso = new Date(nowMs).toISOString()
  const mode = url.searchParams.get('openid.mode') || ''
  if (mode === 'cancel') {
    await markLinkUsed(env, stateHash, nowIso)
    return callbackRedirect(callbackUrl, { error: 'cancelled', state })
  }
  if (mode !== 'id_res') {
    await markLinkUsed(env, stateHash, nowIso)
    return callbackRedirect(callbackUrl, { error: 'verification_failed', state })
  }
  const verified = await verifySteamOpenId(url, state, deps)
  if (!verified.ok) {
    await markLinkUsed(env, stateHash, nowIso)
    return callbackRedirect(callbackUrl, { error: verified.reason, state })
  }
  const code = randomHex(32)
  const codeHash = await sha256Hex(code)
  const codeExpiresAt = new Date(nowMs + STEAM_CODE_TTL_MS).toISOString()
  const update = await env.DB.prepare(
    'UPDATE steam_links SET used_at = ?, steam_id = ?, code_hash = ?, code_expires_at = ? ' +
      'WHERE state_hash = ? AND used_at IS NULL'
  )
    .bind(nowIso, verified.steamId, codeHash, codeExpiresAt, stateHash)
    .run()
  const changed = Number(update && update.meta ? update.meta.changes : 0)
  if (changed !== 1) return callbackRedirect(callbackUrl, { error: 'already_used', state })
  return callbackRedirect(callbackUrl, { code, state })
}

async function handleSteamExchange(request, env, nowMs) {
  const auth = await authenticate(request, env, nowMs)
  await enforceRateLimit(env, 'steamExchange', auth.tokenHash, nowMs)
  const body = await readJsonBody(request)
  const rawCode = typeof body.code === 'string' ? body.code.trim().toLowerCase() : ''
  if (!/^[a-f0-9]{64}$/.test(rawCode)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Некорректный код привязки Steam.')
  }
  const codeHash = await sha256Hex(rawCode)
  const link = await env.DB.prepare(
    'SELECT user_id, steam_id, code_expires_at, exchanged_at, used_at FROM steam_links WHERE code_hash = ?'
  )
    .bind(codeHash)
    .first()
  if (!link || !link.used_at) {
    throw new HttpError(400, 'INVALID_CODE', 'Код привязки Steam недействителен. Начните привязку заново.')
  }
  if (link.user_id !== auth.userId) {
    throw new HttpError(403, 'INVALID_LINK', 'Эта привязка Steam относится к другому устройству.')
  }
  if (link.exchanged_at) {
    throw new HttpError(
      409,
      'CODE_ALREADY_USED',
      'Код привязки Steam уже использован. Начните привязку заново.'
    )
  }
  const codeExpiresAt = Date.parse(link.code_expires_at || '')
  if (!Number.isFinite(codeExpiresAt) || codeExpiresAt <= nowMs) {
    throw new HttpError(410, 'CODE_EXPIRED', 'Срок действия кода привязки Steam истёк. Начните привязку заново.')
  }
  const steamId = String(link.steam_id || '')
  if (!STEAM_ID_PATTERN.test(steamId)) {
    throw new HttpError(400, 'INVALID_CODE', 'Код привязки Steam недействителен. Начните привязку заново.')
  }
  const current = await env.DB.prepare('SELECT id, steam_id FROM users WHERE id = ?')
    .bind(auth.userId)
    .first()
  if (!current) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Сессия наград недействительна. Обновите календарь.')
  }
  if (current.steam_id && current.steam_id !== steamId) {
    throw new HttpError(409, 'ALREADY_LINKED', 'Этот профиль уже привязан к другому Steam-аккаунту.')
  }
  const nowIso = new Date(nowMs).toISOString()
  const claimUpdate = await env.DB.prepare(
    'UPDATE steam_links SET exchanged_at = ? ' +
      'WHERE code_hash = ? AND exchanged_at IS NULL AND used_at IS NOT NULL AND code_expires_at > ?'
  )
    .bind(nowIso, codeHash, nowIso)
    .run()
  if (Number(claimUpdate && claimUpdate.meta ? claimUpdate.meta.changes : 0) !== 1) {
    throw new HttpError(
      409,
      'CODE_ALREADY_USED',
      'Код привязки Steam уже использован. Начните привязку заново.'
    )
  }
  let targetId = current.id
  let merged = false
  if (current.steam_id !== steamId) {
    const existing = await env.DB.prepare('SELECT id FROM users WHERE steam_id = ?')
      .bind(steamId)
      .first()
    if (existing && existing.id !== current.id) {
      targetId = existing.id
      merged = true
      await mergeUserInto(env, current.id, targetId, nowIso)
    } else if (existing && existing.id === current.id) {
      targetId = current.id
    } else {
      try {
        await env.DB.prepare('UPDATE users SET steam_id = ?, updated_at = ? WHERE id = ?')
          .bind(steamId, nowIso, current.id)
          .run()
      } catch {
        const raced = await env.DB.prepare('SELECT id FROM users WHERE steam_id = ?')
          .bind(steamId)
          .first()
        if (!raced) throw new Error('steam link update failed')
        if (raced.id !== current.id) {
          targetId = raced.id
          merged = true
          await mergeUserInto(env, current.id, targetId, nowIso)
        }
      }
    }
  }
  await env.DB.prepare('UPDATE steam_links SET linked_user_id = ? WHERE code_hash = ?')
    .bind(targetId, codeHash)
    .run()
  if (!merged) {
    await env.DB.prepare(
      'UPDATE tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL'
    )
      .bind(nowIso, targetId)
      .run()
  }
  await env.DB.prepare('UPDATE users SET updated_at = ? WHERE id = ?')
    .bind(nowIso, targetId)
    .run()
  const token = randomHex(32)
  const tokenHash = await sha256Hex(token)
  const expiresAt = new Date(nowMs + TOKEN_TTL_MS).toISOString()
  await env.DB.prepare(
    'INSERT INTO tokens (token_hash, user_id, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, NULL)'
  )
    .bind(tokenHash, targetId, nowIso, expiresAt)
    .run()
  const calendar = await buildCalendar(env, targetId, nowMs)
  return jsonResponse({
    user_id: targetId,
    steam_id: steamId,
    merged,
    token,
    expires_at: expiresAt,
    calendar
  })
}

async function route(request, env, nowMs, deps = {}) {
  if (!env || !env.DB) throw new Error('DB binding missing')
  const url = new URL(request.url)
  const pathname = url.pathname.replace(/\/+$/, '') || '/'
  const method = String(request.method || 'GET').toUpperCase()

  if (pathname === '/health') {
    if (method !== 'GET') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Метод не поддерживается.', { Allow: 'GET' })
    }
    return jsonResponse({
      ok: true,
      service: 'exboswitch-rewards',
      event_year: EVENT.year,
      phase: eventPhase(nowMs),
      now: mskInfo(nowMs)
    })
  }

  const routes = {
    '/v1/register': { POST: handleRegister },
    '/v1/calendar': { GET: handleCalendar },
    '/v1/claim': { POST: handleClaim },
    '/v1/me': { GET: handleMe },
    '/v1/steam/start': { POST: handleSteamStart },
    '/v1/steam/callback': { GET: handleSteamCallback },
    '/v1/steam/exchange': { POST: handleSteamExchange }
  }
  const handlers = routes[pathname]
  if (!handlers) {
    throw new HttpError(404, 'NOT_FOUND', 'Запрашиваемый ресурс не найден.')
  }
  const handler = handlers[method]
  if (!handler) {
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Метод не поддерживается.', {
      Allow: Object.keys(handlers).join(', ')
    })
  }
  if (method === 'POST') {
    const mime = String(request.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase()
    if (mime !== 'application/json') {
      throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Ожидается Content-Type: application/json.')
    }
  }
  return handler(request, env, nowMs, deps)
}

export async function handleRequest(request, env, nowMs = Date.now(), deps = {}) {
  try {
    return await route(request, env, nowMs, deps)
  } catch (error) {
    if (error instanceof HttpError) return errorResponse(error)
    console.error('[rewards] internal error')
    return errorResponse(new HttpError(500, 'INTERNAL', 'Внутренняя ошибка сервера наград.'))
  }
}
