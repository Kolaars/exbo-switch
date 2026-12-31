import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createFakeD1 } from './fake-d1.mjs'
import { clientIp, handleRequest } from '../src/app.js'
import { DAY_REWARDS, MILESTONES } from '../src/manifest.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const migration = fs.readFileSync(path.join(here, '..', 'migrations', '0001_init.sql'), 'utf8')
const steamMigration = fs.readFileSync(
  path.join(here, '..', 'migrations', '0002_steam.sql'),
  'utf8'
)

function mskMonth(year, month, day, hour = 0, minute = 0, second = 0, ms = 0) {
  return Date.UTC(year, month - 1, day, hour - 3, minute, second, ms)
}

async function setup() {
  const DB = createFakeD1()
  await DB.exec(migration)
  await DB.exec(steamMigration)
  return { DB }
}

async function call(
  env,
  method,
  pathname,
  { now, token, body, rawBody, contentType, headers = {}, ip = '203.0.113.10', deps } = {}
) {
  const init = { method, headers: { ...headers, 'CF-Connecting-IP': ip } }
  if (token) init.headers.authorization = `Bearer ${token}`
  if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers['content-type'] = contentType || 'application/json'
  } else if (rawBody !== undefined) {
    init.body = rawBody
    if (contentType) init.headers['content-type'] = contentType
  }
  const request = new Request(`https://rewards.kolaars.ru${pathname}`, init)
  const response = await handleRequest(request, env, now ?? mskMonth(2027, 1, 10), deps)
  const text = await response.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: response.status, json, text, headers: response.headers }
}

function deviceId(seed = 'a') {
  return crypto.createHash('sha256').update(seed).digest('hex')
}

async function register(env, now, options = {}) {
  const res = await call(env, 'POST', '/v1/register', {
    now,
    body: { device_id: deviceId(options.seed || 'device') },
    ip: options.ip
  })
  assert.equal(res.status, 200, res.text)
  assert.match(res.json.token, /^[a-f0-9]{64}$/)
  return res.json
}

test('health, routing and request validation', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const health = await call(env, 'GET', '/health', { now })
  assert.equal(health.status, 200)
  assert.equal(health.json.ok, true)
  assert.equal(health.json.event_year, 2027)
  assert.equal(health.json.phase, 'active')
  assert.equal(health.json.now.date_msk, '2027-01-10')
  assert.equal(health.json.now.time_msk, '12:00:00')
  assert.equal(health.headers.get('cache-control'), 'no-store')
  assert.equal(health.headers.get('access-control-allow-origin'), null)

  const missing = await call(env, 'GET', '/v1/unknown', { now })
  assert.equal(missing.status, 404)
  assert.equal(missing.json.error.code, 'NOT_FOUND')

  const wrongMethod = await call(env, 'POST', '/v1/calendar', { now, body: {} })
  assert.equal(wrongMethod.status, 405)
  assert.equal(wrongMethod.json.error.code, 'METHOD_NOT_ALLOWED')
  assert.equal(wrongMethod.headers.get('allow'), 'GET')

  const wrongType = await call(env, 'POST', '/v1/register', {
    now,
    rawBody: JSON.stringify({ device_id: deviceId() }),
    contentType: 'text/plain'
  })
  assert.equal(wrongType.status, 415)
  assert.equal(wrongType.json.error.code, 'UNSUPPORTED_MEDIA_TYPE')

  const badJson = await call(env, 'POST', '/v1/register', {
    now,
    rawBody: '{oops',
    contentType: 'application/json'
  })
  assert.equal(badJson.status, 400)
  assert.equal(badJson.json.error.code, 'INVALID_REQUEST')

  const tooLarge = await call(env, 'POST', '/v1/register', {
    now,
    rawBody: JSON.stringify({ device_id: 'a'.repeat(5000) }),
    contentType: 'application/json'
  })
  assert.equal(tooLarge.status, 413)
  assert.equal(tooLarge.json.error.code, 'PAYLOAD_TOO_LARGE')
})

test('register validates device id, stores only hashes and rotates tokens', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10)
  const invalid = await call(env, 'POST', '/v1/register', { now, body: { device_id: 'xyz' } })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.json.error.code, 'INVALID_REQUEST')

  const device = deviceId('hash-check')
  const first = await call(env, 'POST', '/v1/register', { now, body: { device_id: device } })
  assert.equal(first.status, 200)
  assert.equal(first.json.created, true)
  const token = first.json.token

  const users = env.DB.rawQuery('SELECT * FROM users')
  assert.equal(users.length, 1)
  assert.notEqual(users[0].device_hash, device)
  assert.equal(users[0].device_hash, crypto.createHash('sha256').update(device).digest('hex'))

  const tokens = env.DB.rawQuery('SELECT * FROM tokens')
  assert.equal(tokens.length, 1)
  assert.notEqual(tokens[0].token_hash, token)
  assert.equal(tokens[0].token_hash, crypto.createHash('sha256').update(token).digest('hex'))

  const second = await call(env, 'POST', '/v1/register', {
    now: now + 60_000,
    body: { device_id: device }
  })
  assert.equal(second.status, 200)
  assert.equal(second.json.created, false)
  assert.equal(second.json.user_id, first.json.user_id)
  assert.notEqual(second.json.token, token)

  const oldToken = await call(env, 'GET', '/v1/calendar', { now, token })
  assert.equal(oldToken.status, 401)
  assert.equal(oldToken.json.error.code, 'UNAUTHORIZED')

  const newToken = await call(env, 'GET', '/v1/calendar', { now, token: second.json.token })
  assert.equal(newToken.status, 200)

  const noAuth = await call(env, 'GET', '/v1/calendar', { now })
  assert.equal(noAuth.status, 401)
  const badAuth = await call(env, 'GET', '/v1/calendar', { now, token: 'f'.repeat(64) })
  assert.equal(badAuth.status, 401)
})

