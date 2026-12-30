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

function mskMonth(year, month, day, hour = 0, minute = 0, second = 0, ms = 0) {
  return Date.UTC(year, month - 1, day, hour - 3, minute, second, ms)
}

async function setup() {
  const DB = createFakeD1()
  await DB.exec(migration)
  return { DB }
}

async function call(
  env,
  method,
  pathname,
  { now, token, body, rawBody, contentType, headers = {}, ip = '203.0.113.10' } = {}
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
  const response = await handleRequest(request, env, now ?? mskMonth(2027, 1, 10))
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
