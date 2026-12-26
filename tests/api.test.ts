import { afterEach, describe, expect, it, vi } from 'vitest'
import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import {
  BCRYPT_ALPHABET,
  DEFAULT_ENDPOINTS,
  ExboApi,
  PROTOCOL_VERSION,
  bcryptHashPassword,
  decodeBcryptSalt,
  encodeBcryptSalt,
  errorName,
  redact
} from '../src/main/api'
import { ApiError, AuthError, NetworkError, formatRetryAfter } from '../src/main/errors'
import { jsonResponse } from './helpers'

const CANONICAL_SALT = 'bIXyKV.SCqKKCIBG2rxLwO'
const CANONICAL_HASH =
  '$2y$10$bIXyKV.SCqKKCIBG2rxLwOsVjjlpnM2Sr/DyNtp3mc.gb7N/rql1G'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('bcrypt protocol helpers', () => {
  it('round-trips 16 random bytes through the bcrypt base64 alphabet', () => {
    for (let i = 0; i < 20; i++) {
      const raw = crypto.randomBytes(16)
      const encoded = encodeBcryptSalt(raw)
      expect(encoded).toHaveLength(22)
      for (const ch of encoded) expect(BCRYPT_ALPHABET).toContain(ch)
      expect(decodeBcryptSalt(encoded).equals(raw)).toBe(true)
    }
  })

  it('rejects salts with a wrong length or invalid characters', () => {
    expect(() => decodeBcryptSalt('short')).toThrow(/Unexpected bcrypt salt length/)
    expect(() => decodeBcryptSalt('a'.repeat(21) + '!')).toThrow(/Invalid bcrypt salt character/)
  })

  it('re-canonicalizes a salt whose trailing bits are non-zero', () => {
    const nonCanonical = 'abcdefghijklmnopqrstuv'
    const canonical = encodeBcryptSalt(decodeBcryptSalt(nonCanonical))
    expect(canonical).toHaveLength(22)
    expect(canonical).not.toBe(nonCanonical)
    expect(decodeBcryptSalt(canonical).equals(decodeBcryptSalt(nonCanonical))).toBe(true)
  })

  it('reproduces the official launcher $2y$ bcrypt passhash (cross-checked with Python bcrypt)', () => {
    const expected = CANONICAL_HASH
    expect(bcryptHashPassword('secret123', CANONICAL_SALT)).toBe(expected)

    const md5Once = crypto.createHash('md5').update('secret123').digest('hex')
    const md5Twice = crypto.createHash('md5').update(md5Once).digest('hex')
    const reference = bcrypt.hashSync(md5Twice, `$2b$10$${CANONICAL_SALT}`)
    expect(bcryptHashPassword('secret123', CANONICAL_SALT).slice(-31)).toBe(reference.slice(-31))
  })

  it('keeps the original salt text in the $2y$ prefix but hashes with the canonical salt', () => {
    const nonCanonical = 'abcdefghijklmnopqrstuv'
    const canonical = encodeBcryptSalt(decodeBcryptSalt(nonCanonical))
    const actual = bcryptHashPassword('secret123', nonCanonical)
    const expectedCanonical = bcryptHashPassword('secret123', canonical)
    expect(actual.startsWith(`$2y$10$${nonCanonical}`)).toBe(true)
    expect(actual).toHaveLength(60)
    expect(actual.slice(-31)).toBe(expectedCanonical.slice(-31))
  })

  it('wraps invalid salts into ApiError', () => {
    expect(() => bcryptHashPassword('x', 'bad')).toThrow(ApiError)
  })
})

describe('redact and error helpers', () => {
  it('removes URL query strings from text', () => {
    const text = 'GET https://example.test/auth?login=bob&session=SECRET failed; "other"'
    expect(redact(text)).toBe('GET https://example.test/auth?<redacted> failed; "other"')
  })

  it('formats retry-after counts', () => {
    expect(formatRetryAfter(0)).toBe('0:00')
    expect(formatRetryAfter(9)).toBe('0:09')
    expect(formatRetryAfter(65)).toBe('1:05')
    expect(formatRetryAfter(3600 + 2 * 60 + 5)).toBe('1:02:05')
  })

  it('names error classes', () => {
    expect(errorName(new AuthError('BANNED'))).toBe('AuthError')
    expect(errorName('nope')).toBe('Error')
  })
})

