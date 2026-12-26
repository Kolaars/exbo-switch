import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AGENT_LIVE_MS,
  DEFAULT_BASE,
  EMISSION_DURATION_SECONDS,
  EMISSION_TO_STORM_SECONDS,
  PHASE_ACTIVE,
  PHASE_ENDING,
  PHASE_PREPARATION,
  StormData,
  StormError,
  estimateNextStart,
  fetchStorm,
  parseStatus,
  timelineWindowUsable
} from '../src/main/storm'
import { jsonResponse } from './helpers'

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0)
const NOW_DT = new Date(NOW)
const MIN = 60_000

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function regionPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    known: true,
    fresh: true,
    agent_online: true,
    game_connected: true,
    updated_at: NOW - 3_000,
    started_at: NOW - 5 * MIN,
    expected_end_at: NOW + 20 * MIN,
    phase: 'ACTIVE',
    last_started_at: NOW - 5 * MIN,
    last_ended_at: NOW - 2 * 60 * MIN,
    phase_changed_at: NOW - 5 * MIN,
    ...overrides
  }
}

describe('parseStatus', () => {
  it('parses the RU top-level fallback with live agent data', () => {
    const data = parseStatus(
      {
        server_time: NOW,
        regions: { RU: regionPayload() }
      },
      'ru',
      { monotonic: 7 }
    )
    expect(data.region).toBe('ru')
    expect(data.phase).toBe(PHASE_ACTIVE)
    expect(data.stormActive).toBe(true)
    expect(data.storming).toBe(true)
    expect(data.hasData).toBe(true)
    expect(data.agentLive).toBe(true)
    expect(data.fresh).toBe(true)
    expect(data.agentOnline).toBe(true)
    expect(data.gameConnected).toBe(true)
    expect(data.known).toBe(true)
    expect(data.waitingForUpdate).toBe(false)
    expect(data.startedAt?.getTime()).toBe(NOW - 5 * MIN)
    expect(data.expectedEndAt?.getTime()).toBe(NOW + 20 * MIN)
    expect(data.forecastAt).toBeNull()
    expect(data.probabilityPercent).toBeNull()
    expect(data.nextWindow).toBeNull()
    expect(data.lastStartedAt?.getTime()).toBe(NOW - 5 * MIN)
    expect(data.lastEndedAt?.getTime()).toBe(NOW - 2 * 60 * MIN)
    expect(data.updatedAt?.getTime()).toBe(NOW - 3_000)
    expect(data.phaseChangedAt?.getTime()).toBe(NOW - 5 * MIN)
    expect(data.reference.getTime()).toBe(NOW)
    expect(data.monotonic).toBe(7)
  })

  it('uses top-level fields when the regions map has no entry for RU', () => {
    const data = parseStatus({ ...regionPayload(), server_time: NOW }, 'ru')
    expect(data.phase).toBe(PHASE_ACTIVE)
    expect(data.hasData).toBe(true)
  })

  it('prefers a timeline and reads timeline fields when present', () => {
    const data = parseStatus(
      {
        server_time: NOW,
        regions: {
          EU: {
            known: true,
            fresh: false,
            agent_online: true,
            game_connected: true,
            updated_at: NOW - 30_000,
            phase: 'ACTIVE',
            timeline: {
              phase: 'preparation',
              forecast_at: NOW + 60_000,
              expected_end_at: NOW + 6 * MIN,
              probability_percent: 77.6,
              waiting_for_update: true
            }
          }
        }
      },
      'eu'
    )
    expect(data.region).toBe('eu')
    expect(data.phase).toBe(PHASE_PREPARATION)
    expect(data.agentLive).toBe(false)
    expect(data.hasData).toBe(true)
    expect(data.forecastAt?.getTime()).toBe(NOW + 60_000)
    expect(data.expectedEndAt?.getTime()).toBe(NOW + 6 * MIN)
    expect(data.probabilityPercent).toBe(78)
    expect(data.waitingForUpdate).toBe(true)
    expect(data.startedAt).toBeNull()
  })

  it('drops a cached timeline that no longer fits the clock', () => {
    const data = parseStatus(
      {
        server_time: NOW,
        regions: {
          RU: {
            known: true,
            fresh: false,
            agent_online: false,
            updated_at: NOW - 30 * MIN,
            last_started_at: NOW - 2 * 60 * MIN,
            last_ended_at: NOW - 60 * MIN,
            timeline: {
              phase: 'PREPARATION',
              forecast_at: NOW - 10 * MIN,
              expected_end_at: NOW - 9 * MIN,
              probability_percent: 90
            }
          }
        }
      },
      'ru'
    )
    expect(data.hasData).toBe(false)
    expect(data.phase).toBeNull()
    expect(data.forecastAt).toBeNull()
    expect(data.expectedEndAt).toBeNull()
    expect(data.probabilityPercent).toBeNull()
    expect(data.startedAt).toBeNull()
    expect(data.lastStartedAt?.getTime()).toBe(NOW - 2 * 60 * MIN)
    expect(data.lastEndedAt?.getTime()).toBe(NOW - 60 * MIN)
    expect(data.storming).toBe(false)
  })

  it('keeps a timeline when its phase is null but an expected end is still pending', () => {
    const data = parseStatus(
      {
        server_time: NOW,
        regions: {
          RU: {
            timeline: {
              phase: null,
              forecast_at: null,
              expected_end_at: NOW + 5 * MIN,
              probability_percent: 55
            }
          }
        }
      },
      'ru'
    )
    expect(data.hasData).toBe(true)
    expect(data.phase).toBeNull()
    expect(data.expectedEndAt?.getTime()).toBe(NOW + 5 * MIN)
    expect(data.probabilityPercent).toBe(55)
  })

  it('accepts a recent unconfirmed active phase without fresh/agent_live flags', () => {
    const data = parseStatus(
      {
        server_time: NOW,
        regions: {
          RU: regionPayload({
            fresh: false,
            updated_at: NOW - 5_000
          })
        }
      },
      'ru'
    )
    expect(data.agentLive).toBe(false)
    expect(data.hasData).toBe(true)
    expect(data.phase).toBe(PHASE_ACTIVE)
  })

  it('requires a fresh update for an unconfirmed active phase', () => {
    const data = parseStatus(
      {
        server_time: NOW,
        regions: {
          RU: regionPayload({
            fresh: false,
            updated_at: NOW - AGENT_LIVE_MS - 1_000
          })
        }
      },
      'ru'
    )
    expect(data.hasData).toBe(false)
    expect(data.phase).toBeNull()
    expect(data.expectedEndAt).toBeNull()
  })

  it('does not trust an unconfirmed phase when game_connected is false', () => {
    const data = parseStatus(
      {
        server_time: NOW,
        regions: {
          RU: regionPayload({ fresh: false, game_connected: false, updated_at: NOW - 2_000 })
        }
      },
      'ru'
    )
    expect(data.hasData).toBe(false)
    expect(data.phase).toBeNull()
  })

  it('uses forecast fields only for live agents without an active phase', () => {
    const data = parseStatus(
      {
        server_time: NOW,
        regions: {
          RU: regionPayload({
            phase: null,
            started_at: null,
            expected_end_at: NOW + 8 * MIN,
            forecast_at: NOW + 4 * MIN,
            probability_percent: 63.2,
            waiting_for_update: true,
            next_window: [NOW + 3 * MIN, NOW + 9 * MIN]
          })
        }
      },
      'ru'
    )
    expect(data.hasData).toBe(true)
    expect(data.phase).toBeNull()
    expect(data.forecastAt?.getTime()).toBe(NOW + 4 * MIN)
    expect(data.expectedEndAt?.getTime()).toBe(NOW + 8 * MIN)
    expect(data.probabilityPercent).toBe(63)
    expect(data.waitingForUpdate).toBe(true)
    expect(data.nextWindow?.map((d) => d.getTime())).toEqual([NOW + 3 * MIN, NOW + 9 * MIN])
    expect(data.startedAt).toBeNull()
  })

  it('ignores invalid fields instead of trusting them', () => {
    const data = parseStatus(
      {
        server_time: NOW,
        regions: {
          RU: regionPayload({
            phase: 'UNKNOWN',
            started_at: true,
            expected_end_at: 'soon',
            updated_at: 5,
            probability_percent: 150,
            next_window: [NOW, 'bad'],
            timeline: {
              phase: 'bogus',
              forecast_at: null,
              expected_end_at: null,
              probability_percent: -1
            }
          })
        }
      },
      'ru'
    )
    expect(data.phase).toBeNull()
    expect(data.hasData).toBe(false)
    expect(data.agentLive).toBe(false)
    expect(data.updatedAt).toBeNull()
    expect(data.probabilityPercent).toBeNull()
    expect(data.nextWindow).toBeNull()
  })

  it('falls back to the caller reference clock when server_time is absent', () => {
    const ref = new Date(NOW)
    const data = parseStatus({ regions: { RU: regionPayload() } }, 'ru', { reference: ref, monotonic: 1 })
    expect(data.reference).toBe(ref)
    expect(data.hasData).toBe(true)
  })

  it('rejects non-object payloads and payloads with no known top-level keys', () => {
    for (const bad of [null, 'x', 12, [], {}, { unrelated: true }]) {
      expect(() => parseStatus(bad)).toThrow(StormError)
    }
  })

  it('clamps StormData.now against the monotonic start', () => {
    const data = new StormData({ reference: NOW_DT, monotonic: 50 })
    expect(data.now(40).getTime()).toBe(NOW)
    expect(data.now(65).getTime()).toBe(NOW + 15_000)
    expect(data.stormActive).toBe(false)
    expect(data.storming).toBe(false)
  })
})

