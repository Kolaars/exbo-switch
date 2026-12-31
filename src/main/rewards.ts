/** Rewards API client: anonymous device registration, calendar sync and claims. */
import {
  DAY_REWARDS,
  EVENT_DAYS,
  EVENT_YEAR,
  MILESTONE_REWARDS,
  REWARD_CATALOG,
  rewardById,
  rewardForDay
} from '../shared/cosmetics'
import type {
  CalendarDayStatus,
  CalendarDayView,
  CalendarMilestoneView,
  CalendarPhase,
  RewardsCalendar,
  RewardsSteamView
} from '../shared/types'
import { RewardsStore } from './rewards-store'

export const DEFAULT_REWARDS_URL = 'https://rewards.kolaars.ru'
export const REWARDS_TIMEOUT_MS = 10_000
export const STEAM_OPENID_LOGIN_URL = 'https://steamcommunity.com/openid/login'

const KNOWN_REWARD_IDS = new Set(REWARD_CATALOG.map((reward) => reward.id))
const PHASES = new Set<CalendarPhase>(['before', 'active', 'ended'])
const DAY_STATUSES = new Set<CalendarDayStatus>(['locked', 'available', 'claimed'])
const STEAM_ID_PATTERN = /^\d{17}$/
const CODE_PATTERN = /^[a-f0-9]{64}$/

export class RewardsError extends Error {
  readonly code: string
  readonly status: number
  readonly offline: boolean

  constructor(
    message: string,
    opts: { code?: string; status?: number; offline?: boolean } = {}
  ) {
    super(message)
    this.name = 'RewardsError'
    this.code = opts.code ?? 'REWARDS_ERROR'
    this.status = opts.status ?? 0
    this.offline = Boolean(opts.offline)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function invalidCalendar(): RewardsError {
  return new RewardsError(
    'Сервер наград вернул некорректные данные календаря. Попробуйте позже.',
    { code: 'INVALID_RESPONSE' }
  )
}

export function rewardsBaseUrl(
  env: NodeJS.ProcessEnv = process.env,
  options: { packaged?: boolean } = {}
): string {
  const raw = String(env.EXBOSWITCH_REWARDS_URL || '').trim()
  if (!raw) return DEFAULT_REWARDS_URL
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return DEFAULT_REWARDS_URL
    if (options.packaged && url.protocol !== 'https:') return DEFAULT_REWARDS_URL
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return DEFAULT_REWARDS_URL
  }
}

/** Validate and normalize the server calendar against the local catalog. */
export function normalizeCalendar(payload: unknown): RewardsCalendar {
  if (!isRecord(payload)) throw invalidCalendar()
  if (Number(payload.event_year) !== EVENT_YEAR) throw invalidCalendar()

  const phase = String(payload.phase) as CalendarPhase
  if (!PHASES.has(phase)) throw invalidCalendar()

  const nowRaw = payload.now
  if (!isRecord(nowRaw)) throw invalidCalendar()
  const unixMs = Number(nowRaw.unix_ms)
  const dateMsk = typeof nowRaw.date_msk === 'string' ? nowRaw.date_msk : ''
  const timeMsk = typeof nowRaw.time_msk === 'string' ? nowRaw.time_msk : ''
  if (
    !Number.isFinite(unixMs) ||
    unixMs <= 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dateMsk) ||
    !/^\d{2}:\d{2}:\d{2}$/.test(timeMsk)
  ) {
    throw invalidCalendar()
  }
  const iso =
    typeof nowRaw.iso === 'string' && nowRaw.iso.trim()
      ? nowRaw.iso.trim().slice(0, 40)
      : new Date(unixMs).toISOString()

  const progressRaw = payload.progress
  if (!isRecord(progressRaw)) throw invalidCalendar()
  const claimed = Number(progressRaw.claimed)
  const total = Number(progressRaw.total)
  if (
    !Number.isInteger(claimed) ||
    claimed < 0 ||
    claimed > EVENT_DAYS ||
    total !== EVENT_DAYS
  ) {
    throw invalidCalendar()
  }

