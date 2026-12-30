/** DPAPI-encrypted STALZONE API token store (stalzone.dat). */
import fs from 'node:fs'
import path from 'node:path'
import * as dpapi from './dpapi'
import { getRuntimePaths } from './paths'

interface TokenData {
  version: 1
  token: string
}

export const MAX_TOKEN_LENGTH = 4096

export class StalzoneTokenStore {
  readonly path: string
  private token = ''
  loadError = ''

  constructor(filePath?: string, load = true) {
    this.path = filePath || getRuntimePaths().stalzoneTokenFile
    if (load) this.load()
  }

  load(): void {
    this.loadError = ''
    if (!fs.existsSync(this.path)) {
      this.token = ''
      return
    }
    try {
      const raw = fs.readFileSync(this.path)
      if (!raw.length) {
        this.token = ''
        return
      }
      const plain = dpapi.unprotect(raw)
      const parsed = plain.length ? JSON.parse(plain.toString('utf8')) : {}
      this.token = parsed && typeof parsed.token === 'string' ? parsed.token.trim() : ''
    } catch {
      this.token = ''
      const backup = `${this.path}.bad`
      try {
        if (fs.existsSync(backup)) fs.unlinkSync(backup)
        fs.renameSync(this.path, backup)
      } catch {
        // ignore backup errors
      }
      this.loadError =
        'Не удалось прочитать защищённое хранилище токена STALZONE. Введите токен заново в настройках.'
    }
  }

  get(): string {
    return this.token
  }

  has(): boolean {
    return Boolean(this.token)
  }

  set(token: string): void {
    const normalized = String(token ?? '').trim()
    if (!normalized) throw new Error('Пустой токен STALZONE.')
    if (normalized.length > MAX_TOKEN_LENGTH) throw new Error('Токен STALZONE слишком длинный.')
    const payload: TokenData = { version: 1, token: normalized }
    const encrypted = dpapi.protect(
      Buffer.from(JSON.stringify(payload), 'utf8'),
      'ExboSwitch STALZONE token'
    )
    fs.mkdirSync(path.dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    fs.writeFileSync(tmp, encrypted)
    try {
      const verified = dpapi.unprotect(fs.readFileSync(tmp))
      const parsed = JSON.parse(verified.toString('utf8')) as Partial<TokenData>
      if (!parsed || parsed.token !== normalized) throw new Error('verification failed')
    } catch {
      try {
        fs.rmSync(tmp, { force: true })
      } catch {
        // ignore
      }
      throw new Error('Не удалось проверить защищённое хранилище токена STALZONE.')
    }
    fs.renameSync(tmp, this.path)
    this.token = normalized
  }

  clear(): void {
    this.token = ''
    try {
      fs.rmSync(this.path, { force: true })
    } catch {
      // ignore
    }
  }
}