describe('ExboApi requests', () => {
  const api = (): ExboApi =>
    new ExboApi('BOOTSTRAP_SHA1', 'h'.repeat(80), 'install-id', 'https://exbo.test')

  it('sends the expected silent-auth parameters', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ type: 'OK', token: 't', session: 's' }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await api().silentAuth('testuser', 'session-value')
    expect(result.type).toBe('OK')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit]
    expect(url.origin + url.pathname).toBe('https://exbo.test/auth')
    expect(url.searchParams.get('state')).toBe('false')
    expect(url.searchParams.get('login')).toBe('testuser')
    expect(url.searchParams.get('session')).toBe('session-value')
    expect(url.searchParams.get('start')).toBe('true')
    expect(url.searchParams.get('bootstrap')).toBe('BOOTSTRAP_SHA1')
    expect(url.searchParams.get('hwid')).toBe('h'.repeat(80))
    expect(url.searchParams.get('protocol_version')).toBe(PROTOCOL_VERSION)
    expect(url.searchParams.get('id')).toBe('install-id')
    expect(init.method).toBe('GET')
  })

  it('runs the POW_BCRYPT password challenge', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ type: 'POW_BCRYPT', secretHash: CANONICAL_SALT }))
      .mockResolvedValueOnce(jsonResponse({ type: 'OK', token: 'tok', session: 'sess' }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await api().passwordLogin('testuser', 'secret123')
    expect(ExboApi.isOk(result)).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const [challengeUrl] = fetchMock.mock.calls[0] as unknown as [URL]
    expect(challengeUrl.searchParams.get('state')).toBe('true')
    expect(challengeUrl.searchParams.get('new_protocol')).toBe('true')
    expect(challengeUrl.searchParams.get('protocol_version')).toBe('3')

    const [answerUrl] = fetchMock.mock.calls[1] as unknown as [URL]
    expect(answerUrl.searchParams.get('state')).toBe('true')
    expect(answerUrl.searchParams.get('login')).toBe('testuser')
    expect(answerUrl.searchParams.get('pass')).toBe('secret123')
    expect(answerUrl.searchParams.get('passhash')).toBe(CANONICAL_HASH)
    expect(answerUrl.searchParams.get('id')).toBe('install-id')
    expect(answerUrl.searchParams.get('protocol_version')).toBe('3')
  })

  it('returns non-POW challenge responses unchanged', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ type: 'WRONG_CREDENTIALS' }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await api().passwordLogin('bob', 'wrong')
    expect(result.type).toBe('WRONG_CREDENTIALS')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('throws when the challenge has no salt', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ type: 'POW_BCRYPT' })))
    await expect(api().passwordLogin('bob', 'x')).rejects.toThrow(/bcrypt-соль/)
  })

  it('rejects malformed JSON and non-object payloads', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse('not-json')))
    await expect(api().silentAuth('a', 'b')).rejects.toThrow(/некорректный JSON/)

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([1, 2, 3])))
    await expect(api().silentAuth('a', 'b')).rejects.toThrow(/неожиданный ответ/)
  })

  it('rotates to the next API base after HTTP 500', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse('oops', { status: 500 }))
      .mockResolvedValueOnce(jsonResponse({ type: 'OK', token: 't', session: 's' }))
    vi.stubGlobal('fetch', fetchMock)
    const logs: string[] = []
    const client = new ExboApi('b', 'h', 'i', 'https://primary.test', (m) => logs.push(m))
    const result = await client.silentAuth('a', 's')
    expect(result.type).toBe('OK')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('https://primary.test/auth')
    expect(String((fetchMock.mock.calls[1] as unknown[])[0])).toContain(
      `${DEFAULT_ENDPOINTS[0]}/auth`
    )
    expect(logs.some((line) => line.includes('-> 500'))).toBe(true)
  })

  it('does not retry HTTP 4xx responses', async () => {
    const fetchMock = vi.fn(async () => jsonResponse('denied', { status: 403 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(api().silentAuth('a', 'b')).rejects.toThrow(/HTTP 403: denied/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to other API bases on network errors', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(jsonResponse({ type: 'OK', token: 't', session: 's' }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await api().silentAuth('a', 'b')
    expect(result.type).toBe('OK')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('ExboApi.authenticate', () => {
  const client = (): ExboApi =>
    new ExboApi('BOOT', 'h'.repeat(80), 'id', 'https://exbo.test')

  it('returns a valid stored session without trying the password', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ type: 'OK', token: 't', session: 'new' }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await client().authenticate('bob', 'old-session', 'pw')
    expect(ExboApi.isOk(result)).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to password login when the stored session is rejected', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ type: 'WRONG_CREDENTIALS' }))
      .mockResolvedValueOnce(jsonResponse({ type: 'POW_BCRYPT', secretHash: CANONICAL_SALT }))
      .mockResolvedValueOnce(jsonResponse({ type: 'OK', token: 't', session: 'fresh' }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await client().authenticate('bob', 'old-session', 'secret123')
    expect(result.session).toBe('fresh')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('explains an expired session when no password is saved', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ type: 'NEW_PLACE' })))
    await expect(client().authenticate('bob', 'old-session')).rejects.toThrow(
      /Сохранённая сессия для bob больше не действует/
    )
  })

  it('throws WRONG_CREDENTIALS when there is neither session nor password', async () => {
    await expect(client().authenticate('bob', '')).rejects.toMatchObject({
      name: 'AuthError',
      resultType: 'WRONG_CREDENTIALS'
    })
  })

  it('surfaces a temporary BANNED without burning a password attempt', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ type: 'BANNED', timeLeft: 125 })
    )
    vi.stubGlobal('fetch', fetchMock)
    const error = await client()
      .authenticate('bob', 'session', 'password')
      .catch((exc: unknown) => exc)
    expect(error).toBeInstanceOf(AuthError)
    expect((error as AuthError).retryAfter).toBe(125)
    expect((error as AuthError).message).toContain('2:05')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('wraps a failed password login in AuthError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ type: 'WRONG_CREDENTIALS', genericError: 'bad pass' }))
    )
    const error = await client()
      .authenticate('bob', '', 'wrong')
      .catch((exc: unknown) => exc)
    expect(error).toBeInstanceOf(AuthError)
    expect((error as AuthError).message).toBe('Неверный логин или пароль. (bad pass)')
  })
})