  if (!Array.isArray(payload.days) || payload.days.length !== EVENT_DAYS) {
    throw invalidCalendar()
  }
  const daysByNumber = new Map<number, Record<string, unknown>>()
  for (const item of payload.days) {
    if (!isRecord(item)) throw invalidCalendar()
    const day = Number(item.day)
    if (!Number.isInteger(day) || day < 1 || day > EVENT_DAYS || daysByNumber.has(day)) {
      throw invalidCalendar()
    }
    daysByNumber.set(day, item)
  }
  const days: CalendarDayView[] = DAY_REWARDS.map((reward) => {
    const day = reward.day as number
    const raw = daysByNumber.get(day)
    if (!raw) throw invalidCalendar()
    if (raw.reward_id !== reward.id || raw.kind !== reward.kind) throw invalidCalendar()
    const status = String(raw.status) as CalendarDayStatus
    if (!DAY_STATUSES.has(status)) throw invalidCalendar()
    const claimedAt =
      typeof raw.claimed_at === 'string' && raw.claimed_at.trim()
        ? raw.claimed_at.trim().slice(0, 40)
        : null
    return {
      day,
      reward_id: reward.id,
      kind: reward.kind,
      title: reward.name,
      status,
      claimed_at: claimedAt
    }
  })

  if (!Array.isArray(payload.milestones) || payload.milestones.length !== MILESTONE_REWARDS.length) {
    throw invalidCalendar()
  }
  const milestonesByThreshold = new Map<number, Record<string, unknown>>()
  for (const item of payload.milestones) {
    if (!isRecord(item)) throw invalidCalendar()
    const threshold = Number(item.threshold)
    if (!Number.isInteger(threshold) || milestonesByThreshold.has(threshold)) {
      throw invalidCalendar()
    }
    milestonesByThreshold.set(threshold, item)
  }
  const milestones: CalendarMilestoneView[] = MILESTONE_REWARDS.map((reward) => {
    const threshold = reward.milestone as number
    const raw = milestonesByThreshold.get(threshold)
    if (!raw) throw invalidCalendar()
    if (raw.reward_id !== reward.id || raw.kind !== reward.kind) throw invalidCalendar()
    if (typeof raw.achieved !== 'boolean') throw invalidCalendar()
    const achievedAt =
      typeof raw.achieved_at === 'string' && raw.achieved_at.trim()
        ? raw.achieved_at.trim().slice(0, 40)
        : null
    return {
      threshold,
      reward_id: reward.id,
      kind: reward.kind,
      title: reward.name,
      achieved: raw.achieved,
      achieved_at: achievedAt
    }
  })

  if (!Array.isArray(payload.unlocked)) throw invalidCalendar()
  const unlocked: string[] = []
  const seen = new Set<string>()
  for (const item of payload.unlocked) {
    if (typeof item !== 'string') continue
    const id = item.trim()
    if (!KNOWN_REWARD_IDS.has(id) || seen.has(id)) continue
    seen.add(id)
    unlocked.push(id)
  }

  let steam: RewardsSteamView = { linked: false, steam_id: null }
  if (payload.steam !== undefined) {
    if (!isRecord(payload.steam) || typeof payload.steam.linked !== 'boolean') {
      throw invalidCalendar()
    }
    if (payload.steam.linked) {
      if (
        typeof payload.steam.steam_id !== 'string' ||
        !STEAM_ID_PATTERN.test(payload.steam.steam_id)
      ) {
        throw invalidCalendar()
      }
      steam = { linked: true, steam_id: payload.steam.steam_id }
    } else if (payload.steam.steam_id !== null && payload.steam.steam_id !== undefined) {
      throw invalidCalendar()
    }
  }

  return {
    event_year: EVENT_YEAR,
    phase,
    now: {
      iso,
      unix_ms: Math.trunc(unixMs),
      date_msk: dateMsk,
      time_msk: timeMsk
    },
    progress: { claimed, total: EVENT_DAYS },
    days,
    milestones,
    steam,
    unlocked
  }
}

export function isSafeSteamAuthUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw || raw.length > 4096) return false
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (
    url.origin !== 'https://steamcommunity.com' ||
    url.pathname !== '/openid/login' ||
    url.username ||
    url.password ||
    url.hash
  ) {
    return false
  }
  if (url.searchParams.get('openid.mode') !== 'checkid_setup') return false
  const returnTo = url.searchParams.get('openid.return_to') || ''
  const realm = url.searchParams.get('openid.realm') || ''
  return /^https:\/\//i.test(returnTo) && /^https:\/\//i.test(realm)
}

export interface RewardsClientOptions {
  store: RewardsStore
  baseUrl?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
  now?: () => number
  packaged?: boolean
}

export interface ClaimResult {
  calendar: RewardsCalendar
  alreadyClaimed: boolean
}

export interface SteamLinkStart {
  authUrl: string
  expiresAt: string
}

export interface SteamLinkResult {
  calendar: RewardsCalendar
  merged: boolean
}

