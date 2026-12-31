/** Encrypted profile store, plain application settings and EXBO registry discovery. */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Config, CustomBackground, Profile } from '../shared/types'
import {
  isKnownBackgroundId,
  isKnownSnowfallId,
  isKnownThemeId,
  parseCustomBackgroundValue
} from '../shared/cosmetics'
import { DEFAULT_ENDPOINT, normalizeEndpoint } from '../shared/endpoints'
import * as dpapi from './dpapi'
import { StoreError } from './errors'
import { appDir, getRuntimePaths } from './paths'
import { readRegistryString } from './winreg'

export { StoreError }

export function utcNow(): string {
  return `${new Date().toISOString().slice(0, 19)}+00:00`
}

/** The official launcher keeps a per-install UUID in HKCU\SOFTWARE\user_id. */
export function registryInstallId(): string {
  try {
    const value = readRegistryString('SOFTWARE', 'user_id')
    if (value && value.trim()) return value.trim()
  } catch {
    // Registry unavailable.
  }
  return ''
}

/** Read the account the official launcher is signed in with. */
export function readCurrentExboAccount(): { login: string; session: string } {
  let login = ''
  let session = ''
  try {
    const l = readRegistryString('Software\\EXBO', 'EXBO_LOGIN')
    const s = readRegistryString('Software\\EXBO', 'EXBO_SESSION')
    if (l) login = l.trim()
    if (s) session = s.trim()
  } catch {
    // handled below
  }
  if (!login || !session) {
    throw new Error(
      'В официальном лаунчере нет сохранённой сессии. Войдите в него один раз и повторите импорт.'
    )
  }
  return { login, session }
}

export function newProfile(partial: Partial<Profile> & { login: string }): Profile {
  return {
    login: partial.login,
    session: partial.session ?? '',
    display_login: partial.display_login ?? '',
    password: partial.password ?? '',
    remember_password: Boolean(partial.remember_password ?? false),
    email_hint: partial.email_hint ?? '',
    license_accepted: partial.license_accepted ?? true,
    steam_id: partial.steam_id ?? '',
    steam_account: partial.steam_account ?? '',
    steam_persona: partial.steam_persona ?? '',
    note: partial.note ?? '',
    added_at: partial.added_at ?? utcNow(),
    last_used: partial.last_used ?? ''
  }
}

export function profileName(profile: Profile): string {
  return profile.display_login || profile.login
}

