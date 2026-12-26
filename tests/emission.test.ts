import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  EmissionData,
  EmissionError,
  fetchEmission,
  fmtAgo,
  fmtClock,
  fmtDuration,
  fmtDurationLong,
  formatLocal,
  monotonicSeconds,
  parseDateTime,
  parsePayload,
  serverReference
} from '../src/main/emission'
import { jsonResponse } from './helpers'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('parseDateTime', () => {
  it('treats naive ISO timestamps as UTC', () => {
    expect(parseDateTime('2026-12-26T10:15:30')?.toISOString()).toBe('2026-12-26T10:15:30.000Z')
  })

  it('accepts Z and explicit offsets', () => {
    expect(parseDateTime('2026-12-26T10:15:30Z')?.toISOString()).toBe('2026-12-26T10:15:30.000Z')
    expect(parseDateTime('2026-12-26T10:15:30z')?.toISOString()).toBe('2026-12-26T10:15:30.000Z')
    expect(parseDateTime('2026-12-26T13:15:30+03:00')?.toISOString()).toBe(
      '2026-12-26T10:15:30.000Z'
    )
    expect(parseDateTime('2026-12-26T05:15:30-0500')?.toISOString()).toBe(
      '2026-12-26T10:15:30.000Z'
    )
  })

  it('parses fractional seconds and date-only values', () => {
    expect(parseDateTime('2026-12-26T10:15:30.250Z')?.toISOString()).toBe(
      '2026-12-26T10:15:30.250Z'
    )
    expect(parseDateTime('2026-12-26')?.toISOString()).toBe('2026-12-26T00:00:00.000Z')
  })

  it('returns null for missing, empty or invalid values', () => {
    expect(parseDateTime(null)).toBeNull()
    expect(parseDateTime(undefined)).toBeNull()
    expect(parseDateTime(12345)).toBeNull()
    expect(parseDateTime('')).toBeNull()
    expect(parseDateTime('   ')).toBeNull()
    expect(parseDateTime('not-a-date')).toBeNull()
  })
})

describe('EMISSION parsing', () => {
  const ref = new Date('2026-12-26T12:00:00.000Z')

  it('parses active and previous emission timestamps', () => {
    const data = parsePayload(
      {
        currentStart: '2026-12-26T11:58:00',
        previousStart: '2026-12-26T08:00:00Z',
        previousEnd: '2026-12-26T08:04:00Z'
      },
      { reference: ref, monotonic: 10 }
    )
    expect(data.active).toBe(true)
    expect(data.currentStart?.toISOString()).toBe('2026-12-26T11:58:00.000Z')
    expect(data.previousStart?.toISOString()).toBe('2026-12-26T08:00:00.000Z')
    expect(data.previousEnd?.toISOString()).toBe('2026-12-26T08:04:00.000Z')
    expect(data.lastDuration()).toBe(240)
    expect(data.reference).toBe(ref)
    expect(data.monotonic).toBe(10)
  })

  it('parses an idle response and missing fields', () => {
    const data = parsePayload({ currentStart: null, previousStart: null, previousEnd: null }, { reference: ref, monotonic: 0 })
    expect(data.active).toBe(false)
    expect(data.lastDuration()).toBeNull()
    const empty = parsePayload({}, { reference: ref, monotonic: 0 })
    expect(empty.active).toBe(false)
    const nulls = parsePayload(
      { currentStart: null, previousStart: null, previousEnd: null },
      { reference: ref, monotonic: 0 }
    )
    expect(nulls.currentStart).toBeNull()
  })

  it('rejects non-object payloads and payloads without known keys', () => {
    for (const bad of [null, 'text', 42, [], { foo: 'bar' }]) {
      expect(() => parsePayload(bad)).toThrow(EmissionError)
    }
  })

  it('derives the current time from reference plus monotonic delta, clamped at zero', () => {
    const data = new EmissionData({ reference: ref, monotonic: 100 })
    expect(data.now(90).toISOString()).toBe(ref.toISOString())
    expect(data.now(100).toISOString()).toBe(ref.toISOString())
    expect(data.now(145).toISOString()).toBe('2026-12-26T12:00:45.000Z')
    expect(data.monotonic).toBe(100)
  })

  it('returns null when the previous emission is incomplete or inverted', () => {
    const onlyStart = new EmissionData({
      previousStart: new Date('2026-12-26T08:00:00Z'),
      reference: ref,
      monotonic: 0
    })
    expect(onlyStart.lastDuration()).toBeNull()
    const inverted = new EmissionData({
      previousStart: new Date('2026-12-26T08:04:00Z'),
      previousEnd: new Date('2026-12-26T08:00:00Z'),
      reference: ref,
      monotonic: 0
    })
    expect(inverted.lastDuration()).toBe(0)
  })

  it('reads the HTTP Date header for the server reference clock', () => {
    const headers = new Headers({ Date: 'Sat, 26 Dec 2026 12:00:05 GMT' })
    expect(serverReference(headers)?.toISOString()).toBe('2026-12-26T12:00:05.000Z')
    expect(serverReference(new Headers())).toBeNull()
    expect(serverReference(new Headers({ Date: 'garbage' }))).toBeNull()
  })

  it('provides a monotonic clock in seconds', () => {
    const a = monotonicSeconds()
    const b = monotonicSeconds()
    expect(a).toBeGreaterThanOrEqual(0)
    expect(b).toBeGreaterThanOrEqual(a)
  })
})