describe('timelineWindowUsable', () => {
  it('validates PREPARATION windows', () => {
    expect(timelineWindowUsable(PHASE_PREPARATION, NOW + 5_000, null, null, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_PREPARATION, NOW + 5_001, null, null, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_PREPARATION, NOW - 120_000, null, null, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_PREPARATION, NOW - 120_001, null, null, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_PREPARATION, null, NOW + 120_000, null, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_PREPARATION, null, NOW + 120_001, null, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_PREPARATION, null, NOW - 120_000, null, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_PREPARATION, null, NOW - 120_001, null, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_PREPARATION, null, null, null, NOW)).toBe(false)
  })

  it('validates ACTIVE windows', () => {
    const maxMs = (30 * 60 + 40 + 10 * 60) * 1000
    expect(timelineWindowUsable(PHASE_ACTIVE, NOW, null, null, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_ACTIVE, NOW - maxMs, null, null, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_ACTIVE, NOW - maxMs - 1, null, null, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_ACTIVE, NOW + 5_001, null, null, NOW)).toBe(false)
    // expected end already more than 2 minutes in the past
    expect(timelineWindowUsable(PHASE_ACTIVE, NOW, null, NOW - 120_001, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_ACTIVE, NOW, null, NOW - 120_000, NOW)).toBe(true)
    // no started_at: rely on expected end
    expect(timelineWindowUsable(PHASE_ACTIVE, null, null, NOW + 10 * MIN, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_ACTIVE, null, null, NOW + maxMs, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_ACTIVE, null, null, NOW + maxMs + 1, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_ACTIVE, null, null, NOW - 120_001, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_ACTIVE, null, null, null, NOW)).toBe(false)
  })

  it('validates ENDING windows', () => {
    expect(timelineWindowUsable(PHASE_ENDING, null, null, NOW + 120_000, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_ENDING, null, null, NOW - 120_000, NOW)).toBe(true)
    expect(timelineWindowUsable(PHASE_ENDING, null, null, NOW + 120_001, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_ENDING, null, null, NOW - 120_001, NOW)).toBe(false)
    expect(timelineWindowUsable(PHASE_ENDING, NOW, null, null, NOW)).toBe(false)
  })

  it('accepts future/just-missed markers when there is no phase', () => {
    expect(timelineWindowUsable(null, null, NOW + 10 * 60_000, null, NOW)).toBe(true)
    expect(timelineWindowUsable(null, null, NOW - 119_999, null, NOW)).toBe(true)
    expect(timelineWindowUsable(null, null, NOW - 120_000, null, NOW)).toBe(false)
    expect(timelineWindowUsable(null, null, null, NOW + 1000, NOW)).toBe(true)
    expect(timelineWindowUsable(null, null, null, NOW - 120_001, NOW)).toBe(false)
    expect(timelineWindowUsable(null, null, null, null, NOW)).toBe(false)
  })
})