test('event boundaries in Moscow time', async () => {
  const env = await setup()
  const before = mskMonth(2026, 12, 31, 23, 59, 59, 999)
  const user = await register(env, before)
  const token = user.token

  const calBefore = await call(env, 'GET', '/v1/calendar', { now: before, token })
  assert.equal(calBefore.status, 200)
  assert.equal(calBefore.json.phase, 'before')
  assert.equal(calBefore.json.now.date_msk, '2026-12-31')
  assert.equal(calBefore.json.days.every((day) => day.status === 'locked'), true)
  assert.equal(calBefore.json.progress.claimed, 0)

  const claimBefore = await call(env, 'POST', '/v1/claim', {
    now: before,
    token,
    body: { day: 1 }
  })
  assert.equal(claimBefore.status, 409)
  assert.equal(claimBefore.json.error.code, 'EVENT_NOT_STARTED')

  const start = mskMonth(2027, 1, 1, 0, 0, 0, 0)
  const calStart = await call(env, 'GET', '/v1/calendar', { now: start, token })
  assert.equal(calStart.json.phase, 'active')
  assert.equal(calStart.json.now.date_msk, '2027-01-01')
  assert.equal(calStart.json.now.time_msk, '00:00:00')
  assert.equal(calStart.json.days[0].status, 'available')
  assert.equal(calStart.json.days[1].status, 'locked')

  const claimDay1 = await call(env, 'POST', '/v1/claim', {
    now: start,
    token,
    body: { day: 1 }
  })
  assert.equal(claimDay1.status, 200, claimDay1.text)
  assert.equal(claimDay1.json.already_claimed, false)
  assert.equal(claimDay1.json.reward_id, 'new-year-night')
  assert.equal(claimDay1.json.calendar.days[0].status, 'claimed')
  assert.equal(claimDay1.json.calendar.progress.claimed, 1)

  const future = await call(env, 'POST', '/v1/claim', {
    now: start,
    token,
    body: { day: 2 }
  })
  assert.equal(future.status, 409)
  assert.equal(future.json.error.code, 'DAY_LOCKED')

  const endActive = mskMonth(2027, 1, 31, 23, 59, 59, 999)
  const calEndActive = await call(env, 'GET', '/v1/calendar', { now: endActive, token })
  assert.equal(calEndActive.json.phase, 'active')
  assert.equal(calEndActive.json.days[30].status, 'available')

  const claimMissed = await call(env, 'POST', '/v1/claim', {
    now: endActive,
    token,
    body: { day: 30 }
  })
  assert.equal(claimMissed.status, 200)
  assert.equal(claimMissed.json.reward_id, 'title-january-legend')

  const afterEnd = mskMonth(2027, 2, 1, 0, 0, 0, 0)
  const calEnded = await call(env, 'GET', '/v1/calendar', { now: afterEnd, token })
  assert.equal(calEnded.json.phase, 'ended')
  assert.equal(calEnded.json.days[29].status, 'claimed')
  assert.equal(calEnded.json.days[30].status, 'locked')
  assert.equal(calEnded.json.days[0].status, 'claimed')

  const claimEnded = await call(env, 'POST', '/v1/claim', {
    now: afterEnd,
    token,
    body: { day: 31 }
  })
  assert.equal(claimEnded.status, 409)
  assert.equal(claimEnded.json.error.code, 'EVENT_ENDED')
})

test('catch-up claims, idempotency and invalid day validation', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 20, 15, 0, 0)
  const { token } = await register(env, now)

  for (const invalidDay of [0, 32, 1.5, '1', null]) {
    const res = await call(env, 'POST', '/v1/claim', {
      now,
      token,
      body: { day: invalidDay }
    })
    assert.equal(res.status, 400, `day=${String(invalidDay)}`)
    assert.equal(res.json.error.code, 'INVALID_REQUEST')
  }

  const catchUp = await call(env, 'POST', '/v1/claim', { now, token, body: { day: 5 } })
  assert.equal(catchUp.status, 200)
  assert.equal(catchUp.json.reward_id, 'snow-first')
  assert.equal(catchUp.json.calendar.progress.claimed, 1)

  const duplicate = await call(env, 'POST', '/v1/claim', {
    now: now + 5000,
    token,
    body: { day: 5 }
  })
  assert.equal(duplicate.status, 200)
  assert.equal(duplicate.json.already_claimed, true)
  assert.equal(duplicate.json.claimed_at, catchUp.json.claimed_at)
  assert.equal(duplicate.json.calendar.progress.claimed, 1)

  const locked = await call(env, 'POST', '/v1/claim', { now, token, body: { day: 21 } })
  assert.equal(locked.status, 409)
  assert.equal(locked.json.error.code, 'DAY_LOCKED')

  const me = await call(env, 'GET', '/v1/me', { now, token })
  assert.equal(me.status, 200)
  assert.deepEqual(me.json.unlocked, ['snow-first'])
  assert.deepEqual(me.json.progress, { claimed: 1, total: 31 })
  assert.equal(me.json.phase, 'active')
})