export class RewardsClient {
  private readonly store: RewardsStore
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  private readonly now: () => number
  private registering: Promise<string> | null = null

  constructor(options: RewardsClientOptions) {
    this.store = options.store
    this.baseUrl = (
      options.baseUrl ?? rewardsBaseUrl(process.env, { packaged: options.packaged })
    ).replace(/\/+$/, '')
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
    this.timeoutMs = options.timeoutMs ?? REWARDS_TIMEOUT_MS
    this.now = options.now ?? (() => Date.now())
  }

  getBaseUrl(): string {
    return this.baseUrl
  }

  cachedCalendar(): RewardsCalendar | null {
    const raw = this.store.getCalendar()
    if (!raw) return null
    try {
      return normalizeCalendar(raw)
    } catch {
      return null
    }
  }

  async sync(): Promise<RewardsCalendar> {
    const payload = await this.authorizedRequest('/v1/calendar', { method: 'GET' })
    const calendar = normalizeCalendar(payload)
    this.applyCalendar(calendar)
    return calendar
  }

  async claim(day: number): Promise<ClaimResult> {
    const payload = await this.authorizedRequest('/v1/claim', {
      method: 'POST',
      body: { day }
    })
    if (!isRecord(payload)) throw invalidCalendar()
    const reward = rewardForDay(day)
    if (!reward || payload.reward_id !== reward.id) throw invalidCalendar()
    const calendar = normalizeCalendar(payload.calendar)
    this.applyCalendar(calendar)
    return { calendar, alreadyClaimed: payload.already_claimed === true }
  }

  async startSteamLink(callbackUrl: string): Promise<SteamLinkStart> {
    const payload = await this.authorizedRequest('/v1/steam/start', {
      method: 'POST',
      body: { callback_url: callbackUrl }
    })
    if (!isRecord(payload)) throw this.invalidSteamResponse()
    if (!isSafeSteamAuthUrl(payload.auth_url)) throw this.invalidSteamResponse()
    const expiresAt = typeof payload.expires_at === 'string' ? payload.expires_at.trim() : ''
    if (!expiresAt || !Number.isFinite(Date.parse(expiresAt))) {
      throw this.invalidSteamResponse()
    }
    return { authUrl: String(payload.auth_url), expiresAt }
  }

  async exchangeSteamLink(code: string): Promise<SteamLinkResult> {
    const normalized = typeof code === 'string' ? code.trim().toLowerCase() : ''
    if (!CODE_PATTERN.test(normalized)) {
      throw new RewardsError('Некорректный код привязки Steam. Начните привязку заново.', {
        code: 'INVALID_CODE'
      })
    }
    const payload = await this.authorizedRequest('/v1/steam/exchange', {
      method: 'POST',
      body: { code: normalized }
    })
    if (!isRecord(payload) || !isRecord(payload.calendar)) throw this.invalidSteamResponse()
    const token = typeof payload.token === 'string' ? payload.token.trim().toLowerCase() : ''
    if (!CODE_PATTERN.test(token)) throw this.invalidSteamResponse()
    const calendar = normalizeCalendar(payload.calendar)
    if (!calendar.steam.linked) throw this.invalidSteamResponse()
    this.store.setToken(token)
    this.applyCalendar(calendar)
    return { calendar, merged: payload.merged === true }
  }

  private invalidSteamResponse(): RewardsError {
    return new RewardsError('Сервер наград вернул некорректные данные привязки Steam. Попробуйте позже.', {
      code: 'INVALID_RESPONSE'
    })
  }

  private applyCalendar(calendar: RewardsCalendar): void {
    this.store.setUnlocked(calendar.unlocked)
    this.store.setCalendar(calendar, this.now())
  }

  private async ensureToken(): Promise<string> {
    const existing = this.store.getToken()
    if (existing) return existing
    return this.register()
  }

  private async register(): Promise<string> {
    if (!this.registering) {
      this.registering = this.doRegister().finally(() => {
        this.registering = null
      })
    }
    return this.registering
  }

  private async doRegister(): Promise<string> {
    const payload = await this.request('/v1/register', {
      method: 'POST',
      body: { device_id: this.store.deviceHash() }
    })
    if (!isRecord(payload) || typeof payload.token !== 'string') throw invalidCalendar()
    const token = payload.token.trim().toLowerCase()
    if (!/^[a-f0-9]{64}$/.test(token)) throw invalidCalendar()
    this.store.setToken(token)
    return token
  }

