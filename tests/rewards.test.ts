import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DAY_REWARDS,
  EVENT_DAYS,
  EVENT_YEAR,
  MILESTONE_REWARDS,
  REWARD_CATALOG
} from '../src/shared/cosmetics'
import type { RewardsCalendar } from '../src/shared/types'
import {
  DEFAULT_REWARDS_URL,
  RewardsClient,
  RewardsError,
  isSafeSteamAuthUrl,
  normalizeCalendar,
  rewardsBaseUrl
} from '../src/main/rewards'
import { RewardsStore } from '../src/main/rewards-store'
import { makeTempDir, removeDir } from './helpers'

const dirs: string[] = []

function tempFile(name = 'rewards.dat'): string {
  const dir = makeTempDir('exboswitch-rewards-')
  dirs.push(dir)
  return path.join(dir, name)
}

afterEach(() => {
  vi.useRealTimers()
  for (const dir of dirs.splice(0)) removeDir(dir)
})

function mskMs(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0
): number {
  return Date.UTC(year, month - 1, day, hour - 3, minute, second, ms)
}

function dayStart(day: number): number {
  return Date.UTC(EVENT_YEAR, 0, 1) - 3 * 60 * 60 * 1000 + (day - 1) * 86400000
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function calendarPayload(
  nowMs: number,
  claimed: Set<number>,
  steam: RewardsCalendar['steam'] = { linked: false, steam_id: null }
): RewardsCalendar {
  const start = dayStart(1)
  const end = Date.UTC(EVENT_YEAR, 1, 1) - 3 * 60 * 60 * 1000
  const phase: RewardsCalendar['phase'] =
    nowMs < start ? 'before' : nowMs >= end ? 'ended' : 'active'
  const claimedCount = [...claimed].filter((day) => day >= 1 && day <= EVENT_DAYS).length
  const msk = new Date(nowMs + 3 * 60 * 60 * 1000)
  const days = DAY_REWARDS.map((reward) => {
    const day = reward.day as number
    const isClaimed = claimed.has(day)
    const status: RewardsCalendar['days'][number]['status'] = isClaimed
      ? 'claimed'
      : phase === 'active' && nowMs >= dayStart(day)
        ? 'available'
        : 'locked'
    return {
      day,
      reward_id: reward.id,
      kind: reward.kind,
      title: reward.name,
      status,
      claimed_at: isClaimed ? new Date(nowMs).toISOString() : null
    }
  })
  const milestones = MILESTONE_REWARDS.map((reward) => {
    const threshold = reward.milestone as number
    const achieved = claimedCount >= threshold
    return {
      threshold,
      reward_id: reward.id,
      kind: reward.kind,
      title: reward.name,
      achieved,
      achieved_at: achieved ? new Date(nowMs).toISOString() : null
    }
  })
  return {
    event_year: EVENT_YEAR,
    phase,
    now: {
      iso: new Date(nowMs).toISOString(),
      unix_ms: nowMs,
      date_msk: `${msk.getUTCFullYear()}-${pad2(msk.getUTCMonth() + 1)}-${pad2(msk.getUTCDate())}`,
      time_msk: `${pad2(msk.getUTCHours())}:${pad2(msk.getUTCMinutes())}:${pad2(msk.getUTCSeconds())}`
    },
    progress: { claimed: claimedCount, total: EVENT_DAYS },
    days,
    milestones,
    steam,
    unlocked: [
      ...DAY_REWARDS.filter((reward) => claimed.has(reward.day as number)).map((r) => r.id),
      ...MILESTONE_REWARDS.filter((r) => claimedCount >= (r.milestone as number)).map((r) => r.id)
    ]
  }
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  })
}

interface RecordedRequest {
  path: string
  method: string
  auth: string
  body: Record<string, unknown> | null
  redirect: string
}