test('milestones are granted automatically at 7/14/21/31 claimed days', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 31, 12, 0, 0)
  const { token } = await register(env, now)

  let last = null
  for (let day = 1; day <= 31; day++) {
    last = await call(env, 'POST', '/v1/claim', { now, token, body: { day } })
    assert.equal(last.status, 200, `day ${day}: ${last.text}`)
    const expectedMilestones = MILESTONES.filter((m) => day >= m.threshold).map((m) => m.id)
    assert.deepEqual(
      last.json.calendar.milestones.filter((m) => m.achieved).map((m) => m.reward_id),
      expectedMilestones,
      `milestones after day ${day}`
    )
    if (day === 6) {
      assert.equal(last.json.calendar.unlocked.some((id) => id.startsWith('title-snow')), false)
    }
  }

  assert.equal(last.json.calendar.progress.claimed, 31)
  const unlocked = last.json.calendar.unlocked
  assert.equal(unlocked.length, 35)
  for (const reward of DAY_REWARDS) assert.ok(unlocked.includes(reward.id), reward.id)
  for (const milestone of MILESTONES) assert.ok(unlocked.includes(milestone.id), milestone.id)
  for (const milestone of last.json.calendar.milestones) {
    assert.equal(milestone.achieved, true)
    assert.ok(milestone.achieved_at)
  }

  const duplicate = await call(env, 'POST', '/v1/claim', {
    now: now + 1000,
    token,
    body: { day: 31 }
  })
  assert.equal(duplicate.status, 200)
  assert.equal(duplicate.json.already_claimed, true)
  assert.equal(duplicate.json.calendar.unlocked.length, 35)
})

test('rate limits return 429 with Retry-After', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const ip = '198.51.100.7'
  for (let i = 0; i < 10; i++) {
    const res = await call(env, 'POST', '/v1/register', {
      now,
      ip,
      body: { device_id: deviceId(`limit-${i}`) }
    })
    assert.equal(res.status, 200)
  }
  const limited = await call(env, 'POST', '/v1/register', {
    now,
    ip,
    body: { device_id: deviceId('limit-over') }
  })
  assert.equal(limited.status, 429)
  assert.equal(limited.json.error.code, 'RATE_LIMITED')
  assert.ok(Number(limited.headers.get('retry-after')) >= 1)

  const otherIp = await call(env, 'POST', '/v1/register', {
    now,
    ip: '198.51.100.8',
    body: { device_id: deviceId('other-ip') }
  })
  assert.equal(otherIp.status, 200)

  const { token } = await register(env, now, { seed: 'claim-limit', ip: '198.51.100.9' })
  for (let i = 0; i < 60; i++) {
    const res = await call(env, 'POST', '/v1/claim', {
      now,
      token,
      ip: '198.51.100.9',
      body: { day: 99 }
    })
    assert.equal(res.status, 400)
  }
  const claimLimited = await call(env, 'POST', '/v1/claim', {
    now,
    token,
    ip: '198.51.100.9',
    body: { day: 1 }
  })
  assert.equal(claimLimited.status, 429)
  assert.equal(claimLimited.json.error.code, 'RATE_LIMITED')
})

test('unexpected server failures return a generic JSON error', async () => {
  const env = { DB: null }
  const res = await call(env, 'GET', '/v1/calendar', { now: mskMonth(2027, 1, 10) })
  assert.equal(res.status, 500)
  assert.equal(res.json.error.code, 'INTERNAL')
  assert.equal(res.text.includes('DB binding'), false)
})

test('D1 failures in the middle of a request return a generic 500', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const { token } = await register(env, now)

  const failOn = (needle) => ({
    prepare(sql) {
      if (sql.includes(needle)) throw new Error(`D1 failure: ${needle}`)
      return env.DB.prepare(sql)
    },
    exec: env.DB.exec,
    rawQuery: env.DB.rawQuery,
    close: env.DB.close
  })

  const claim = await call(
    { DB: failOn('INSERT INTO claims') },
    'POST',
    '/v1/claim',
    { now, token, body: { day: 1 } }
  )
  assert.equal(claim.status, 500)
  assert.equal(claim.json.error.code, 'INTERNAL')
  assert.equal(claim.text.includes('D1 failure'), false)
  assert.equal(env.DB.rawQuery('SELECT COUNT(*) AS count FROM claims')[0].count, 0)

  const calendar = await call(
    { DB: failOn('FROM claims') },
    'GET',
    '/v1/calendar',
    { now, token }
  )
  assert.equal(calendar.status, 500)
  assert.equal(calendar.json.error.code, 'INTERNAL')
  assert.equal(calendar.text.includes('D1 failure'), false)
})

test('concurrent claims for the same day stay idempotent', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const { token } = await register(env, now)

  const [first, second] = await Promise.all([
    call(env, 'POST', '/v1/claim', { now, token, body: { day: 3 } }),
    call(env, 'POST', '/v1/claim', { now, token, body: { day: 3 } })
  ])
  assert.equal(first.status, 200, first.text)
  assert.equal(second.status, 200, second.text)
  assert.equal(first.json.reward_id, 'polar-night')
  assert.equal(second.json.reward_id, 'polar-night')
  assert.equal(
    [first.json.already_claimed, second.json.already_claimed].filter(Boolean).length,
    1
  )
  assert.equal(first.json.claimed_at, second.json.claimed_at)
  const rows = env.DB.rawQuery(
    'SELECT * FROM claims WHERE event_year = ? AND day = ?',
    2027,
    3
  )
  assert.equal(rows.length, 1)
})