describe('estimateNextStart', () => {
  it('adds the 70.5 minute gap to the last storm end', () => {
    const lastEnd = new Date(NOW)
    expect(estimateNextStart(lastEnd)?.getTime()).toBe(NOW + 70.5 * 60_000)
    expect(estimateNextStart(null)).toBeNull()
  })

  it('resets the schedule from a newer emission', () => {
    const lastEnd = new Date(NOW)
    const emission = new Date(NOW + 10 * MIN)
    expect(estimateNextStart(lastEnd, emission)?.getTime()).toBe(
      NOW + 10 * MIN + (EMISSION_DURATION_SECONDS + EMISSION_TO_STORM_SECONDS) * 1000
    )
    expect(estimateNextStart(null, emission)?.getTime()).toBe(
      NOW + 10 * MIN + (EMISSION_DURATION_SECONDS + EMISSION_TO_STORM_SECONDS) * 1000
    )
  })

  it('ignores an emission older than or equal to the last storm end', () => {
    const lastEnd = new Date(NOW)
    const older = new Date(NOW - 60_000)
    const equal = new Date(NOW)
    expect(estimateNextStart(lastEnd, older)?.getTime()).toBe(NOW + 70.5 * 60_000)
    expect(estimateNextStart(lastEnd, equal)?.getTime()).toBe(NOW + 70.5 * 60_000)
  })
})

