/** EXBO launcher API client (auth, game session, server list). */
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { ApiError, AuthError, NetworkError } from './errors'

const URL_QUERY_RE = /\?[^\s"']*/g

/** Remove URL query strings from error text (they can contain secrets). */
export function redact(text: unknown): string {
  return String(text).replace(URL_QUERY_RE, '?<redacted>')
}

export const DEFAULT_ENDPOINTS = [
  'https://launcher.stalcraft.net',
  'https://launcher.stalcraftx.ru'
]

export const BCRYPT_ALPHABET = './ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
export const PROTOCOL_VERSION = '3'

export type AuthPayload = Record<string, any>

function md5Hex(value: string): string {
  return crypto.createHash('md5').update(value, 'utf8').digest('hex')
}

export function decodeBcryptSalt(salt: string): Buffer {
  if (salt.length !== 22) {
    throw new Error(`Unexpected bcrypt salt length: ${salt.length}`)
  }
  let bits = 0
  let nbits = 0
  const out: number[] = []
  for (const ch of salt) {
    const value = BCRYPT_ALPHABET.indexOf(ch)
    if (value < 0) throw new Error(`Invalid bcrypt salt character: ${JSON.stringify(ch)}`)
    bits = (bits << 6) | value
    nbits += 6
    if (nbits >= 8) {
      nbits -= 8
      out.push((bits >> nbits) & 0xff)
    }
  }
  return Buffer.from(out)
}

export function encodeBcryptSalt(raw: Uint8Array): string {
  let out = ''
  let bits = 0
  let nbits = 0
  for (const byte of raw) {
    bits = (bits << 8) | byte
    nbits += 8
    while (nbits >= 6) {
      nbits -= 6
      out += BCRYPT_ALPHABET[(bits >> nbits) & 0x3f]
    }
  }
  if (nbits) {
    out += BCRYPT_ALPHABET[(bits << (6 - nbits)) & 0x3f]
  }
  return out
}

/** Reproduce the official launcher's $2y$ bcrypt passhash exactly. */
export function bcryptHashPassword(password: string, salt: string): string {
  let canonical: string
  try {
    canonical = encodeBcryptSalt(decodeBcryptSalt(salt))
  } catch (exc) {
    throw new ApiError(exc instanceof Error ? exc.message : String(exc))
  }
  const md5Once = md5Hex(password)
  const md5Twice = md5Hex(md5Once)
  const hashed = bcrypt.hashSync(md5Twice, `$2b$10$${canonical}`)
  if (!hashed.startsWith('$2b$10$') || hashed.length !== 60) {
    throw new ApiError('Неожиданный результат bcrypt')
  }
  return `$2y$10$${salt}${hashed.slice(-31)}`
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function errorName(exc: unknown): string {
  if (exc instanceof Error) return exc.name || exc.constructor?.name || 'Error'
  return 'Error'
}

function describeError(exc: unknown): string {
  if (exc instanceof Error) {
    const cause = (exc as Error & { cause?: unknown }).cause
    if (cause instanceof Error && cause.message) return `${exc.message} (${cause.message})`
    return exc.message || exc.name
  }
  return String(exc)
}

export class ExboApi {
  readonly bootstrap: string
  readonly hwid: string
  readonly installId: string
  private bases: string[]
  private baseIndex = 0
  private readonly log: (message: string) => void
  private readonly timeoutMs = 45000

  constructor(
    bootstrap: string,
    hwid: string,
    installId: string,
    endpoint = DEFAULT_ENDPOINTS[0],
    log?: (message: string) => void
  ) {
    this.bootstrap = bootstrap
    this.hwid = hwid
    this.installId = installId
    this.log = log || (() => undefined)
    const bases: string[] = endpoint ? [endpoint] : []
    for (const base of DEFAULT_ENDPOINTS) {
      if (!bases.includes(base)) bases.push(base)
    }
    this.bases = bases
  }

  get base(): string {
    return this.bases[this.baseIndex]
  }

  private nextBase(): void {
    this.baseIndex = (this.baseIndex + 1) % this.bases.length
  }

  private async request(
    pathName: string,
    params: Record<string, string>,
    retries = 3
  ): Promise<{ status: number; text: string; headers: Headers }> {
    let lastError: unknown = null
    for (let attempt = 0; attempt < retries; attempt++) {
      for (let hop = 0; hop < this.bases.length; hop++) {
        const base = this.base
        const url = new URL(base + pathName)
        for (const [key, value] of Object.entries(params)) {
          url.searchParams.set(key, value)
        }
        try {
          const response = await fetch(url, {
            method: 'GET',
            headers: {
              'User-Agent': 'ExboSwitch/1.0',
              Accept: 'application/json'
            },
            signal: AbortSignal.timeout(this.timeoutMs)
          })
          this.log(`GET ${base}${pathName} -> ${response.status}`)
          const text = await response.text()
          if (response.status >= 500) {
            lastError = new ApiError(`Сервер вернул HTTP ${response.status}`)
            this.nextBase()
            continue
          }
          if (response.status >= 400) {
            const snippet = text.slice(0, 300).replace(/\n/g, ' ')
            throw new ApiError(`Сервер вернул HTTP ${response.status}: ${snippet}`)
          }
          return { status: response.status, text, headers: response.headers }
        } catch (exc) {
          if (exc instanceof ApiError) throw exc
          if (exc instanceof NetworkError) throw exc
          lastError = exc
          this.log(`Проблема соединения с ${base}: ${redact(describeError(exc))}`)
          this.nextBase()
        }
      }
      if (attempt + 1 < retries) {
        await sleep(800 * (attempt + 1))
      }
    }
    throw new NetworkError(`Не удалось связаться с серверами EXBO: ${redact(describeError(lastError))}`)
  }

  private async json(pathName: string, params: Record<string, string>): Promise<AuthPayload> {
    const response = await this.request(pathName, params)
    let data: unknown
    try {
      data = JSON.parse(response.text)
    } catch {
      const snippet = response.text.slice(0, 300).replace(/\n/g, ' ')
      throw new ApiError(`Сервер вернул некорректный JSON: ${snippet}`)
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new ApiError('Сервер вернул неожиданный ответ')
    }
    return data as AuthPayload
  }

  private logAuthResult(stage: string, result: AuthPayload): void {
    const kind = String(result.type ?? '?')
    if (kind === 'OK') this.log(`Авторизация EXBO (${stage}): OK`)
    else this.log(`Авторизация EXBO (${stage}): отказ (${kind})`)
  }

  async silentAuth(login: string, session: string): Promise<AuthPayload> {
    const result = await this.json('/auth', {
      state: 'false',
      login,
      session,
      start: 'true',
      bootstrap: this.bootstrap,
      hwid: this.hwid,
      protocol_version: PROTOCOL_VERSION,
      id: this.installId
    })
    this.logAuthResult('silent', result)
    return result
  }

  async passwordLogin(login: string, password: string): Promise<AuthPayload> {
    const challenge = await this.json('/auth', {
      state: 'true',
      login,
      new_protocol: 'true',
      protocol_version: PROTOCOL_VERSION,
      bootstrap: this.bootstrap,
      hwid: this.hwid,
      id: this.installId
    })
    this.logAuthResult('password challenge', challenge)
    if (challenge.type !== 'POW_BCRYPT') return challenge
    const salt = challenge.secretHash
    if (typeof salt !== 'string') throw new ApiError('Сервер не выдал bcrypt-соль')
    const passhash = bcryptHashPassword(password, salt)
    const result = await this.json('/auth', {
      state: 'true',
      login,
      pass: password,
      passhash,
      bootstrap: this.bootstrap,
      hwid: this.hwid,
      id: this.installId,
      protocol_version: PROTOCOL_VERSION
    })
    this.logAuthResult('password', result)
    return result
  }

  /** Try the stored session first, then the password if allowed. */
  async authenticate(login: string, session: string, password = ''): Promise<AuthPayload> {
    let result: AuthPayload | null = null
    if (session) {
      result = await this.silentAuth(login, session)
      if (ExboApi.isOk(result)) return result
      this.log(`Stored session rejected: ${result.type}`)
      if (result.type === 'BANNED' && new AuthError('BANNED', result).retryAfter > 0) {
        // Temporary server-side rate limit: a password attempt now would only
        // extend it, so surface the countdown to the caller.
        throw new AuthError('BANNED', result)
      }
    }
    if (password) {
      result = await this.passwordLogin(login, password)
      if (ExboApi.isOk(result)) return result
    }
    if (result === null) throw new AuthError('WRONG_CREDENTIALS')
    const resultType = String(result.type || 'UNKNOWN')
    if (
      session &&
      !password &&
      new Set([
        'NEW_PLACE',
        'WRONG_CREDENTIALS',
        'NEUTRAL',
        'GOOGLE_AUTH',
        'MAIL_AUTH',
        'NEED_SECRET'
      ]).has(resultType)
    ) {
      throw new ApiError(
        `Сохранённая сессия для ${login} больше не действует. Если в аккаунт ` +
          'вошли с другого устройства, смените пароль; затем войдите в ' +
          'официальный лаунчер и импортируйте аккаунт заново.'
      )
    }
    throw new AuthError(resultType, result)
  }

  static isOk(result: AuthPayload): boolean {
    return result.type === 'OK' && Boolean(result.token)
  }

  async joinGame(token: string, login: string): Promise<string> {
    const response = await this.request('/joinGame', {
      token,
      login,
      protocol_version: PROTOCOL_VERSION
    })
    const session = response.text.trim()
    if (!session) throw new ApiError('Сервер вернул пустую игровую сессию')
    if (session.length > 200 || !/^[0-9a-fA-F]+$/.test(session)) {
      const snippet = session.slice(0, 120).replace(/\n/g, ' ')
      throw new ApiError(`Неожиданная игровая сессия: ${snippet}`)
    }
    return session
  }

  async listServers(token: string, login: string): Promise<Array<Record<string, any>>> {
    const data = await this.json('/listServers', { full: 'false', token, login })
    if (!data.success) throw new ApiError('Сервер отклонил запрос списка серверов')
    let payload: unknown = data.data
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload)
      } catch {
        throw new ApiError('Неожиданный формат списка серверов')
      }
    }
    if (!Array.isArray(payload)) throw new ApiError('Неожиданный формат списка серверов')
    return payload as Array<Record<string, any>>
  }

  async getServer(token: string, login: string, serverId = 'stalcraft'): Promise<Record<string, any>> {
    const servers = await this.listServers(token, login)
    for (const server of servers) {
      if (String(server?.id ?? '').toLowerCase() === serverId.toLowerCase()) return server
    }
    if (servers.length) return servers[0]
    throw new ApiError('Нет доступных игровых серверов')
  }
}

export { errorName }