test('expired tokens are rejected', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const { token } = await register(env, now)
  const dayMs = 24 * 60 * 60 * 1000

  const valid = await call(env, 'GET', '/v1/calendar', {
    now: now + 179 * dayMs,
    token
  })
  assert.equal(valid.status, 200)

  const expired = now + 181 * dayMs
  const calendar = await call(env, 'GET', '/v1/calendar', { now: expired, token })
  assert.equal(calendar.status, 401)
  assert.equal(calendar.json.error.code, 'UNAUTHORIZED')

  const claim = await call(env, 'POST', '/v1/claim', {
    now: expired,
    token,
    body: { day: 1 }
  })
  assert.equal(claim.status, 401)
  assert.equal(claim.json.error.code, 'UNAUTHORIZED')
})

test('unknown rewards and out-of-range days are rejected', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const { token } = await register(env, now)

  for (const day of [0, 32, 999, -1]) {
    const res = await call(env, 'POST', '/v1/claim', {
      now,
      token,
      body: { day, reward_id: 'theme-neon' }
    })
    assert.equal(res.status, 400, `day=${day}`)
    assert.equal(res.json.error.code, 'INVALID_REQUEST')
  }

  const res = await call(env, 'POST', '/v1/claim', {
    now,
    token,
    body: { day: 5, reward_id: 'theme-neon' }
  })
  assert.equal(res.status, 200)
  assert.equal(res.json.reward_id, 'snow-first')
})

test('clientIp trusts only cf-connecting-ip', () => {
  const withCf = new Request('https://rewards.kolaars.ru/health', {
    headers: { 'cf-connecting-ip': ' 203.0.113.5 ', 'x-forwarded-for': '198.51.100.1' }
  })
  assert.equal(clientIp(withCf), '203.0.113.5')
  const onlyXff = new Request('https://rewards.kolaars.ru/health', {
    headers: { 'x-forwarded-for': '198.51.100.1' }
  })
  assert.equal(clientIp(onlyXff), 'local')
})

const STEAM_A = '76561198000000001'
const STEAM_B = '76561198000000002'

function fakeSteamVerify(options = {}) {
  const calls = []
  const fetchImpl = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method,
      headers: init?.headers,
      body: String(init?.body || '')
    })
    if (options.throws) throw new TypeError('steam unavailable')
    if (options.status && options.status !== 200) {
      return new Response('error', { status: options.status })
    }
    const valid = options.valid !== false
    return new Response(
      `ns:http://specs.openid.net/auth/2.0\nis_valid:${valid ? 'true' : 'false'}\n`,
      { status: 200, headers: { 'content-type': 'text/plain' } }
    )
  }
  return { fetchImpl, calls }
}

function parseSteamAuth(authUrl) {
  const url = new URL(authUrl)
  assert.equal(url.origin, 'https://steamcommunity.com')
  assert.equal(url.pathname, '/openid/login')
  const returnTo = new URL(url.searchParams.get('openid.return_to'))
  assert.equal(returnTo.origin, 'https://rewards.kolaars.ru')
  assert.equal(returnTo.pathname, '/v1/steam/callback')
  return { url, returnTo, state: returnTo.searchParams.get('state') }
}

function steamCallbackPath(authUrl, steamId, overrides = {}) {
  const { returnTo, state } = parseSteamAuth(authUrl)
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'id_res',
    'openid.op_endpoint': 'https://steamcommunity.com/openid/login',
    'openid.claimed_id': `https://steamcommunity.com/openid/id/${steamId}`,
    'openid.identity': `https://steamcommunity.com/openid/id/${steamId}`,
    'openid.return_to': returnTo.toString(),
    'openid.realm': 'https://rewards.kolaars.ru',
    'openid.response_nonce': '2027-01-10T12:00:00Znonce',
    'openid.assoc_handle': '1234567890',
    'openid.signed':
      'signed,mode,identity,return_to,response_nonce,assoc_handle,claimed_id,op_endpoint',
    'openid.sig': 'demo-signature',
    state
  })
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null) params.delete(key)
    else params.set(key, value)
  }
  return { path: `/v1/steam/callback?${params.toString()}`, state, returnTo }
}

async function startSteamLink(
  env,
  now,
  token,
  callbackUrl = 'http://127.0.0.1:43123/steam/callback'
) {
  return call(env, 'POST', '/v1/steam/start', {
    now,
    token,
    body: { callback_url: callbackUrl }
  })
}

async function completeSteamCallback(env, now, authUrl, steamId, options = {}) {
  const verify = options.verify || fakeSteamVerify()
  const { path, state } = steamCallbackPath(authUrl, steamId, options.overrides || {})
  const res = await call(env, 'GET', path, {
    now: options.now ?? now,
    deps: { fetchImpl: verify.fetchImpl },
    ip: options.ip
  })
  return { res, verify, state }
}

function codeFromLocation(location) {
  assert.ok(location, 'redirect location is missing')
  const url = new URL(location)
  const code = url.searchParams.get('code')
  assert.match(code, /^[a-f0-9]{64}$/)
  return { url, code, state: url.searchParams.get('state') }
}