describe('fetchStorm', () => {
  it('requests the tracker status endpoint with browser-like headers', async () => {
    const payload = {
      server_time: NOW,
      regions: { RU: regionPayload() }
    }
    const fetchMock = vi.fn(async () =>
      jsonResponse(payload, { headers: { Date: 'Sat, 26 Dec 2026 12:00:00 GMT' } })
    )
    vi.stubGlobal('fetch', fetchMock)

    const data = await fetchStorm('RU', 'https://tracker.test///', 5)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://tracker.test/web-api/snowstorm/status')
    expect(init.headers).toMatchObject({
      Referer: 'https://lunar-zone.ru/snowstorm/tracking',
      Origin: 'https://lunar-zone.ru',
      'Cache-Control': 'no-cache'
    })
    expect(data.reference.toISOString()).toBe('2026-12-26T12:00:00.000Z')
    expect(data.phase).toBe(PHASE_ACTIVE)
  })

  it('uses the default tracker base and region when omitted', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ server_time: NOW, regions: {} }))
    vi.stubGlobal('fetch', fetchMock)
    await fetchStorm()
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe(
      `${DEFAULT_BASE}/web-api/snowstorm/status`
    )
  })

  it('rejects unsupported regions before making a request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchStorm('us')).rejects.toThrow(/Регион US не поддерживается/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [429, /Слишком много запросов к трекеру.*HTTP 429/],
    [503, /Трекер снежной бури вернул HTTP 503/]
  ])('maps HTTP %i to a readable StormError', async (status, message) => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse('error', { status })))
    await expect(fetchStorm('ru')).rejects.toThrow(message)
  })

  it('maps invalid JSON and transport errors to StormError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse('<html>oops</html>')))
    await expect(fetchStorm('ru')).rejects.toThrow('Трекер снежной бури вернул не JSON')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline')
      })
    )
    const error = await fetchStorm('ru').catch((exc: unknown) => exc)
    expect(error).toBeInstanceOf(StormError)
    expect((error as Error).message).toBe('Нет связи с трекером снежной бури (TypeError)')
  })
})