  private async authorizedRequest(
    path: string,
    opts: { method: 'GET' | 'POST'; body?: unknown }
  ): Promise<unknown> {
    let token = await this.ensureToken()
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await this.send(path, opts.method, token, opts.body)
      if (response.status === 401 && attempt === 0) {
        this.store.setToken('')
        token = await this.register()
        continue
      }
      return this.parseResponse(response)
    }
    throw new RewardsError('Не удалось подтвердить сессию наград. Попробуйте обновить календарь.', {
      code: 'UNAUTHORIZED',
      status: 401
    })
  }

  private async request(
    path: string,
    opts: { method: 'GET' | 'POST'; body?: unknown }
  ): Promise<unknown> {
    const response = await this.send(path, opts.method, '', opts.body)
    return this.parseResponse(response)
  }

  private async send(
    path: string,
    method: 'GET' | 'POST',
    token: string,
    body?: unknown
  ): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (token) headers.Authorization = `Bearer ${token}`
      const init: RequestInit = {
        method,
        headers,
        signal: controller.signal,
        redirect: token ? 'error' : 'follow'
      }
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json'
        init.body = JSON.stringify(body)
      }
      try {
        return await this.fetchImpl(`${this.baseUrl}${path}`, init)
      } catch (exc) {
        if (controller.signal.aborted) {
          throw new RewardsError(
            'Сервер наград не ответил вовремя. Попробуйте ещё раз.',
            { code: 'TIMEOUT', offline: true }
          )
        }
        throw new RewardsError(
          'Нет связи с сервером наград. Проверьте подключение к интернету. Забрать награду можно только онлайн.',
          { code: 'NETWORK', offline: true }
        )
      }
    } finally {
      clearTimeout(timer)
    }
  }

  private async parseResponse(response: Response): Promise<unknown> {
    let text = ''
    try {
      text = await response.text()
    } catch {
      throw new RewardsError('Сервер наград вернул некорректный ответ. Попробуйте позже.', {
        code: 'INVALID_RESPONSE',
        offline: response.status >= 500
      })
    }
    let payload: unknown = null
    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        payload = null
      }
    }
    if (response.ok) {
      if (payload === null) {
        throw new RewardsError('Сервер наград вернул некорректный ответ. Попробуйте позже.', {
          code: 'INVALID_RESPONSE'
        })
      }
      return payload
    }
    throw this.httpError(response, payload)
  }

  private httpError(response: Response, payload: unknown): RewardsError {
    const errorObj =
      isRecord(payload) && isRecord(payload.error) ? payload.error : null
    const code =
      errorObj && typeof errorObj.code === 'string' ? errorObj.code.slice(0, 60) : ''
    const serverMessage =
      errorObj && typeof errorObj.message === 'string'
        ? errorObj.message.trim().slice(0, 240)
        : ''
    const status = response.status
    if (status === 429) {
      const rawRetry = Number(response.headers?.get?.('retry-after') ?? '0')
      const wait = Number.isFinite(rawRetry) && rawRetry > 0
        ? ` Попробуйте через ${Math.max(1, Math.trunc(rawRetry))} с.`
        : ''
      return new RewardsError(`Слишком много запросов к серверу наград.${wait}`, {
        code: code || 'RATE_LIMITED',
        status
      })
    }
    if (status === 401) {
      return new RewardsError(
        'Не удалось подтвердить сессию наград. Попробуйте обновить календарь.',
        { code: code || 'UNAUTHORIZED', status }
      )
    }
    if (status >= 500) {
      return new RewardsError('Сервер наград временно недоступен. Попробуйте позже.', {
        code: code || 'SERVER_ERROR',
        status,
        offline: true
      })
    }
    if (code === 'EVENT_NOT_STARTED' || code === 'EVENT_ENDED' || code === 'DAY_LOCKED') {
      return new RewardsError(
        serverMessage ||
          (code === 'EVENT_NOT_STARTED'
            ? 'Вахта ещё не началась: первая награда откроется 1 января 2027 в 00:00 МСК.'
            : code === 'EVENT_ENDED'
              ? 'Вахта завершена 31 января 2027. Забрать награды больше нельзя.'
              : 'Эта награда ещё закрыта.'),
        { code, status }
      )
    }
    if (serverMessage) return new RewardsError(serverMessage, { code: code || `HTTP_${status}`, status })
    return new RewardsError('Не удалось выполнить запрос к серверу наград. Попробуйте позже.', {
      code: code || `HTTP_${status}`,
      status
    })
  }
}

export function isKnownReward(rewardId: string): boolean {
  return Boolean(rewardById(rewardId))
}