test('steam migration seeds device mappings and enforces unique steam id', async () => {
  const DB = createFakeD1()
  await DB.exec(migration)
  const nowIso = new Date(mskMonth(2027, 1, 1)).toISOString()
  DB.rawQuery("INSERT INTO users (id, device_hash, steam_id, created_at, updated_at) VALUES ('u1', 'h1', NULL, ?, ?)", nowIso, nowIso)
  await DB.exec(steamMigration)
  const mappings = DB.rawQuery('SELECT device_hash, user_id FROM user_devices ORDER BY device_hash')
  assert.deepEqual(mappings, [{ device_hash: 'h1', user_id: 'u1' }])
  DB.rawQuery("UPDATE users SET steam_id = ? WHERE id = 'u1'", STEAM_A)
  assert.throws(() => {
    DB.rawQuery(
      "INSERT INTO users (id, device_hash, steam_id, created_at, updated_at) VALUES ('u2', 'h2', ?, ?, ?)",
      STEAM_A,
      nowIso,
      nowIso
    )
  })
  DB.rawQuery(
    "INSERT INTO users (id, device_hash, steam_id, created_at, updated_at) VALUES ('u3', 'h3', NULL, ?, ?)",
    nowIso,
    nowIso
  )
  const rows = DB.rawQuery('SELECT id, steam_id FROM users ORDER BY id')
  assert.deepEqual(rows, [
    { id: 'u1', steam_id: STEAM_A },
    { id: 'u3', steam_id: null }
  ])
  DB.close()
})

test('steam link start requires auth and validates strict loopback callback', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const user = await register(env, now)

  const noAuth = await call(env, 'POST', '/v1/steam/start', {
    now,
    body: { callback_url: 'http://127.0.0.1:43123/steam/callback' }
  })
  assert.equal(noAuth.status, 401)

  const invalidCallbacks = [
    'http://localhost:43123/steam/callback',
    'https://127.0.0.1:43123/steam/callback',
    'http://127.0.0.1:43123/other',
    'http://127.0.0.1:43123/steam/callback?x=1',
    'http://127.0.0.1:43123/steam/callback#frag',
    'http://user:pass@127.0.0.1:43123/steam/callback',
    'http://127.0.0.1/steam/callback',
    'http://127.0.0.2:43123/steam/callback',
    'http://127.0.0.1:0/steam/callback',
    'not a url',
    123,
    null
  ]
  for (const callback_url of invalidCallbacks) {
    const res = await call(env, 'POST', '/v1/steam/start', {
      now,
      token: user.token,
      body: { callback_url }
    })
    assert.equal(res.status, 400, `callback=${String(callback_url)}`)
    assert.equal(res.json.error.code, 'INVALID_REQUEST')
  }

  const res = await startSteamLink(env, now, user.token, 'http://127.0.0.1:43123/steam/callback')
  assert.equal(res.status, 200, res.text)
  const { url, returnTo, state } = parseSteamAuth(res.json.auth_url)
  assert.equal(url.searchParams.get('openid.mode'), 'checkid_setup')
  assert.equal(res.json.auth_url.includes(user.token), false)
  assert.equal(returnTo.searchParams.get('state'), state)
  assert.match(state, /^[a-f0-9]{64}$/)
  assert.equal(url.searchParams.get('openid.realm'), 'https://rewards.kolaars.ru')
  assert.equal(
    url.searchParams.get('openid.identity'),
    'http://specs.openid.net/auth/2.0/identifier_select'
  )
  assert.equal(
    url.searchParams.get('openid.claimed_id'),
    'http://specs.openid.net/auth/2.0/identifier_select'
  )
  assert.equal(
    res.json.expires_at,
    new Date(now + 10 * 60 * 1000).toISOString()
  )
  assert.equal(res.headers.get('cache-control'), 'no-store')

  const links = env.DB.rawQuery('SELECT * FROM steam_links')
  assert.equal(links.length, 1)
  assert.equal(links[0].state_hash, crypto.createHash('sha256').update(state).digest('hex'))
  assert.notEqual(links[0].state_hash, state)
  assert.equal(links[0].user_id, user.user_id)
  assert.equal(links[0].callback_url, 'http://127.0.0.1:43123/steam/callback')
  assert.equal(links[0].used_at, null)
})

test('steam callback verifies OpenID assertion and redirects with one-time code', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const user = await register(env, now)
  await call(env, 'POST', '/v1/claim', { now, token: user.token, body: { day: 1 } })
  const start = await startSteamLink(env, now, user.token)
  assert.equal(start.status, 200, start.text)

  const verify = fakeSteamVerify()
  const { path, state } = steamCallbackPath(start.json.auth_url, STEAM_A)
  const cb = await call(env, 'GET', path, {
    now: now + 1000,
    deps: { fetchImpl: verify.fetchImpl }
  })
  assert.equal(cb.status, 302, cb.text)
  assert.equal(cb.headers.get('cache-control'), 'no-store')
  assert.equal(cb.headers.get('referrer-policy'), 'no-referrer')
  const { url, code, state: returnedState } = codeFromLocation(cb.headers.get('location'))
  assert.equal(url.origin, 'http://127.0.0.1:43123')
  assert.equal(url.pathname, '/steam/callback')
  assert.equal(returnedState, state)

  assert.equal(verify.calls.length, 1)
  assert.equal(verify.calls[0].url, 'https://steamcommunity.com/openid/login')
  assert.equal(verify.calls[0].method, 'POST')
  assert.match(verify.calls[0].headers['content-type'], /application\/x-www-form-urlencoded/)
  const verifyBody = new URLSearchParams(verify.calls[0].body)
  assert.equal(verifyBody.get('openid.mode'), 'check_authentication')
  assert.equal(verifyBody.get('openid.return_to'), `https://rewards.kolaars.ru/v1/steam/callback?state=${state}`)
  assert.equal(verifyBody.get('openid.claimed_id'), `https://steamcommunity.com/openid/id/${STEAM_A}`)

  const links = env.DB.rawQuery('SELECT * FROM steam_links')
  assert.equal(links.length, 1)
  assert.ok(links[0].used_at)
  assert.equal(links[0].steam_id, STEAM_A)
  assert.equal(links[0].code_hash, crypto.createHash('sha256').update(code).digest('hex'))
  assert.notEqual(links[0].code_hash, code)
  assert.equal(links[0].code_expires_at, new Date(now + 1000 + 2 * 60 * 1000).toISOString())
  assert.equal(links[0].exchanged_at, null)
  const users = env.DB.rawQuery('SELECT steam_id FROM users')
  assert.equal(users[0].steam_id, null)
  assert.equal(cb.headers.get('access-control-allow-origin'), null)

  const replay = await call(env, 'GET', path, {
    now: now + 2000,
    deps: { fetchImpl: verify.fetchImpl }
  })
  assert.equal(replay.status, 409)
  assert.equal(replay.json.error.code, 'LINK_ALREADY_USED')
  assert.equal(verify.calls.length, 1)
})

