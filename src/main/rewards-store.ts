/** DPAPI-encrypted rewards cache (rewards.dat): device secret, token, unlocks. */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { getRuntimePaths } from './paths'
import * as dpapi from './dpapi'
import { utcNow } from './store'

export interface RewardsSelection {
  frame: string
  title: string
}

export interface RewardsData {
  version: 1
  device_secret: string
  token: string
  unlocked: string[]
  unlocked_at: Record<string, string>
  calendar: unknown
  calendar_synced_at: number
  selected: RewardsSelection
}

export function defaultRewardsData(): RewardsData {
  return {
    version: 1,
    device_secret: '',
    token: '',
    unlocked: [],
    unlocked_at: {},
    calendar: null,
    calendar_synced_at: 0,
    selected: { frame: '', title: '' }
  }
}

function coerceData(raw: unknown): RewardsData {
  const base = defaultRewardsData()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const data = raw as Record<string, unknown>
  base.device_secret =
    typeof data.device_secret === 'string' ? data.device_secret.trim().slice(0, 128) : ''
  base.token = typeof data.token === 'string' ? data.token.trim().slice(0, 512) : ''
  if (Array.isArray(data.unlocked)) {
    const seen = new Set<string>()
    for (const item of data.unlocked) {
      if (typeof item !== 'string') continue
      const id = item.trim()
      if (!id || id.length > 80 || seen.has(id)) continue
      seen.add(id)
      base.unlocked.push(id)
      if (base.unlocked.length >= 200) break
    }
  }
  if (data.unlocked_at && typeof data.unlocked_at === 'object' && !Array.isArray(data.unlocked_at)) {
    for (const [key, value] of Object.entries(data.unlocked_at as Record<string, unknown>)) {
      if (typeof value === 'string' && key.length <= 80) base.unlocked_at[key] = value.slice(0, 40)
    }
  }
  base.calendar = data.calendar ?? null
  const synced = Number(data.calendar_synced_at)
  base.calendar_synced_at = Number.isFinite(synced) && synced > 0 ? Math.trunc(synced) : 0
  if (data.selected && typeof data.selected === 'object' && !Array.isArray(data.selected)) {
    const selected = data.selected as Record<string, unknown>
    base.selected.frame =
      typeof selected.frame === 'string' ? selected.frame.trim().slice(0, 80) : ''
    base.selected.title =
      typeof selected.title === 'string' ? selected.title.trim().slice(0, 80) : ''
  }
  return base
}

export class RewardsStore {
  readonly path: string
  private data: RewardsData = defaultRewardsData()
  loadError = ''

  constructor(filePath?: string, load = true) {
    this.path = filePath || getRuntimePaths().rewardsFile
    if (load) this.load()
  }

  load(): void {
    this.loadError = ''
    if (!fs.existsSync(this.path)) {
      this.data = defaultRewardsData()
      return
    }
    try {
      const raw = fs.readFileSync(this.path)
      if (!raw.length) {
        this.data = defaultRewardsData()
        return
      }
      const plain = dpapi.unprotect(raw)
      const parsed = plain.length ? JSON.parse(plain.toString('utf8')) : {}
      this.data = coerceData(parsed)
    } catch {
      const backup = `${this.path}.bad`
      try {
        if (fs.existsSync(backup)) fs.unlinkSync(backup)
        fs.renameSync(this.path, backup)
      } catch {
        // ignore backup errors
      }
      this.data = defaultRewardsData()
      this.loadError = 'Не удалось прочитать локальный кэш наград. Он будет создан заново.'
    }
  }

  save(): void {
    const payload = { ...this.data, version: 1 }
    const plain = Buffer.from(JSON.stringify(payload, null, 2), 'utf8')
    const encrypted = dpapi.protect(plain, 'ExboSwitch rewards')
    fs.mkdirSync(path.dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    fs.writeFileSync(tmp, encrypted)
    fs.renameSync(tmp, this.path)
  }

  snapshot(): RewardsData {
    return {
      ...this.data,
      unlocked: [...this.data.unlocked],
      unlocked_at: { ...this.data.unlocked_at },
      selected: { ...this.data.selected }
    }
  }

  getToken(): string {
    return this.data.token
  }

  setToken(token: string): void {
    const next = String(token || '').trim().slice(0, 512)
    if (next === this.data.token) return
    this.data.token = next
    this.save()
  }

  getUnlocked(): string[] {
    return [...this.data.unlocked]
  }

  isUnlocked(id: string): boolean {
    return this.data.unlocked.includes(id)
  }

  addUnlocked(ids: Iterable<string>, at = utcNow()): void {
    let changed = false
    for (const raw of ids) {
      const id = String(raw || '').trim()
      if (!id || id.length > 80) continue
      if (this.data.unlocked.includes(id)) continue
      this.data.unlocked.push(id)
      this.data.unlocked_at[id] = at
      changed = true
    }
    if (changed) this.save()
  }

  setUnlocked(ids: Iterable<string>, at = utcNow()): void {
    const seen = new Set<string>()
    const next: string[] = []
    const nextAt: Record<string, string> = {}
    for (const raw of ids) {
      const id = String(raw || '').trim()
      if (!id || id.length > 80 || seen.has(id)) continue
      seen.add(id)
      next.push(id)
      nextAt[id] = this.data.unlocked_at[id] || at
    }
    const changed =
      next.length !== this.data.unlocked.length ||
      next.some((id, index) => id !== this.data.unlocked[index])
    this.data.unlocked = next
    this.data.unlocked_at = nextAt
    if (changed) this.save()
  }

  getSelection(): RewardsSelection {
    return { ...this.data.selected }
  }

  setSelection(patch: Partial<RewardsSelection>): void {
    const next: RewardsSelection = {
      frame:
        patch.frame !== undefined
          ? String(patch.frame || '').trim().slice(0, 80)
          : this.data.selected.frame,
      title:
        patch.title !== undefined
          ? String(patch.title || '').trim().slice(0, 80)
          : this.data.selected.title
    }
    if (next.frame === this.data.selected.frame && next.title === this.data.selected.title) return
    this.data.selected = next
    this.save()
  }

  getCalendar(): unknown {
    return this.data.calendar
  }

  getCalendarSyncedAt(): number {
    return this.data.calendar_synced_at
  }

  setCalendar(cache: unknown, syncedAt: number): void {
    this.data.calendar = cache ?? null
    const at = Number(syncedAt)
    this.data.calendar_synced_at = Number.isFinite(at) && at > 0 ? Math.trunc(at) : Date.now()
    this.save()
  }

  ensureDeviceSecret(): string {
    if (!this.data.device_secret) {
      this.data.device_secret = crypto.randomBytes(32).toString('hex')
      this.save()
    }
    return this.data.device_secret
  }

  /** SHA-256 of the device secret; only this hash is sent to the rewards server. */
  deviceHash(): string {
    const secret = this.ensureDeviceSecret()
    return crypto.createHash('sha256').update(secret, 'utf8').digest('hex')
  }
}