function createFakeServer(now: () => number) {
  const claimed = new Set<number>()
  let currentToken = ''
  let registrations = 0
  let steamLinkedId: string | null = null
  let steamLinkTarget = '76561190000000001'
  let steamMerge = false
  let pendingCode = ''
  let pendingCallbackUrl = ''
  const requests: RecordedRequest[] = []
  let intercept:
    | ((req: RecordedRequest) => Response | null | Promise<Response | null>)
    | null = null

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const method = String(init?.method || 'GET').toUpperCase()
    const headers = new Headers(init?.headers as Record<string, string> | undefined)
    const auth = headers.get('authorization') || ''
    let body: Record<string, unknown> | null = null
    if (typeof init?.body === 'string') body = JSON.parse(init.body)
    const req: RecordedRequest = {
      path: url.pathname,
      method,
      auth,
      body,
      redirect: String(init?.redirect ?? '')
    }
    requests.push(req)
    if (intercept) {
      const injected = await intercept(req)
      if (injected) return injected
    }
    if (url.pathname === '/v1/register' && method === 'POST') {
      if (!/^[a-f0-9]{64}$/i.test(String(body?.device_id || ''))) {
        return json({ error: { code: 'INVALID_REQUEST', message: 'bad device' } }, 400)
      }
      registrations += 1
      currentToken = crypto.randomBytes(32).toString('hex')
      return json({
        user_id: 'user-demo',
        token: currentToken,
        expires_at: new Date(now() + 180 * 86400000).toISOString(),
        created: registrations === 1
      })
    }
    if (!currentToken || auth !== `Bearer ${currentToken}`) {
      return json(
        {
          error: {
            code: 'UNAUTHORIZED',
            message: 'Сессия наград недействительна. Обновите календарь.'
          }
        },
        401
      )
    }
    if (url.pathname === '/v1/steam/start' && method === 'POST') {
      pendingCallbackUrl = String(body?.callback_url || '')
      pendingCode = crypto.randomBytes(32).toString('hex')
      const params = new URLSearchParams({
        'openid.ns': 'http://specs.openid.net/auth/2.0',
        'openid.mode': 'checkid_setup',
        'openid.return_to':
          'https://rewards.kolaars.ru/v1/steam/callback?state=' + 'b'.repeat(64),
        'openid.realm': 'https://rewards.kolaars.ru',
        'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
        'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select'
      })
      return json({
        auth_url: `https://steamcommunity.com/openid/login?${params.toString()}`,
        expires_at: new Date(now() + 10 * 60 * 1000).toISOString()
      })
    }
    if (url.pathname === '/v1/steam/exchange' && method === 'POST') {
      if (body?.code !== pendingCode) {
        return json({ error: { code: 'INVALID_CODE', message: 'Код привязки недействителен.' } }, 400)
      }
      pendingCode = ''
      steamLinkedId = steamLinkTarget
      currentToken = crypto.randomBytes(32).toString('hex')
      return json({
        user_id: 'user-demo',
        steam_id: steamLinkedId,
        merged: steamMerge,
        token: currentToken,
        expires_at: new Date(now() + 180 * 86400000).toISOString(),
        calendar: calendarPayload(now(), claimed, {
          linked: true,
          steam_id: steamLinkedId
        })
      })
    }
    if (url.pathname === '/v1/calendar' && method === 'GET') {
      return json(
        calendarPayload(
          now(),
          claimed,
          steamLinkedId
            ? { linked: true, steam_id: steamLinkedId }
            : { linked: false, steam_id: null }
        )
      )
    }
    if (url.pathname === '/v1/claim' && method === 'POST') {
      const day = Number(body?.day)
      const nowMs = now()
      const start = dayStart(1)
      const end = Date.UTC(EVENT_YEAR, 1, 1) - 3 * 60 * 60 * 1000
      if (nowMs < start) {
        return json(
          {
            error: {
              code: 'EVENT_NOT_STARTED',
              message: 'Вахта ещё не началась: первая награда откроется 1 января 2027 в 00:00 МСК.'
            }
          },
          409
        )
      }
      if (nowMs >= end) {
        return json(
          {
            error: {
              code: 'EVENT_ENDED',
              message: 'Вахта завершена 31 января 2027. Забрать награды больше нельзя.'
            }
          },
          409
        )
      }
      if (!Number.isInteger(day) || day < 1 || day > EVENT_DAYS) {
        return json({ error: { code: 'INVALID_REQUEST', message: 'bad day' } }, 400)
      }
      if (nowMs < dayStart(day)) {
        return json(
          { error: { code: 'DAY_LOCKED', message: `Награда за ${day} января ещё закрыта.` } },
          409
        )
      }
      const already = claimed.has(day)
      claimed.add(day)
      return json({
        already_claimed: already,
        day,
        reward_id: DAY_REWARDS[day - 1].id,
        claimed_at: new Date(nowMs).toISOString(),
        calendar: calendarPayload(nowMs, claimed, steamLinkedId
          ? { linked: true, steam_id: steamLinkedId }
          : { linked: false, steam_id: null })
      })
    }
    return json({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
  }

  return {
    fetchImpl,
    claimed,
    requests,
    get registrations(): number {
      return registrations
    },
    get token(): string {
      return currentToken
    },
    get pendingCode(): string {
      return pendingCode
    },
    get callbackUrl(): string {
      return pendingCallbackUrl
    },
    setSteamLink(target: string, merged = false): void {
      steamLinkTarget = target
      steamMerge = merged
    },
    setToken(token: string): void {
      currentToken = token
    },
    setIntercept(
      fn: ((req: RecordedRequest) => Response | null | Promise<Response | null>) | null
    ): void {
      intercept = fn
    }
  }
}

function createClient(
  server: ReturnType<typeof createFakeServer>,
  options: { now: () => number; file?: string; timeoutMs?: number; store?: RewardsStore }
): { store: RewardsStore; client: RewardsClient; file: string } {
  const file = options.file ?? tempFile()
  const store = options.store ?? new RewardsStore(file)
  const client = new RewardsClient({
    store,
    baseUrl: 'http://127.0.0.1:8787',
    fetchImpl: server.fetchImpl,
    timeoutMs: options.timeoutMs ?? 10000,
    now: options.now
  })
  return { store, client, file }
}

describe('rewards client helpers', () => {
  it('resolves the base URL with dev override and safe fallback', () => {
    expect(rewardsBaseUrl({})).toBe(DEFAULT_REWARDS_URL)
    expect(
      rewardsBaseUrl({ EXBOSWITCH_REWARDS_URL: 'http://127.0.0.1:8787/' })
    ).toBe('http://127.0.0.1:8787')
    expect(
      rewardsBaseUrl({ EXBOSWITCH_REWARDS_URL: 'https://staging.example.test/api///' })
    ).toBe('https://staging.example.test/api')
    expect(rewardsBaseUrl({ EXBOSWITCH_REWARDS_URL: 'ftp://example.test' })).toBe(
      DEFAULT_REWARDS_URL
    )
    expect(rewardsBaseUrl({ EXBOSWITCH_REWARDS_URL: 'not a url' })).toBe(DEFAULT_REWARDS_URL)
    expect(
      rewardsBaseUrl(
        { EXBOSWITCH_REWARDS_URL: 'http://127.0.0.1:8787/' },
        { packaged: true }
      )
    ).toBe(DEFAULT_REWARDS_URL)
    expect(
      rewardsBaseUrl(
        { EXBOSWITCH_REWARDS_URL: 'https://staging.example.test/api///' },
        { packaged: true }
      )
    ).toBe('https://staging.example.test/api')
  })

  it('ignores an http override in packaged mode and uses redirect error for authorized requests', async () => {
    const saved = process.env.EXBOSWITCH_REWARDS_URL
    process.env.EXBOSWITCH_REWARDS_URL = 'http://127.0.0.1:8787/'
    try {
      const file = tempFile()
      const packaged = new RewardsClient({
        store: new RewardsStore(file),
        packaged: true
      })
      expect(packaged.getBaseUrl()).toBe(DEFAULT_REWARDS_URL)
      const dev = new RewardsClient({ store: new RewardsStore(file), packaged: false })
      expect(dev.getBaseUrl()).toBe('http://127.0.0.1:8787')
    } finally {
      if (saved === undefined) delete process.env.EXBOSWITCH_REWARDS_URL
      else process.env.EXBOSWITCH_REWARDS_URL = saved
    }

    const now = mskMs(2027, 1, 10, 12, 0, 0)
    const server = createFakeServer(() => now)
    const { client } = createClient(server, { now: () => now })
    await client.sync()
    await client.claim(1)
    expect(server.requests.map((req) => `${req.method} ${req.path} ${req.redirect}`)).toEqual([
      'POST /v1/register follow',
      'GET /v1/calendar error',
      'POST /v1/claim error'
    ])
  })

  it('validates and normalizes a calendar payload', () => {
    const now = mskMs(2027, 1, 10, 12, 34, 56)
    const payload = calendarPayload(now, new Set([1, 2]))
    const calendar = normalizeCalendar(payload)
    expect(calendar.event_year).toBe(2027)
    expect(calendar.phase).toBe('active')
    expect(calendar.now).toEqual({
      iso: new Date(now).toISOString(),
      unix_ms: now,
      date_msk: '2027-01-10',
      time_msk: '12:34:56'
    })
    expect(calendar.progress).toEqual({ claimed: 2, total: 31 })
    expect(calendar.days).toHaveLength(31)
    expect(calendar.days[0]).toMatchObject({
      day: 1,
      reward_id: 'new-year-night',
      kind: 'theme',
      title: 'Новогодняя ночь',
      status: 'claimed'
    })
    expect(calendar.days[9].status).toBe('available')
    expect(calendar.days[10].status).toBe('locked')
    expect(calendar.milestones.map((item) => item.threshold)).toEqual([7, 14, 21, 31])
    expect(calendar.milestones.every((item) => item.achieved === false)).toBe(true)
    expect(calendar.steam).toEqual({ linked: false, steam_id: null })
    expect(calendar.unlocked).toEqual(['new-year-night', 'frame-snowflake'])

    const linked = normalizeCalendar({
      ...payload,
      steam: { linked: true, steam_id: '76561190000000001' }
    })
    expect(linked.steam).toEqual({ linked: true, steam_id: '76561190000000001' })

    const withUnknown = { ...payload, unlocked: ['new-year-night', 'unknown', 'new-year-night', 5] }
    expect(normalizeCalendar(withUnknown).unlocked).toEqual(['new-year-night'])

    const cases: Array<[string, unknown]> = [
      ['not object', []],
      ['wrong year', { ...payload, event_year: 2026 }],
      ['wrong phase', { ...payload, phase: 'open' }],
      ['bad now', { ...payload, now: { ...payload.now, date_msk: '10.01.2027' } }],
      ['bad progress', { ...payload, progress: { claimed: 32, total: 31 } }],
      ['too few days', { ...payload, days: payload.days.slice(0, 30) }],
      [
        'mismatched day reward',
        {
          ...payload,
          days: payload.days.map((day, index) =>
            index === 0 ? { ...day, reward_id: 'polar-night' } : day
          )
        }
      ],
      [
        'bad status',
        {
          ...payload,
          days: payload.days.map((day, index) =>
            index === 0 ? { ...day, status: 'open' } : day
          )
        }
      ],
      [
        'bad milestone',
        {
          ...payload,
          milestones: payload.milestones.map((item, index) =>
            index === 0 ? { ...item, threshold: 8 } : item
          )
        }
      ],
      ['missing unlocked', { ...payload, unlocked: null }],
      ['steam not object', { ...payload, steam: 'linked' }],
      ['steam missing id', { ...payload, steam: { linked: true, steam_id: null } }],
      ['steam bad id', { ...payload, steam: { linked: true, steam_id: '123' } }],
      ['steam id without link', { ...payload, steam: { linked: false, steam_id: '76561190000000001' } }]
    ]
    for (const [label, value] of cases) {
      expect(() => normalizeCalendar(value), label).toThrow(RewardsError)
    }
  })
})

describe('RewardsClient state machine', () => {
  it('registers anonymously once and caches the calendar under DPAPI', async () => {
    let now = mskMs(2027, 1, 10, 12, 0, 0)
    const server = createFakeServer(() => now)
    const { store, client, file } = createClient(server, { now: () => now })

    expect(client.cachedCalendar()).toBeNull()
    expect(store.getToken()).toBe('')

    const calendar = await client.sync()
    expect(calendar.phase).toBe('active')
    expect(server.requests.map((req) => `${req.method} ${req.path}`)).toEqual([
      'POST /v1/register',
      'GET /v1/calendar'
    ])
    const deviceSecret = store.snapshot().device_secret
    expect(deviceSecret).toMatch(/^[a-f0-9]{64}$/)
    expect(server.requests[0].body?.device_id).toBe(
      crypto.createHash('sha256').update(deviceSecret, 'utf8').digest('hex')
    )
    expect(server.requests[0].auth).toBe('')
    expect(server.requests[1].auth).toBe(`Bearer ${server.token}`)
    expect(store.getToken()).toBe(server.token)
    expect(store.getCalendarSyncedAt()).toBe(now)
    expect(client.cachedCalendar()).toEqual(calendar)

    const rawFile = fs.readFileSync(file)
    expect(rawFile.toString('utf8')).not.toContain(server.token)
    expect(rawFile.toString('utf8')).not.toContain(deviceSecret)

    const reloadedStore = new RewardsStore(file)
    expect(reloadedStore.getToken()).toBe(server.token)
    expect(reloadedStore.snapshot().device_secret).toBe(deviceSecret)
    const reloadedClient = new RewardsClient({
      store: reloadedStore,
      baseUrl: 'http://127.0.0.1:8787',
      fetchImpl: server.fetchImpl,
      now: () => now
    })
    expect(reloadedClient.cachedCalendar()).toEqual(calendar)

    now += 60_000
    const second = await reloadedClient.sync()
    expect(second.now.unix_ms).toBe(now)
    expect(server.registrations).toBe(1)
    expect(server.requests.map((req) => req.path)).toEqual([
      '/v1/register',
      '/v1/calendar',
      '/v1/calendar'
    ])
  })

  it('re-registers and retries once when the stored token is rejected', async () => {
    const now = mskMs(2027, 1, 10, 12, 0, 0)
    const server = createFakeServer(() => now)
    const { store, client } = createClient(server, { now: () => now })
    await client.sync()
    const oldToken = store.getToken()
    store.setToken('f'.repeat(64))
    await client.sync()
    expect(server.registrations).toBe(2)
    expect(store.getToken()).toBe(server.token)
    expect(store.getToken()).not.toBe(oldToken)
    expect(store.getToken()).not.toBe('f'.repeat(64))
    expect(server.requests.map((req) => `${req.method} ${req.path}`)).toEqual([
      'POST /v1/register',
      'GET /v1/calendar',
      'GET /v1/calendar',
      'POST /v1/register',
      'GET /v1/calendar'
    ])
  })

  it('handles claim boundaries, catch-up, idempotency and milestones', async () => {
    let now = mskMs(2026, 12, 31, 23, 59, 59, 999)
    const server = createFakeServer(() => now)
    const { store, client } = createClient(server, { now: () => now })

    const before = await client.sync()
    expect(before.phase).toBe('before')
    expect(before.now.date_msk).toBe('2026-12-31')
    await expect(client.claim(1)).rejects.toMatchObject({
      code: 'EVENT_NOT_STARTED',
      status: 409
    })
    await expect(client.claim(1)).rejects.toThrow(/Вахта ещё не началась/)

    now = mskMs(2027, 1, 1, 0, 0, 0, 0)
    const start = await client.sync()
    expect(start.phase).toBe('active')
    expect(start.now.time_msk).toBe('00:00:00')
    expect(start.days[0].status).toBe('available')
    expect(start.days[1].status).toBe('locked')

    const first = await client.claim(1)
    expect(first.alreadyClaimed).toBe(false)
    expect(first.calendar.days[0].status).toBe('claimed')
    expect(first.calendar.progress.claimed).toBe(1)
    expect(store.getUnlocked()).toContain('new-year-night')
    expect(client.cachedCalendar()?.days[0].status).toBe('claimed')

    const duplicate = await client.claim(1)
    expect(duplicate.alreadyClaimed).toBe(true)
    expect(duplicate.calendar.progress.claimed).toBe(1)
    expect(store.getUnlocked().filter((id) => id === 'new-year-night')).toHaveLength(1)

    await expect(client.claim(2)).rejects.toMatchObject({ code: 'DAY_LOCKED' })
    await expect(client.claim(2)).rejects.toThrow(/Награда за 2 января ещё закрыта/)

    now = mskMs(2027, 1, 31, 23, 59, 59, 999)
    const catchUp = await client.claim(5)
    expect(catchUp.calendar.days[4].status).toBe('claimed')

    let expected = 2
    for (let day = 2; day <= 31; day++) {
      if (day === 5) continue
      expected += 1
      const result = await client.claim(day)
      expect(result.calendar.progress.claimed).toBe(expected)
    }
    const full = client.cachedCalendar()
    expect(full?.progress.claimed).toBe(31)
    expect(full?.unlocked).toHaveLength(REWARD_CATALOG.length)
    expect(full?.milestones.every((item) => item.achieved && item.achieved_at)).toBe(true)
    expect(store.getUnlocked()).toHaveLength(REWARD_CATALOG.length)

    now = mskMs(2027, 2, 1, 0, 0, 0, 0)
    const ended = await client.sync()
    expect(ended.phase).toBe('ended')
    await expect(client.claim(31)).rejects.toMatchObject({ code: 'EVENT_ENDED' })
  })

  it('maps network, timeout, rate limit, server and invalid responses', async () => {
    const now = mskMs(2027, 1, 10, 12, 0, 0)
    const server = createFakeServer(() => now)
    const { store, client } = createClient(server, { now: () => now })
    const good = await client.sync()
    expect(good.phase).toBe('active')

    server.setIntercept(() => json({ error: { code: 'RATE_LIMITED', message: 'slow down' } }, 429, { 'retry-after': '30' }))
    await expect(client.sync()).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
      offline: false
    })
    await expect(client.sync()).rejects.toThrow(/через 30 с/)

    server.setIntercept(() => json({ error: { code: 'INTERNAL', message: 'secret' } }, 500))
    await expect(client.sync()).rejects.toMatchObject({
      code: 'INTERNAL',
      status: 500,
      offline: true
    })
    await expect(client.sync()).rejects.toThrow(/временно недоступен/)
    expect(client.cachedCalendar()).toEqual(good)

    server.setIntercept(() => json('not-an-object'))
    await expect(client.sync()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    expect(client.cachedCalendar()).toEqual(good)
    expect(store.getUnlocked()).toEqual([])

    const mismatch = calendarPayload(now, new Set())
    mismatch.days[0] = { ...mismatch.days[0], reward_id: 'polar-night' }
    server.setIntercept(() => json(mismatch))
    await expect(client.sync()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })

    server.setIntercept(() => {
      throw new TypeError('fetch failed: connection reset')
    })
    let networkError: unknown = null
    try {
      await client.sync()
    } catch (exc) {
      networkError = exc
    }
    expect(networkError).toBeInstanceOf(RewardsError)
    expect((networkError as RewardsError).code).toBe('NETWORK')
    expect((networkError as RewardsError).offline).toBe(true)
    expect((networkError as RewardsError).message).toContain('Нет связи с сервером наград')
    expect((networkError as RewardsError).message).not.toContain(server.token)

    const timeoutStore = new RewardsStore(tempFile())
    const timeoutClient = new RewardsClient({
      store: timeoutStore,
      baseUrl: 'http://127.0.0.1:8787',
      fetchImpl: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          )
        }),
      timeoutMs: 5,
      now: () => now
    })
    await expect(timeoutClient.sync()).rejects.toMatchObject({
      code: 'TIMEOUT',
      offline: true
    })
    await expect(timeoutClient.sync()).rejects.toThrow(/не ответил вовремя/)
  })
})