export function profileInitials(profile: Profile): string {
  const text = (profile.display_login || profile.login || '?').trim()
  const parts = text
    .replace(/[_-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length >= 2) {
    return (Array.from(parts[0])[0] + Array.from(parts[1])[0]).toUpperCase()
  }
  return Array.from(text).slice(0, 2).join('').toUpperCase()
}

function profileToDict(profile: Profile): Record<string, unknown> {
  return {
    login: profile.login,
    session: profile.session,
    display_login: profile.display_login,
    password: profile.password,
    remember_password: Boolean(profile.remember_password),
    email_hint: profile.email_hint,
    license_accepted: Boolean(profile.license_accepted),
    steam_id: profile.steam_id,
    steam_account: profile.steam_account,
    steam_persona: profile.steam_persona,
    note: profile.note,
    added_at: profile.added_at,
    last_used: profile.last_used
  }
}

function str(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback
  return String(value)
}

function profileFromDict(data: Record<string, unknown>): Profile {
  return newProfile({
    login: str(data.login),
    session: str(data.session),
    display_login: str(data.display_login),
    password: str(data.password),
    remember_password: Boolean(data.remember_password ?? false),
    email_hint: str(data.email_hint),
    license_accepted: Boolean(data.license_accepted ?? true),
    steam_id: str(data.steam_id),
    steam_account: str(data.steam_account),
    steam_persona: str(data.steam_persona),
    note: str(data.note),
    added_at: str(data.added_at, utcNow()),
    last_used: str(data.last_used)
  })
}

export function cloneProfile(profile: Profile): Profile {
  return profileFromDict(profileToDict(profile))
}

/** DPAPI-encrypted profile list (profiles.dat), wire-compatible with the Python launcher. */
export class ProfileStore {
  readonly path: string
  private profiles: Profile[] = []

  constructor(filePath?: string, load = true) {
    this.path = filePath || getRuntimePaths().profilesFile
    if (load) this.load()
  }

  load(): void {
    if (!fs.existsSync(this.path)) {
      this.profiles = []
      return
    }
    try {
      const raw = fs.readFileSync(this.path)
      const plain = raw.length ? dpapi.unprotect(raw) : Buffer.alloc(0)
      const data = plain.length ? JSON.parse(plain.toString('utf8')) : {}
      const items = data && typeof data === 'object' && Array.isArray(data.profiles) ? data.profiles : []
      this.profiles = items
        .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && (item as Record<string, unknown>).login))
        .map(profileFromDict)
    } catch {
      const backup = `${this.path}.bad`
      try {
        if (fs.existsSync(backup)) fs.unlinkSync(backup)
        fs.renameSync(this.path, backup)
      } catch {
        // ignore backup errors
      }
      throw new StoreError(
        'Не удалось прочитать хранилище профилей. Возможно, оно создано другим пользователем Windows.'
      )
    }
  }

  save(): void {
    const payload = {
      version: 1,
      profiles: this.profiles.map(profileToDict)
    }
    const plain = Buffer.from(JSON.stringify(payload, null, 2), 'utf8')
    const encrypted = dpapi.protect(plain)
    fs.mkdirSync(path.dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    fs.writeFileSync(tmp, encrypted)
    fs.renameSync(tmp, this.path)
  }

  all(): Profile[] {
    return [...this.profiles]
  }

  get(login: string): Profile | undefined {
    const low = login.trim().toLowerCase()
    return this.profiles.find((p) => p.login.trim().toLowerCase() === low)
  }

  upsert(profile: Profile): Profile {
    const low = profile.login.trim().toLowerCase()
    const index = this.profiles.findIndex((p) => p.login.trim().toLowerCase() === low)
    if (index >= 0) {
      this.profiles[index] = profile
    } else {
      this.profiles.push(profile)
    }
    this.save()
    return profile
  }

  remove(login: string): boolean {
    const low = login.trim().toLowerCase()
    const before = this.profiles.length
    this.profiles = this.profiles.filter((p) => p.login.trim().toLowerCase() !== low)
    if (this.profiles.length !== before) {
      this.save()
      return true
    }
    return false
  }
}

export const MAX_CUSTOM_BACKGROUNDS = 5
export const MAX_BACKGROUND_BYTES = 25 * 1024 * 1024
const CUSTOM_BACKGROUND_ID_RE = /^bg-[a-f0-9]{6,16}$/

export function clampInt(value: unknown, min: number, max: number, fallback = min): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function cleanBackgroundName(value: unknown): string {
  const text = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return (text || 'Мой фон').slice(0, 80)
}

function coerceCustomBackgrounds(value: unknown): CustomBackground[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: CustomBackground[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const raw = item as Record<string, unknown>
    const id = String(raw.id ?? '').trim().toLowerCase()
    if (!CUSTOM_BACKGROUND_ID_RE.test(id) || seen.has(id)) continue
    const width = clampInt(raw.width, 1, 10000, 0)
    const height = clampInt(raw.height, 1, 10000, 0)
    const bytes = clampInt(raw.bytes, 1, MAX_BACKGROUND_BYTES, 0)
    if (!width || !height || !bytes) continue
    seen.add(id)
    result.push({
      id,
      name: cleanBackgroundName(raw.name),
      added_at: String(raw.added_at ?? '').slice(0, 40),
      width,
      height,
      bytes,
      suggested_dim: clampInt(raw.suggested_dim, 0, 80, 0)
    })
    if (result.length >= MAX_CUSTOM_BACKGROUNDS) break
  }
  return result
}

export function defaultConfig(): Config {
  return {
    game_root: '',
    launcher_root: '',
    endpoint: DEFAULT_ENDPOINT,
    memory_mb: 3072,
    hwid: '',
    install_id: '',
    server_id: 'stalcraft',
    close_running_on_switch: true,
    allow_multiple_instances: false,
    auto_refresh_on_start: true,
    confirm_before_close: false,
    auto_switch_steam: false,
    theme: 'dark',
    background: 'theme',
    custom_backgrounds: [],
    bg_dim: 0,
    bg_blur: 0,
    bg_muted: false,
    glass_panels: false,
    snow_effect: '',
    last_profile: '',
    first_run_done: false,
    stalzone_token: '',
    emission_region: 'ru',
    emission_enabled: true,
    emission_notify: true,
    storm_region: '',
    storm_enabled: true,
    storm_notify: true,
    auto_check_updates: true,
    skipped_update_version: ''
  }
}