describe('ExboApi game session and servers', () => {
  const client = (): ExboApi =>
    new ExboApi('BOOT', 'h'.repeat(80), 'id', 'https://exbo.test')

  it('returns a trimmed hex game session', async () => {
    const fetchMock = vi.fn(async () => jsonResponse('  deadBEEF0123 \n'))
    vi.stubGlobal('fetch', fetchMock)
    expect(await client().joinGame('token-1', 'bob')).toBe('deadBEEF0123')
    const [url] = fetchMock.mock.calls[0] as unknown as [URL]
    expect(url.pathname).toBe('/joinGame')
    expect(url.searchParams.get('token')).toBe('token-1')
    expect(url.searchParams.get('login')).toBe('bob')
    expect(url.searchParams.get('protocol_version')).toBe('3')
  })

  it('rejects empty or malformed game sessions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse('   ')))
    await expect(client().joinGame('t', 'b')).rejects.toThrow(/пустую игровую сессию/)

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse('<html>oops</html>')))
    await expect(client().joinGame('t', 'b')).rejects.toThrow(/Неожиданная игровая сессия/)

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse('a'.repeat(201))))
    await expect(client().joinGame('t', 'b')).rejects.toThrow(/Неожиданная игровая сессия/)
  })

  it('parses listServers payloads that arrive as JSON strings or arrays', async () => {
    const servers = [
      { id: 'stalcraft', name: 'RU' },
      { id: 'europe', name: 'EU' }
    ]
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ success: true, data: JSON.stringify(servers) }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: servers }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await client().listServers('tok', 'bob')).toEqual(servers)
    expect(await client().listServers('tok', 'bob')).toEqual(servers)
    const [url] = fetchMock.mock.calls[0] as unknown as [URL]
    expect(url.pathname).toBe('/listServers')
    expect(url.searchParams.get('full')).toBe('false')
    expect(url.searchParams.get('token')).toBe('tok')
  })

  it('rejects unsuccessful or malformed server lists', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ success: false })))
    await expect(client().listServers('t', 'b')).rejects.toThrow(/отклонил запрос/)

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ success: true, data: 'nope' })))
    await expect(client().listServers('t', 'b')).rejects.toThrow(/Неожиданный формат/)

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ success: true, data: 42 })))
    await expect(client().listServers('t', 'b')).rejects.toThrow(/Неожиданный формат/)
  })

  it('selects the requested server by id (case-insensitive) or falls back to the first', async () => {
    const servers = [
      { id: 'stalcraft', name: 'RU' },
      { id: 'europe', name: 'EU' }
    ]
    const fetchMock = vi.fn(async () => jsonResponse({ success: true, data: servers }))
    vi.stubGlobal('fetch', fetchMock)
    expect((await client().getServer('t', 'b', 'EUROPE')).name).toBe('EU')
    expect((await client().getServer('t', 'b', 'missing')).name).toBe('RU')
  })

  it('throws when no game servers are available', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ success: true, data: [] })))
    await expect(client().getServer('t', 'b')).rejects.toThrow(/Нет доступных игровых серверов/)
  })

  it('exposes a NetworkError class for transport failures', () => {
    const error = new NetworkError('offline')
    expect(error).toBeInstanceOf(ApiError)
  })
})