describe('formatting helpers', () => {
  it('fmtClock renders a stopwatch', () => {
    expect(fmtClock(0)).toBe('0:00')
    expect(fmtClock(59.9)).toBe('0:59')
    expect(fmtClock(60)).toBe('1:00')
    expect(fmtClock(3599)).toBe('59:59')
    expect(fmtClock(3600)).toBe('1:00:00')
    expect(fmtClock(3661)).toBe('1:01:01')
    expect(fmtClock(-10)).toBe('0:00')
  })

  it('fmtDuration renders compact durations', () => {
    expect(fmtDuration(null)).toBe('')
    expect(fmtDuration(undefined)).toBe('')
    expect(fmtDuration(0)).toBe('0 с')
    expect(fmtDuration(59)).toBe('59 с')
    expect(fmtDuration(60)).toBe('1 мин')
    expect(fmtDuration(3599)).toBe('59 мин')
    expect(fmtDuration(3600)).toBe('1 ч')
    expect(fmtDuration(3660)).toBe('1 ч 1 мин')
    expect(fmtDuration(3725)).toBe('1 ч 2 мин')
    expect(fmtDuration(-5)).toBe('0 с')
  })

  it('fmtDurationLong renders detailed durations', () => {
    expect(fmtDurationLong(null)).toBe('')
    expect(fmtDurationLong(0)).toBe('0 с')
    expect(fmtDurationLong(42)).toBe('42 с')
    expect(fmtDurationLong(60)).toBe('1 мин')
    expect(fmtDurationLong(134)).toBe('2 мин 14 с')
    expect(fmtDurationLong(3600)).toBe('1 ч')
    expect(fmtDurationLong(3605)).toBe('1 ч 0 мин')
    expect(fmtDurationLong(3725)).toBe('1 ч 2 мин')
    expect(fmtDurationLong(86400 + 65)).toBe('24 ч 1 мин')
    expect(fmtDurationLong(-2)).toBe('0 с')
  })

  it('fmtAgo renders relative time', () => {
    expect(fmtAgo(-5)).toBe('только что')
    expect(fmtAgo(4)).toBe('только что')
    expect(fmtAgo(5)).toBe('5 с назад')
    expect(fmtAgo(59)).toBe('59 с назад')
    expect(fmtAgo(60)).toBe('1 мин назад')
    expect(fmtAgo(3599)).toBe('59 мин назад')
    expect(fmtAgo(3600)).toBe('1 ч назад')
    expect(fmtAgo(3660)).toBe('1 ч 1 мин назад')
    expect(fmtAgo(86400)).toBe('1 дн назад')
    expect(fmtAgo(86400 + 3600)).toBe('1 дн 1 ч назад')
    expect(fmtAgo(86400 + 3660)).toBe('1 дн 1 ч назад')
    expect(fmtAgo(2 * 86400 + 3605)).toBe('2 дн 1 ч назад')
  })

  it('formatLocal renders local time and prefixes another date', () => {
    const dt = new Date(2026, 11, 26, 9, 5, 7)
    expect(formatLocal(dt)).toBe('09:05')
    expect(formatLocal(dt, { seconds: true })).toBe('09:05:07')
    const sameDay = new Date(2026, 11, 26, 23, 0, 0)
    expect(formatLocal(dt, { reference: sameDay })).toBe('09:05')
    const nextDay = new Date(2026, 11, 27, 0, 1, 0)
    expect(formatLocal(dt, { reference: nextDay })).toBe('26.12 09:05')
    expect(formatLocal(null)).toBe('—')
    expect(formatLocal(undefined)).toBe('—')
  })
})

describe('fetchEmission', () => {
  it('requests the regional endpoint with the bearer token', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        { currentStart: null, previousStart: '2026-12-26T08:00:00Z', previousEnd: '2026-12-26T08:04:00Z' },
        {
          headers: { Date: 'Sat, 26 Dec 2026 12:00:00 GMT' }
        }
      )
    )
    vi.stubGlobal('fetch', fetchMock)

    const data = await fetchEmission('  secret-token  ', 'EU', 'https://api.test///', 5)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.test/eu/emission')
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer secret-token',
      Accept: 'application/json'
    })
    expect(data.reference.toISOString()).toBe('2026-12-26T12:00:00.000Z')
    expect(data.currentStart).toBeNull()
    expect(data.lastDuration()).toBe(240)
  })

  it('uses the current clock when the Date header is missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ currentStart: null, previousStart: null, previousEnd: null }))
    )
    const before = Date.now()
    const data = await fetchEmission('token')
    const after = Date.now()
    expect(data.reference.getTime()).toBeGreaterThanOrEqual(before)
    expect(data.reference.getTime()).toBeLessThanOrEqual(after)
  })

  it('rejects an empty token before making a request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchEmission('   ')).rejects.toThrow('Не указан токен API STALZONE')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [401, /Токен API отклонён \(HTTP 401\)/],
    [403, /Токен API отклонён \(HTTP 403\)/],
    [429, /Слишком много запросов.*HTTP 429/],
    [500, /API STALZONE вернул HTTP 500/]
  ])('maps HTTP %i to a readable EmissionError', async (status, message) => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse('error', { status })))
    await expect(fetchEmission('token')).rejects.toThrow(message)
  })

  it('maps non-JSON bodies and transport failures to EmissionError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse('<html>bad gateway</html>')))
    await expect(fetchEmission('token')).rejects.toThrow('API STALZONE вернул не JSON')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network down')
      })
    )
    const error = await fetchEmission('token').catch((exc: unknown) => exc)
    expect(error).toBeInstanceOf(EmissionError)
    expect((error as Error).message).toBe('Нет связи с API STALZONE (TypeError)')
  })
})