test('steam callback rejects invalid assertions, cancellations and expired links', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const user = await register(env, now)

  const invalidCases = [
    { 'openid.op_endpoint': 'https://steamcommunity.com/openid/login/' },
    { 'openid.realm': 'https://evil.example' },
    { 'openid.return_to': 'https://rewards.kolaars.ru/v1/steam/callback?state=other' },
    { 'openid.claimed_id': 'https://evil.example/openid/id/76561198000000001' },
    { 'openid.identity': 'https://steamcommunity.com/openid/id/76561198000000002' },
    { 'openid.signed': 'mode,identity,return_to' },
    { 'openid.sig': null },
    { 'openid.mode': 'id_res ' }
  ]
  for (const overrides of invalidCases) {
    const start = await startSteamLink(env, now, user.token)
    const { path, state } = steamCallbackPath(start.json.auth_url, STEAM_A, overrides)
    const verify = fakeSteamVerify()
    const res = await call(env, 'GET', path, {
      now,
      deps: { fetchImpl: verify.fetchImpl }
    })
    assert.equal(res.status, 302, JSON.stringify(overrides))
    const location = new URL(res.headers.get('location'))
    assert.equal(location.origin, 'http://127.0.0.1:43123')
    assert.equal(location.searchParams.get('error'), 'verification_failed', JSON.stringify(overrides))
    assert.equal(location.searchParams.get('state'), state)
    assert.equal(location.searchParams.get('code'), null)
    if (overrides['openid.sig'] === null) {
      assert.equal(verify.calls.length, 0)
    }
  }

  const failedStart = await startSteamLink(env, now, user.token)
  const invalidVerify = await completeSteamCallback(env, now, failedStart.json.auth_url, STEAM_A, {
    verify: fakeSteamVerify({ valid: false })
  })
  assert.equal(invalidVerify.res.status, 302)
  assert.equal(new URL(invalidVerify.res.headers.get('location')).searchParams.get('error'), 'verification_failed')
  assert.equal(invalidVerify.verify.calls.length, 1)

  const downStart = await startSteamLink(env, now, user.token)
  const down = await completeSteamCallback(env, now, downStart.json.auth_url, STEAM_A, {
    verify: fakeSteamVerify({ throws: true })
  })
  assert.equal(new URL(down.res.headers.get('location')).searchParams.get('error'), 'steam_unavailable')

  const cancelStart = await startSteamLink(env, now, user.token)
  const { returnTo, state } = parseSteamAuth(cancelStart.json.auth_url)
  const cancelVerify = fakeSteamVerify()
  const cancel = await call(
    env,
    'GET',
    `/v1/steam/callback?state=${state}&openid.mode=cancel`,
    { now, deps: { fetchImpl: cancelVerify.fetchImpl } }
  )
  assert.equal(cancel.status, 302)
  const cancelLocation = new URL(cancel.headers.get('location'))
  assert.equal(cancelLocation.searchParams.get('error'), 'cancelled')
  assert.equal(cancelLocation.searchParams.get('code'), null)
  assert.equal(cancelVerify.calls.length, 0)
  assert.ok(new URL(returnTo).searchParams.get('state'))

  const badState = await call(env, 'GET', '/v1/steam/callback?state=xyz', { now })
  assert.equal(badState.status, 400)
  assert.equal(badState.json.error.code, 'INVALID_STATE')
  const unknownState = await call(env, 'GET', `/v1/steam/callback?state=${'a'.repeat(64)}`, { now })
  assert.equal(unknownState.status, 400)
  assert.equal(unknownState.json.error.code, 'INVALID_STATE')

  const expiredStart = await startSteamLink(env, now, user.token)
  const expiredVerify = fakeSteamVerify()
  const expiredPath = steamCallbackPath(expiredStart.json.auth_url, STEAM_A).path
  const expired = await call(env, 'GET', expiredPath, {
    now: now + 10 * 60 * 1000 + 1,
    deps: { fetchImpl: expiredVerify.fetchImpl }
  })
  assert.equal(expired.status, 410)
  assert.equal(expired.json.error.code, 'LINK_EXPIRED')
  assert.equal(expiredVerify.calls.length, 0)
})

