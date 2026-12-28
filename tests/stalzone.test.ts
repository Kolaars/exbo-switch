import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  STALZONE_BASE,
  StalzoneError,
  fetchCharacterProfile,
  fetchCharacters,
  fetchClanInfo,
  fetchClanMembers,
  normalizeRegion,
  parseCharacterProfile,
  parseCharacterSummaries,
  parseClanInfoPayload,
  parseClanMembersPayload
} from '../src/main/stalzone'
import { jsonResponse } from './helpers'

const TOKEN = 'tok-secret-1234567890'
const UUID = '11111111-2222-4333-8444-555555555555'
const UUID_2 = '22222222-3333-4444-8555-666666666666'

function mockFetch(body: unknown, init: { status?: number } = {}): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async () => jsonResponse(body, init))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function fullProfile(): Record<string, unknown> {
  return {
    username: 'TestCharacter',
    uuid: UUID,
    status: 'online',
    alliance: 'stalkers',
    lastLogin: '2026-12-26T10:15:30Z',
    displayedAchievements: ['ach-1', { id: 'ach-2' }, '', 42],
    clan: {
      info: {
        id: 'clan-1',
        name: 'Test Clan',
        tag: 'TST',
        level: '4',
        levelPoints: '12345',
        registrationTime: '2024-05-01T12:00:00Z',
        alliance: { id: 'bandit', name: 'Bandits' },
        description: 'Clan description',
        leader: { name: 'LeaderName' },
        memberCount: '7'
      },
      member: {
        rank: 'OFFICER',
        joinedAt: '2025-01-02T00:00:00Z'
      }
    },
    stats: [
      { id: 'pla-tim', type: 'DURATION', value: 90000 },
      { id: 'dun-pas', type: 'INTEGER', value: '1234' },
      { id: 'dam-dea-all', type: 'DECIMAL', value: 12345.67 },
      { id: 'reg-tim', type: 'DATE', value: '2024-01-02T00:00:00Z' },
      { id: 'arcade-match-hist', type: 'SLIDING_MATCH_HISTORY', value: { matches: [] } },
      { id: 'unknown-stat', type: 'INTEGER', value: 5 }
    ]
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('normalizeRegion', () => {
  it('defaults to ru and lowercases valid input', () => {
    expect(normalizeRegion(undefined)).toBe('ru')
    expect(normalizeRegion('')).toBe('ru')
    expect(normalizeRegion(' EU ')).toBe('eu')
    expect(normalizeRegion(null)).toBe('ru')
  })
})

describe('STALZONE transport', () => {
  it('sends a Bearer token with JSON headers and a timeout signal', async () => {
    const fetchMock = mockFetch(fullProfile())
    await fetchCharacterProfile(TOKEN, 'EU', { uuid: UUID })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${STALZONE_BASE}/eu/character/by-uuid/${UUID}/profile`)
    expect(init.method).toBe('GET')
    expect(init.headers).toEqual({
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/json',
      'User-Agent': 'ExboSwitch/1.0'
    })
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('URL-encodes character names and clan ids', async () => {
    const fetchMock = mockFetch(fullProfile())
    await fetchCharacterProfile(TOKEN, 'ru', { name: 'Имя персонажа' })
    const [profileUrl] = fetchMock.mock.calls[0] as [string]
    expect(profileUrl).toBe(
      `${STALZONE_BASE}/ru/character/by-name/${encodeURIComponent('Имя персонажа')}/profile`
    )

    const clanFetch = mockFetch({ id: 'clan/1', name: 'Clan' })
    await fetchClanInfo(TOKEN, 'ru', 'clan/1')
    const [infoUrl] = clanFetch.mock.calls[0] as [string]
    expect(infoUrl).toBe(`${STALZONE_BASE}/ru/clan/${encodeURIComponent('clan/1')}/info`)
  })

  it('rejects empty tokens before calling fetch', async () => {
    const fetchMock = mockFetch(fullProfile())
    await expect(fetchCharacterProfile('  ', 'ru', { uuid: UUID })).rejects.toMatchObject({
      name: 'StalzoneError',
      code: 'token'
    })
    await expect(fetchCharacters('', 'ru')).rejects.toMatchObject({ code: 'token' })
    await expect(fetchClanInfo('', 'ru', 'clan-1')).rejects.toMatchObject({ code: 'token' })
    await expect(fetchClanMembers('', 'ru', 'clan-1')).rejects.toMatchObject({ code: 'token' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('validates lookup input before calling fetch', async () => {
    const fetchMock = mockFetch(fullProfile())
    await expect(fetchCharacterProfile(TOKEN, 'ru', { name: '  ' })).rejects.toMatchObject({
      code: 'bad-request'
    })
    await expect(fetchCharacterProfile(TOKEN, 'ru', { uuid: 'not-a-uuid' })).rejects.toMatchObject({
      code: 'bad-request'
    })
    await expect(fetchClanInfo(TOKEN, 'ru', ' ')).rejects.toMatchObject({ code: 'bad-request' })
    await expect(fetchClanMembers(TOKEN, 'ru', '')).rejects.toMatchObject({ code: 'bad-request' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps 401 and 403 to auth/forbidden with auth requirements', async () => {
    mockFetch({ message: 'no' }, { status: 401 })
    await expect(fetchCharacterProfile(TOKEN, 'ru', { uuid: UUID })).rejects.toMatchObject({
      code: 'auth',
      status: 401
    })
    const authError = await fetchCharacters(TOKEN, 'ru').catch((exc: unknown) => exc)
    expect(authError).toBeInstanceOf(StalzoneError)
    expect((authError as StalzoneError).message).toContain('пользовательский токен')

    mockFetch({ message: 'no' }, { status: 403 })
    const forbidden = await fetchCharacterProfile(TOKEN, 'ru', { uuid: UUID }).catch(
      (exc: unknown) => exc
    )
    expect(forbidden).toMatchObject({ code: 'forbidden', status: 403 })
    expect((forbidden as Error).message).toContain('AppAuth')
    expect((forbidden as Error).message).not.toContain(TOKEN)

    mockFetch({ message: 'no' }, { status: 403 })
    const members = await fetchClanMembers(TOKEN, 'ru', 'clan-1').catch((exc: unknown) => exc)
    expect(members).toMatchObject({ code: 'forbidden', status: 403 })
    expect((members as Error).message).toContain('владельцу токена')
  })

  it('maps 404 to a descriptive not-found error', async () => {
    mockFetch({ error: 'missing' }, { status: 404 })
    await expect(fetchCharacterProfile(TOKEN, 'eu', { name: 'Ghost' })).rejects.toMatchObject({
      code: 'not-found',
      status: 404,
      message: 'Персонаж «Ghost» не найден в регионе EU (HTTP 404).'
    })
    mockFetch({ error: 'missing' }, { status: 404 })
    await expect(fetchClanInfo(TOKEN, 'ru', 'clan-9')).rejects.toMatchObject({
      code: 'not-found',
      message: 'Клан clan-9 не найден в регионе RU (HTTP 404).'
    })
  })

  it('maps 400, 422, 429, 5xx and network failures', async () => {
    mockFetch({ message: 'bad input' }, { status: 400 })
    await expect(fetchCharacters(TOKEN, 'ru')).rejects.toMatchObject({
      code: 'bad-request',
      status: 400,
      message: 'API STALZONE отклонил запрос (HTTP 400): bad input'
    })

    mockFetch({ errors: [{ message: 'invalid region' }] }, { status: 422 })
    await expect(fetchCharacters(TOKEN, 'ru')).rejects.toMatchObject({
      code: 'unprocessable',
      status: 422,
      message: 'API STALZONE отклонил параметры запроса (HTTP 422): invalid region'
    })

    mockFetch('Too Many Requests', { status: 429 })
    await expect(fetchCharacters(TOKEN, 'ru')).rejects.toMatchObject({
      code: 'rate-limit',
      status: 429
    })

    mockFetch({ message: 'oops' }, { status: 503 })
    await expect(fetchCharacters(TOKEN, 'ru')).rejects.toMatchObject({
      code: 'http',
      status: 503
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('socket hang up')
      })
    )
    await expect(fetchCharacters(TOKEN, 'ru')).rejects.toMatchObject({
      code: 'network',
      message: 'Нет связи с API STALZONE (Error)'
    })
  })

  it('never leaks the token through API error details', async () => {
    mockFetch(
      { message: `invalid token ${TOKEN} and aaaaaaaaaaaaaaaa.bcdefghijklmnop.qrstuvwxyz12345` },
      { status: 400 }
    )
    const error = await fetchCharacters(TOKEN, 'ru').catch((exc: unknown) => exc)
    expect(error).toBeInstanceOf(StalzoneError)
    expect((error as Error).message).not.toContain(TOKEN)
    expect((error as Error).message).toContain('***')
    expect((error as Error).message).not.toContain('qrstuvwxyz12345')
  })

  it('treats an empty HTTP 200 body as the known empty-profile case', async () => {
    mockFetch('', { status: 200 })
    const error = await fetchCharacterProfile(TOKEN, 'ru', { name: 'TestCharacter' }).catch(
      (exc: unknown) => exc
    )
    expect(error).toMatchObject({ code: 'empty', status: 200 })
    expect((error as Error).message).toContain('пустой ответ профиля')
  })

  it('rejects invalid JSON bodies', async () => {
    mockFetch('<html>not json</html>', { status: 200 })
    await expect(fetchCharacters(TOKEN, 'ru')).rejects.toMatchObject({ code: 'parse' })
  })

  it('rejects unexpected JSON shapes', async () => {
    mockFetch({ foo: 'bar' }, { status: 200 })
    await expect(fetchCharacterProfile(TOKEN, 'ru', { uuid: UUID })).rejects.toMatchObject({
      code: 'parse'
    })
    mockFetch({ foo: 'bar' }, { status: 200 })
    await expect(fetchCharacters(TOKEN, 'ru')).rejects.toMatchObject({ code: 'parse' })
    mockFetch({ foo: 'bar' }, { status: 200 })
    await expect(fetchClanInfo(TOKEN, 'ru', 'clan-1')).rejects.toMatchObject({ code: 'parse' })
    mockFetch({ foo: 'bar' }, { status: 200 })
    await expect(fetchClanMembers(TOKEN, 'ru', 'clan-1')).rejects.toMatchObject({ code: 'parse' })
  })

  it('uses a custom base URL and region defaults', async () => {
    const fetchMock = mockFetch(fullProfile())
    await fetchCharacterProfile(TOKEN, undefined, { uuid: UUID }, { base: 'https://demo.test/' })
    const [url] = fetchMock.mock.calls[0] as [string]
    expect(url).toBe(`https://demo.test/ru/character/by-uuid/${UUID}/profile`)
  })
})

describe('parseCharacterProfile', () => {
  it('parses the full profile with stats, clan and member data', () => {
    const profile = parseCharacterProfile(fullProfile(), 'EU')
    expect(profile).toMatchObject({
      region: 'eu',
      username: 'TestCharacter',
      uuid: UUID,
      status: 'online',
      alliance: 'stalkers',
      lastLogin: '2026-12-26T10:15:30Z',
      displayedAchievements: ['ach-1', 'ach-2'],
      warnings: []
    })
    expect(profile.clan).toMatchObject({
      id: 'clan-1',
      name: 'Test Clan',
      tag: 'TST',
      level: 4,
      levelPoints: 12345,
      registrationTime: '2024-05-01T12:00:00Z',
      alliance: 'bandit',
      description: 'Clan description',
      leader: 'LeaderName',
      memberCount: 7,
      memberRank: 'OFFICER',
      memberJoinTime: '2025-01-02T00:00:00Z',
      members: [],
      membersLoaded: false,
      membersError: ''
    })
    expect(profile.stats.map((stat) => [stat.id, stat.name, stat.category, stat.value])).toEqual([
      ['pla-tim', 'Времени в игре', 'EXPLORATION', '1 мин 30 сек'],
      ['dun-pas', 'Данжей пройдено', 'EXPLORATION', '1 234'],
      ['reg-tim', 'Пришел в Зону', 'EXPLORATION', expect.stringMatching(/^\d{2}\.\d{2}\.\d{4}$/)],
      ['dam-dea-all', 'Нанесено урона всего', 'COMBAT', '12 346'],
      ['unknown-stat', 'unknown-stat', 'NONE', '5']
    ])
  })

  it('accepts alternate field names and nested envelopes', () => {
    const profile = parseCharacterProfile(
      {
        data: {
          profile: {
            name: 'AltName',
            id: UUID,
            state: true,
            alliance: { name: 'duty' },
            last_login: 1766744130,
            displayed_achievements: 'not-a-list',
            clan: 'clan-id',
            statistics: {
              items: [
                { statId: 'ach-points', value: '1000' },
                { statId: 'bas-cap-tim', value: 90000 },
                { statId: 'pres-match-hist', value: [{ win: true }, { win: false }] }
              ]
            }
          }
        }
      },
      'na'
    )
    expect(profile).toMatchObject({
      region: 'na',
      username: 'AltName',
      uuid: UUID,
      status: 'online',
      alliance: 'duty',
      lastLogin: '2025-12-26T10:15:30.000Z',
      displayedAchievements: []
    })
    expect(profile.clan).toMatchObject({
      id: 'clan-id',
      name: '',
      tag: '',
      members: [],
      membersLoaded: false
    })
    expect(profile.stats.find((stat) => stat.id === 'ach-points')?.value).toBe('1 000')
    expect(profile.stats.find((stat) => stat.id === 'bas-cap-tim')?.value).toBe('1 мин 30 сек')
    expect(profile.stats.find((stat) => stat.id === 'pres-match-hist')?.value).toBe(
      '2 матча (побед: 1, 50%)'
    )
  })

  it('handles minimal profiles and rejects non-profile payloads', () => {
    const minimal = parseCharacterProfile({ username: 'Solo' })
    expect(minimal).toMatchObject({
      region: 'ru',
      username: 'Solo',
      uuid: '',
      status: '',
      alliance: '',
      lastLogin: '',
      clan: null,
      stats: []
    })
    for (const bad of [null, 'text', 42, [], { foo: 'bar' }]) {
      expect(() => parseCharacterProfile(bad)).toThrow(StalzoneError)
    }
  })

  it('parses a flat clan object and a clan without identity is ignored', () => {
    const profile = parseCharacterProfile({
      username: 'Flat',
      clan: {
        id: 'c1',
        name: 'Flat Clan',
        tag: 'FLT',
        role: 'LEADER',
        join_time: '2025-03-03T00:00:00Z'
      }
    })
    expect(profile.clan).toMatchObject({
      id: 'c1',
      name: 'Flat Clan',
      tag: 'FLT',
      memberRank: 'LEADER',
      memberJoinTime: '2025-03-03T00:00:00Z'
    })
    const noClan = parseCharacterProfile({ username: 'NoClan', clan: { rank: 'LEADER' } })
    expect(noClan.clan).toBeNull()
    const unknownClan = parseCharacterProfile({ username: 'NoClan', clan: { alliance: 'duty' } })
    expect(unknownClan.clan).toBeNull()

    const nested = parseCharacterProfile({
      username: 'Nested',
      clan: {
        id: 'c9',
        name: 'Outer Clan',
        info: { tag: 'NST', level: 4 },
        member: { rank: 'COLONEL', joinTime: '2025-04-04T00:00:00Z' }
      }
    })
    expect(nested.clan).toMatchObject({
      id: 'c9',
      name: 'Outer Clan',
      tag: 'NST',
      level: 4,
      memberRank: 'COLONEL',
      memberJoinTime: '2025-04-04T00:00:00Z'
    })
  })
})

describe('character list and clan parsers', () => {
  it('parses arrays with information/info/character wrappers', () => {
    const list = parseCharacterSummaries([
      {
        information: {
          id: 'id-1',
          uuid: UUID,
          name: 'Alpha',
          creationTime: '2025-01-01T00:00:00Z'
        },
        clan: { info: { name: 'Clan A', tag: 'CLA' } }
      },
      {
        info: { uuid: 'not-a-uuid', name: 'Beta', creationTime: 1766744130 },
        clan: { name: 'Clan B', tag: 'CLB' }
      },
      { character: { character_id: UUID_2, name: 'Gamma' } },
      { name: 'Alpha', uuid: UUID },
      { nothing: true },
      'junk'
    ])
    expect(list).toEqual([
      {
        id: 'id-1',
        uuid: UUID,
        name: 'Alpha',
        clanName: 'Clan A',
        clanTag: 'CLA',
        createdTime: '2025-01-01T00:00:00Z'
      },
      {
        id: 'not-a-uuid',
        uuid: '',
        name: 'Beta',
        clanName: 'Clan B',
        clanTag: 'CLB',
        createdTime: '2025-12-26T10:15:30.000Z'
      },
      {
        id: UUID_2,
        uuid: UUID_2,
        name: 'Gamma',
        clanName: '',
        clanTag: '',
        createdTime: ''
      }
    ])
  })

  it('parses list envelopes and id-keyed maps', () => {
    expect(parseCharacterSummaries({ characters: [] })).toEqual([])
    expect(parseCharacterSummaries({ data: { items: [{ name: 'One', uuid: UUID }] } })).toEqual([
      { id: UUID, uuid: UUID, name: 'One', clanName: '', clanTag: '', createdTime: '' }
    ])
    expect(
      parseCharacterSummaries({
        [UUID]: { name: 'Keyed', creationTime: '2025-01-01T00:00:00Z' },
        other: { name: 'Second' }
      })
    ).toEqual([
      {
        id: UUID,
        uuid: UUID,
        name: 'Keyed',
        clanName: '',
        clanTag: '',
        createdTime: '2025-01-01T00:00:00Z'
      },
      { id: 'other', uuid: '', name: 'Second', clanName: '', clanTag: '', createdTime: '' }
    ])
  })

  it('rejects invalid character lists', () => {
    for (const bad of [null, 'text', 42, { foo: 'bar' }, {}]) {
      expect(() => parseCharacterSummaries(bad)).toThrow(StalzoneError)
    }
  })

  it('parses clan info from direct and wrapped payloads', () => {
    expect(
      parseClanInfoPayload({
        id: 'c1',
        title: 'Clan',
        shortName: 'CL',
        level: '2',
        level_points: '500',
        registration_time: '2024-01-01T00:00:00Z',
        alliance: { code: 'freedom' },
        desc: 'Text',
        leader: 'Boss',
        member_count: 10
      })
    ).toEqual({
      id: 'c1',
      name: 'Clan',
      tag: 'CL',
      level: 2,
      levelPoints: 500,
      registrationTime: '2024-01-01T00:00:00Z',
      alliance: 'freedom',
      description: 'Text',
      leader: 'Boss',
      memberCount: 10
    })

    expect(
      parseClanInfoPayload({ data: { clan: { name: 'Wrapped', leader: { username: 'Lead' } } } }, 'c2')
    ).toMatchObject({ id: 'c2', name: 'Wrapped', leader: 'Lead', level: null, memberCount: null })

    expect(() => parseClanInfoPayload({ foo: 'bar' })).toThrow(StalzoneError)
  })

  it('parses clan members from arrays and envelopes', () => {
    const members = parseClanMembersPayload({
      result: {
        members: [
          { username: 'Alpha', memberRole: 'LEADER', joinedAt: '2024-01-01T00:00:00Z' },
          { character: 'Beta', clanRank: 'RECRUIT', joined_time: 1766744130 },
          { nickname: 'Gamma', role: 'OFFICER' },
          { rank: 'LEADER' },
          null
        ]
      }
    })
    expect(members).toEqual([
      { name: 'Alpha', rank: 'LEADER', joinTime: '2024-01-01T00:00:00Z' },
      { name: 'Beta', rank: 'RECRUIT', joinTime: '2025-12-26T10:15:30.000Z' },
      { name: 'Gamma', rank: 'OFFICER', joinTime: '' }
    ])
    expect(parseClanMembersPayload([])).toEqual([])
    expect(parseClanMembersPayload({ data: [] })).toEqual([])
    for (const bad of [null, 'text', { foo: 'bar' }]) {
      expect(() => parseClanMembersPayload(bad)).toThrow(StalzoneError)
    }
  })
})

describe('STALZONE fetch wrappers', () => {
  it('calls the characters, clan info and clan members endpoints', async () => {
    const fetchMock = mockFetch([{ name: 'Alpha', uuid: UUID }])
    await expect(fetchCharacters(TOKEN, 'SEA')).resolves.toEqual([
      { id: UUID, uuid: UUID, name: 'Alpha', clanName: '', clanTag: '', createdTime: '' }
    ])
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe(`${STALZONE_BASE}/sea/characters`)

    const clanInfoFetch = mockFetch({ data: { id: 'c1', name: 'Clan', tag: 'CL' } })
    await expect(fetchClanInfo(TOKEN, 'ru', 'c1')).resolves.toMatchObject({
      id: 'c1',
      name: 'Clan',
      tag: 'CL'
    })
    expect((clanInfoFetch.mock.calls[0] as [string])[0]).toBe(
      `${STALZONE_BASE}/ru/clan/c1/info`
    )

    const membersFetch = mockFetch({ members: [{ name: 'Alpha', rank: 'LEADER' }] })
    await expect(fetchClanMembers(TOKEN, 'ru', 'c1')).resolves.toEqual([
      { name: 'Alpha', rank: 'LEADER', joinTime: '' }
    ])
    expect((membersFetch.mock.calls[0] as [string])[0]).toBe(
      `${STALZONE_BASE}/ru/clan/c1/members`
    )
  })
})