function coerceConfig(data: Record<string, unknown>): Config {
  const cfg = defaultConfig()
  const base = cfg as unknown as Record<string, unknown>
  for (const key of Object.keys(cfg)) {
    if (key === 'custom_backgrounds' || key === 'stalzone_token') continue
    if (!(key in data) || data[key] === null || data[key] === undefined) continue
    const defaults = base[key]
    const value = data[key]
    if (typeof defaults === 'boolean') base[key] = Boolean(value)
    else if (typeof defaults === 'number') {
      const n = Number(value)
      base[key] = Number.isFinite(n) ? Math.trunc(n) : defaults
    } else base[key] = String(value)
  }
  base.custom_backgrounds = coerceCustomBackgrounds(data.custom_backgrounds)
  return cfg
}

/** Plain config.json store. */
export class ConfigStore {
  readonly path: string
  config: Config
  /** Plaintext STALZONE token found in config.json (legacy format, migrated to DPAPI). */
  legacyToken = ''
  loadError = ''

  constructor(filePath?: string) {
    this.path = filePath || getRuntimePaths().configFile
    this.config = this.load()
  }

  load(): Config {
    this.loadError = ''
    let data: Record<string, unknown> = {}
    if (fs.existsSync(this.path)) {
      try {
        let text = fs.readFileSync(this.path, 'utf8')
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
        const parsed = JSON.parse(text)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('invalid config')
        }
        data = parsed as Record<string, unknown>
      } catch {
        const backup = `${this.path}.bad`
        try {
          if (fs.existsSync(backup)) fs.unlinkSync(backup)
          fs.renameSync(this.path, backup)
        } catch {
          // ignore backup errors
        }
        data = {}
        this.loadError =
          'Файл настроек config.json повреждён. Он сохранён как config.json.bad, настройки сброшены к значениям по умолчанию.'
      }
    }
    const cfg = coerceConfig(data)
    cfg.endpoint = normalizeEndpoint(cfg.endpoint) ?? DEFAULT_ENDPOINT
    if (!cfg.install_id) {
      cfg.install_id = registryInstallId() || crypto.randomUUID()
    }
    this.legacyToken = typeof data.stalzone_token === 'string' ? data.stalzone_token.trim() : ''
    cfg.stalzone_token = ''
    if (!isKnownThemeId(cfg.theme)) cfg.theme = 'dark'
    const customIds = new Set(cfg.custom_backgrounds.map((item) => item.id))
    if (cfg.background !== 'theme') {
      const customId = parseCustomBackgroundValue(cfg.background)
      if (customId) {
        if (!customIds.has(customId)) cfg.background = 'theme'
      } else if (!isKnownBackgroundId(cfg.background)) {
        cfg.background = 'theme'
      }
    }
    cfg.bg_dim = clampInt(cfg.bg_dim, 0, 80, 0)
    cfg.bg_blur = clampInt(cfg.bg_blur, 0, 24, 0)
    if (!isKnownSnowfallId(cfg.snow_effect)) cfg.snow_effect = ''
    cfg.emission_region = (cfg.emission_region || 'ru').trim().toLowerCase()
    cfg.storm_region = String(cfg.storm_region || '').trim().toLowerCase()
    if (cfg.storm_region !== 'ru' && cfg.storm_region !== 'eu') {
      cfg.storm_region = cfg.emission_region === 'eu' ? 'eu' : 'ru'
    }
    if (!cfg.launcher_root) {
      const dir = appDir()
      for (const candidate of [path.dirname(dir), dir]) {
        if (fs.existsSync(path.join(candidate, 'bootstrap.jar'))) {
          cfg.launcher_root = candidate
          break
        }
      }
    }
    return cfg
  }

  save(): void {
    fs.mkdirSync(path.dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    const payload: Record<string, unknown> = { ...this.config }
    delete payload.stalzone_token
    if (this.legacyToken) payload.stalzone_token = this.legacyToken
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8')
    fs.renameSync(tmp, this.path)
  }

  update(patch: Partial<Config>): void {
    const target = this.config as unknown as Record<string, unknown>
    for (const [key, value] of Object.entries(patch)) {
      if (target[key] !== undefined) target[key] = value
    }
    this.save()
  }
}