test('steam exchange binds SteamID64, rotates token and exposes linked steam', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const user = await register(env, now)
  await call(env, 'POST', '/v1/claim', { now, token: user.token, body: { day: 1 } })
  const start = await startSteamLink(env, now, user.token)
  const cb = await completeSteamCallback(env, now + 1000, start.json.auth_url, STEAM_A)
  assert.equal(cb.res.status, 302)
  const { code } = codeFromLocation(cb.res.headers.get('location'))

  const exchange = await call(env, 'POST', '/v1/steam/exchange', {
    now: now + 2000,
    token: user.token,
    body: { code }
  })
  assert.equal(exchange.status, 200, exchange.text)
  assert.equal(exchange.json.user_id, user.user_id)
  assert.equal(exchange.json.steam_id, STEAM_A)
  assert.equal(exchange.json.merged, false)
  assert.match(exchange.json.token, /^[a-f0-9]{64}$/)
  assert.notEqual(exchange.json.token, user.token)
  assert.equal(exchange.json.calendar.steam.linked, true)
  assert.equal(exchange.json.calendar.steam.steam_id, STEAM_A)
  assert.equal(exchange.json.calendar.progress.claimed, 1)
  assert.ok(exchange.json.calendar.unlocked.includes('new-year-night'))
  assert.equal(exchange.json.expires_at, new Date(now + 2000 + 180 * 24 * 60 * 60 * 1000).toISOString())

  const users = env.DB.rawQuery('SELECT id, steam_id FROM users')
  assert.deepEqual(users, [{ id: user.user_id, steam_id: STEAM_A }])
  const links = env.DB.rawQuery('SELECT exchanged_at, linked_user_id FROM steam_links')
  assert.ok(links[0].exchanged_at)
  assert.equal(links[0].linked_user_id, user.user_id)
  const tokens = env.DB.rawQuery('SELECT token_hash, user_id, revoked_at FROM tokens ORDER BY created_at')
  assert.equal(tokens.length, 2)
  assert.equal(tokens[0].revoked_at !== null, true)
  assert.equal(tokens[1].revoked_at, null)
  assert.equal(tokens[1].token_hash, crypto.createHash('sha256').update(exchange.json.token).digest('hex'))

  const oldCal = await call(env, 'GET', '/v1/calendar', { now, token: user.token })
  assert.equal(oldCal.status, 401)
  const newCal = await call(env, 'GET', '/v1/calendar', {
    now: now + 3000,
    token: exchange.json.token
  })
  assert.equal(newCal.status, 200)
  assert.equal(newCal.json.steam.linked, true)
  assert.equal(newCal.json.steam.steam_id, STEAM_A)
  assert.equal(newCal.json.progress.claimed, 1)
  const me = await call(env, 'GET', '/v1/me', { now, token: exchange.json.token })
  assert.equal(me.status, 200)
  assert.deepEqual(me.json.steam, { linked: true, steam_id: STEAM_A })

  const replay = await call(env, 'POST', '/v1/steam/exchange', {
    now: now + 3000,
    token: exchange.json.token,
    body: { code }
  })
  assert.equal(replay.status, 409)
  assert.equal(replay.json.error.code, 'CODE_ALREADY_USED')
})

test('steam exchange validates code ownership, expiry and existing link', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 10, 12, 0, 0)
  const alice = await register(env, now, { seed: 'alice' })
  const bob = await register(env, now, { seed: 'bob' })

  const start = await startSteamLink(env, now, alice.token)
  const cb = await completeSteamCallback(env, now, start.json.auth_url, STEAM_A)
  const { code } = codeFromLocation(cb.res.headers.get('location'))

  const badFormat = await call(env, 'POST', '/v1/steam/exchange', {
    now,
    token: alice.token,
    body: { code: 'xyz' }
  })
  assert.equal(badFormat.status, 400)
  assert.equal(badFormat.json.error.code, 'INVALID_REQUEST')
  const unknown = await call(env, 'POST', '/v1/steam/exchange', {
    now,
    token: alice.token,
    body: { code: 'f'.repeat(64) }
  })
  assert.equal(unknown.status, 400)
  assert.equal(unknown.json.error.code, 'INVALID_CODE')

  const wrongUser = await call(env, 'POST', '/v1/steam/exchange', {
    now,
    token: bob.token,
    body: { code }
  })
  assert.equal(wrongUser.status, 403)
  assert.equal(wrongUser.json.error.code, 'INVALID_LINK')

  const noAuth = await call(env, 'POST', '/v1/steam/exchange', {
    now,
    body: { code }
  })
  assert.equal(noAuth.status, 401)

  const expired = await call(env, 'POST', '/v1/steam/exchange', {
    now: now + 3 * 60 * 1000,
    token: alice.token,
    body: { code }
  })
  assert.equal(expired.status, 410)
  assert.equal(expired.json.error.code, 'CODE_EXPIRED')

  const freshStart = await startSteamLink(env, now, alice.token)
  const freshCb = await completeSteamCallback(env, now, freshStart.json.auth_url, STEAM_A)
  const freshCode = codeFromLocation(freshCb.res.headers.get('location')).code
  const bound = await call(env, 'POST', '/v1/steam/exchange', {
    now: now + 1000,
    token: alice.token,
    body: { code: freshCode }
  })
  assert.equal(bound.status, 200, bound.text)

  const otherStart = await startSteamLink(env, now + 2000, bound.json.token)
  const otherCb = await completeSteamCallback(
    env,
    now + 2000,
    otherStart.json.auth_url,
    STEAM_B
  )
  const otherCode = codeFromLocation(otherCb.res.headers.get('location')).code
  const conflict = await call(env, 'POST', '/v1/steam/exchange', {
    now: now + 3000,
    token: bound.json.token,
    body: { code: otherCode }
  })
  assert.equal(conflict.status, 409)
  assert.equal(conflict.json.error.code, 'ALREADY_LINKED')
  const cal = await call(env, 'GET', '/v1/calendar', {
    now: now + 3000,
    token: bound.json.token
  })
  assert.equal(cal.json.steam.steam_id, STEAM_A)
})