describe('RewardsClient Steam link', () => {
  it('starts Steam link with loopback callback, exchanges one-time code and rotates token', async () => {
    const now = mskMs(2027, 1, 10, 12, 0, 0)
    const server = createFakeServer(() => now)
    const { store, client, file } = createClient(server, { now: () => now })
    await client.sync()
    await client.claim(1)
    const oldToken = store.getToken()

    const start = await client.startSteamLink('http://127.0.0.1:43123/steam/callback')
    expect(start.authUrl).toMatch(/^https:\/\/steamcommunity\.com\/openid\/login\?/)
    expect(start.expiresAt).toBe(new Date(now + 10 * 60 * 1000).toISOString())
    expect(server.callbackUrl).toBe('http://127.0.0.1:43123/steam/callback')
    expect(server.requests.at(-1)).toMatchObject({
      method: 'POST',
      path: '/v1/steam/start',
      redirect: 'error',
      body: { callback_url: 'http://127.0.0.1:43123/steam/callback' }
    })

    const code = server.pendingCode
    expect(code).toMatch(/^[a-f0-9]{64}$/)
    const result = await client.exchangeSteamLink(code)
    expect(result.merged).toBe(false)
    expect(result.calendar.steam).toEqual({ linked: true, steam_id: '76561190000000001' })
    expect(result.calendar.progress.claimed).toBe(1)
    expect(store.getToken()).toBe(server.token)
    expect(store.getToken()).not.toBe(oldToken)
    expect(client.cachedCalendar()?.steam.linked).toBe(true)
    expect(server.requests.at(-1)).toMatchObject({
      method: 'POST',
      path: '/v1/steam/exchange',
      redirect: 'error',
      body: { code }
    })
    const rawFile = fs.readFileSync(file, 'utf8')
    expect(rawFile).not.toContain(server.token)
    expect(rawFile).not.toContain(code)

    const requestsBefore = server.requests.length
    await expect(client.exchangeSteamLink('not-a-code')).rejects.toMatchObject({
      code: 'INVALID_CODE'
    })
    expect(server.requests.length).toBe(requestsBefore)
    await expect(client.exchangeSteamLink(code)).rejects.toMatchObject({
      code: 'INVALID_CODE',
      status: 400
    })
    await expect(client.exchangeSteamLink(code)).rejects.toThrow('Код привязки недействителен')

    const synced = await client.sync()
    expect(synced.steam).toEqual({ linked: true, steam_id: '76561190000000001' })
  })

  it('rejects unsafe Steam auth URLs and invalid link responses', async () => {
    const goodAuth =
      'https://steamcommunity.com/openid/login?' +
      new URLSearchParams({
        'openid.mode': 'checkid_setup',
        'openid.return_to': 'https://rewards.kolaars.ru/v1/steam/callback?state=abc',
        'openid.realm': 'https://rewards.kolaars.ru'
      }).toString()
    expect(isSafeSteamAuthUrl(goodAuth)).toBe(true)
    for (const bad of [
      '',
      'http://steamcommunity.com/openid/login?openid.mode=checkid_setup&openid.return_to=https%3A%2F%2Frewards.kolaars.ru&openid.realm=https%3A%2F%2Frewards.kolaars.ru',
      'https://evil.example/openid/login?openid.mode=checkid_setup&openid.return_to=https%3A%2F%2Frewards.kolaars.ru&openid.realm=https%3A%2F%2Frewards.kolaars.ru',
      'https://steamcommunity.com/openid/other?openid.mode=checkid_setup&openid.return_to=https%3A%2F%2Frewards.kolaars.ru&openid.realm=https%3A%2F%2Frewards.kolaars.ru',
      'https://user:pass@steamcommunity.com/openid/login?openid.mode=checkid_setup&openid.return_to=https%3A%2F%2Frewards.kolaars.ru&openid.realm=https%3A%2F%2Frewards.kolaars.ru',
      'https://steamcommunity.com/openid/login?openid.mode=id_res&openid.return_to=https%3A%2F%2Frewards.kolaars.ru&openid.realm=https%3A%2F%2Frewards.kolaars.ru',
      'https://steamcommunity.com/openid/login?openid.mode=checkid_setup&openid.return_to=http%3A%2F%2Frewards.kolaars.ru&openid.realm=https%3A%2F%2Frewards.kolaars.ru',
      `${goodAuth}#frag`
    ]) {
      expect(isSafeSteamAuthUrl(bad), bad).toBe(false)
    }

    const now = mskMs(2027, 1, 10, 12, 0, 0)
    const server = createFakeServer(() => now)
    const { client } = createClient(server, { now: () => now })
    await client.sync()

    const expiresAt = new Date(now + 10 * 60 * 1000).toISOString()
    const badStarts: unknown[] = [
      { auth_url: 'https://evil.example/openid/login', expires_at: expiresAt },
      { auth_url: goodAuth, expires_at: 'soon' },
      { auth_url: goodAuth }
    ]
    for (const payload of badStarts) {
      server.setIntercept((req) =>
        req.path === '/v1/steam/start' ? json(payload) : null
      )
      await expect(client.startSteamLink('http://127.0.0.1:43123/steam/callback')).rejects.toMatchObject({
        code: 'INVALID_RESPONSE'
      })
    }

    const calendar = calendarPayload(now, new Set([1]))
    const badExchanges: unknown[] = [
      { token: 'bad', calendar },
      {
        token: 'a'.repeat(64),
        calendar: calendarPayload(now, new Set([1]), { linked: false, steam_id: null })
      }
    ]
    for (const payload of badExchanges) {
      server.setIntercept((req) =>
        req.path === '/v1/steam/exchange' ? json(payload) : null
      )
      await expect(client.exchangeSteamLink('b'.repeat(64))).rejects.toMatchObject({
        code: 'INVALID_RESPONSE'
      })
    }

    server.setIntercept((req) =>
      req.path === '/v1/steam/exchange'
        ? json(
            {
              error: {
                code: 'ALREADY_LINKED',
                message: 'Этот профиль уже привязан к другому Steam-аккаунту.'
              }
            },
            409
          )
        : null
    )
    await expect(client.exchangeSteamLink('b'.repeat(64))).rejects.toMatchObject({
      code: 'ALREADY_LINKED',
      status: 409
    })
  })
})