test('linking another device to the same SteamID64 merges claims and devices', async () => {
  const env = await setup()
  const now = mskMonth(2027, 1, 31, 12, 0, 0)
  const deviceAId = deviceId('merge-a')
  const deviceBId = deviceId('merge-b')

  const regA = await call(env, 'POST', '/v1/register', {
    now,
    body: { device_id: deviceAId }
  })
  const regB = await call(env, 'POST', '/v1/register', {
    now,
    body: { device_id: deviceBId }
  })
  assert.equal(regA.status, 200)
  assert.equal(regB.status, 200)
  assert.notEqual(regA.json.user_id, regB.json.user_id)

  for (const day of [1, 2]) {
    const res = await call(env, 'POST', '/v1/claim', {
      now,
      token: regA.json.token,
      body: { day }
    })
    assert.equal(res.status, 200, res.text)
  }
  for (const day of [3, 4, 5, 6, 7]) {
    const res = await call(env, 'POST', '/v1/claim', {
      now,
      token: regB.json.token,
      body: { day }
    })
    assert.equal(res.status, 200, res.text)
  }

  const startB = await startSteamLink(env, now, regB.json.token)
  const cbB = await completeSteamCallback(env, now, startB.json.auth_url, STEAM_A)
  const codeB = codeFromLocation(cbB.res.headers.get('location')).code
  const boundB = await call(env, 'POST', '/v1/steam/exchange', {
    now: now + 1000,
    token: regB.json.token,
    body: { code: codeB }
  })
  assert.equal(boundB.status, 200, boundB.text)
  assert.equal(boundB.json.calendar.progress.claimed, 5)
  const tokenB = boundB.json.token

  const startA = await startSteamLink(env, now + 2000, regA.json.token)
  const cbA = await completeSteamCallback(env, now + 2000, startA.json.auth_url, STEAM_A)
  const codeA = codeFromLocation(cbA.res.headers.get('location')).code
  const merged = await call(env, 'POST', '/v1/steam/exchange', {
    now: now + 3000,
    token: regA.json.token,
    body: { code: codeA }
  })
  assert.equal(merged.status, 200, merged.text)
  assert.equal(merged.json.merged, true)
  assert.equal(merged.json.user_id, regB.json.user_id)
  assert.equal(merged.json.steam_id, STEAM_A)
  assert.equal(merged.json.calendar.progress.claimed, 7)
  assert.equal(merged.json.calendar.steam.linked, true)
  assert.equal(merged.json.calendar.steam.steam_id, STEAM_A)
  assert.equal(merged.json.calendar.milestones.find((m) => m.threshold === 7).achieved, true)
  assert.ok(merged.json.calendar.unlocked.includes('title-polar-explorer'))
  const tokenMerged = merged.json.token

  const oldA = await call(env, 'GET', '/v1/calendar', { now: now + 4000, token: regA.json.token })
  assert.equal(oldA.status, 401)
  const stillB = await call(env, 'GET', '/v1/calendar', { now: now + 4000, token: tokenB })
  assert.equal(stillB.status, 200)
  assert.equal(stillB.json.progress.claimed, 7)

  const claimsForA = env.DB.rawQuery(
    'SELECT COUNT(*) AS count FROM claims WHERE user_id = ?',
    regA.json.user_id
  )
  assert.equal(claimsForA[0].count, 0)
  const claimsForB = env.DB.rawQuery(
    'SELECT COUNT(*) AS count FROM claims WHERE user_id = ? AND event_year = 2027 AND day BETWEEN 1 AND 31',
    regB.json.user_id
  )
  assert.equal(claimsForB[0].count, 7)
  const devices = env.DB.rawQuery(
    'SELECT device_hash, user_id FROM user_devices WHERE device_hash IN (?, ?) ORDER BY device_hash',
    crypto.createHash('sha256').update(deviceAId).digest('hex'),
    crypto.createHash('sha256').update(deviceBId).digest('hex')
  )
  assert.equal(devices.length, 2)
  assert.equal(devices.every((row) => row.user_id === regB.json.user_id), true)

  const reRegisterA = await call(env, 'POST', '/v1/register', {
    now: now + 5000,
    body: { device_id: deviceAId }
  })
  assert.equal(reRegisterA.status, 200)
  assert.equal(reRegisterA.json.created, false)
  assert.equal(reRegisterA.json.user_id, regB.json.user_id)
  const calAfter = await call(env, 'GET', '/v1/calendar', {
    now: now + 5000,
    token: reRegisterA.json.token
  })
  assert.equal(calAfter.json.progress.claimed, 7)
  assert.equal(calAfter.json.steam.steam_id, STEAM_A)

  const links = env.DB.rawQuery('SELECT state_hash, linked_user_id FROM steam_links WHERE linked_user_id IS NOT NULL')
  assert.equal(links.length, 2)
  assert.equal(links.every((row) => row.linked_user_id === regB.json.user_id), true)
})
