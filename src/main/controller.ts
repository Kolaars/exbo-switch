/** Application state controller: orchestrates stores, EXBO auth, launch flow,
 * emission / snowstorm watchers and builds immutable UI snapshots.
 *
 * Ported from the Python launcher's App class (exbo/app.py).
 */
import fs from 'node:fs'
import path from 'node:path'
import { PALETTE as P } from '../shared/palette'
import {
  EVENT_DAYS,
  isCosmeticUnlocked,
  isKnownBackgroundId,
  isKnownFrameId,
  isKnownSnowfallId,
  isKnownThemeId,
  isKnownTitleId,
  parseCustomBackgroundValue,
  rewardById,
  rewardForDay
} from '../shared/cosmetics'
import { APP_DISPLAY_NAME, APP_VERSION } from '../shared/types'
import type {
  AddPasswordInput,
  AddSessionInput,
  AppSnapshot,
  BusyAction,
  CharacterClanView,
  CharacterProfileView,
  ChipView,
  Config,
  ConfigView,
  CosmeticState,
  CurrentExboInfo,
  CustomBackground,
  EditProfileInput,
  EmissionView,
  ExternalLinkKind,
  HwidResult,
  LogEntry,
  LogLevel,
  Profile,
  ProfileStatusView,
  ProfileView,
  RewardsState,
  SaveBackgroundInput,
  SettingsInput,
  StalzoneCharactersResult,
  StalzoneClanInfo,
  SteamAccount,
  SteamAccountView,
  SteamChoice,
  SteamDialogState,
  SteamLinkResult,
  StormView,
  UpdateView
} from '../shared/types'
import { ExboApi } from './api'
import type { EmissionData } from './emission'
import {
  fmtAgo,
  fmtDuration,
  formatLocal,
  monotonicSeconds
} from './emission'
import {
  ApiError,
  AuthError,
  NetworkError,
  StalzoneError,
  friendlyError
} from './errors'
import { isUuidLike } from '../shared/profile'
import { normalizeEndpoint } from '../shared/endpoints'
import {
  GameInstall,
  bootstrapSha1,
  buildLaunchArgs,
  detectGame,
  displayCommand,
  findGamePids,
  INTERESTING_LOG,
  killGameProcesses,
  launchGame,
  monitorClientLog
} from './game'
import { computeHwid, ensureHwid, isValidHwid } from './hwid'
import { toast } from './notify'
import { getRuntimePaths } from './paths'
import {
  EMISSION_POLL_SECONDS,
  addSeconds,
  diffSeconds,
  renderEmissionView,
  renderStormView,
  stormActiveEnd,
  stormDisplayPhase,
  stormDuration,
  stormExpired,
  stormLastEnd
} from './status-bars'
import type { StormData } from './storm'
import {
  PHASE_ACTIVE,
  PHASE_ENDING,
  PHASE_PREPARATION,
  REGIONS as STORM_REGIONS,
  STORM_PHASES,
  STORM_TOTAL_SECONDS,
  fetchStorm
} from './storm'
import * as steam from './steam'
import { MAX_TOKEN_LENGTH, StalzoneTokenStore } from './token-store'
import {
  BackgroundStore,
  sanitizeBackgroundName,
  toBytes,
  validateCompressedBackground
} from './backgrounds'
import { RewardsStore } from './rewards-store'
import { RewardsClient, RewardsError, isSafeSteamAuthUrl } from './rewards'
import { startSteamLinkLoopback } from './steam-link'
import type { SteamLinkLoopback } from './steam-link'
import {
  ConfigStore,
  MAX_CUSTOM_BACKGROUNDS,
  ProfileStore,
  StoreError,
  clampInt,
  cloneProfile,
  newProfile,
  profileInitials,
  profileName,
  readCurrentExboAccount,
  utcNow
} from './store'
import { fetchEmission } from './emission'
import {
  fetchCharacterProfile,
  fetchCharacters,
  fetchClanInfo,
  fetchClanMembers
} from './stalzone'
import { AutoUpdater, EXTERNAL_LINKS, emptyUpdateView } from './updater'
import type { InstallTarget } from './updater'

const MAX_UI_LOGS = 600
const TRIM_UI_LOGS = 120
const LOG_MAX_BYTES = 1_000_000
const LOG_BACKUPS = 3
const STORM_POLL_SECONDS = 30 * 60
const REWARDS_STALE_MS = 6 * 60 * 60 * 1000
/** How long a Steam launch may take to spawn the game before we give up. */
const STEAM_LAUNCH_GRACE_MS = 30_000

const CLAN_RANK_ORDER: Record<string, number> = {
  LEADER: 0,
  COLONEL: 1,
  OFFICER: 2,
  SERGEANT: 3,
  SOLDIER: 4,
  FIGHTER: 4,
  COMMONER: 5,
  RECRUIT: 6
}

function clanMemberRankOrder(rank: string): number {
  return CLAN_RANK_ORDER[String(rank || '').trim().toUpperCase()] ?? 99
}

export interface ControllerDialogs {
  confirm(title: string, message: string): Promise<boolean>
  info(title: string, message: string): Promise<void>
  error(title: string, message: string): Promise<void>
}

export interface ControllerOptions {
  /** Where (and whether) the portable ExboSwitch.exe can be replaced in place. */
  updateTarget?: InstallTarget
  /** Packaged production build: disallow insecure dev overrides. */
  packaged?: boolean
  /** Opens the system browser for Steam OpenID authorization. */
  openExternal?: (url: string) => Promise<void>
}

const defaultDialogs: ControllerDialogs = {
  async confirm() {
    return false
  },
  async info() {
    return undefined
  },
  async error() {
    return undefined
  }
}

/** Small awaitable wake/timeout primitive mirroring Python's threading.Event.wait. */
class Waiter {
  private resolver: (() => void) | null = null
  private timer: NodeJS.Timeout | null = null
  private stopped = false

  wait(ms: number): Promise<void> {
    if (this.stopped) return Promise.resolve()
    return new Promise((resolve) => {
      this.resolver = resolve
      this.timer = setTimeout(() => this.finish(), ms)
    })
  }

  wake(): void {
    this.finish()
  }

  stop(): void {
    this.stopped = true
    this.finish()
  }

  private finish(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    const resolve = this.resolver
    this.resolver = null
    if (resolve) resolve()
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function fmtTimeIso(iso: string): string {
  if (!iso) return 'никогда'
  try {
    return iso.replace('T', ' ').slice(0, 16)
  } catch {
    return iso
  }
}

function localLogStamp(date: Date): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())},` +
    String(date.getMilliseconds()).padStart(3, '0')
  )
}

function prefixFor(level: LogLevel): string {
  if (level === 'ok') return '✓ '
  if (level === 'error') return '✗ '
  if (level === 'warn') return '! '
  return '· '
}

function statusBg(color: string): string {
  if (color === P.GREEN) return P.GREEN_SOFT
  if (color === P.RED) return P.RED_SOFT
  if (color === P.YELLOW) return P.YELLOW_SOFT
  return P.PANEL_3
}

export class AppController {
  private readonly dialogs: ControllerDialogs
  private readonly updateTarget: InstallTarget
  private readonly packaged: boolean
  private readonly openExternal: (url: string) => Promise<void>
  private onChange: ((snapshot: AppSnapshot) => void) | null = null
  private updater: AutoUpdater | null = null

  private closing = false
  private busy = false
  private busyAction: BusyAction = ''
  private selectedLogin = ''
  private readonly sessionStatus = new Map<string, boolean | null>()
  private readonly checking = new Set<string>()
  private readonly lastError = new Map<string, string>()
  /** login (lowercase) -> monotonic deadline after a temporary server-side auth block. */
  private readonly authCooldown = new Map<string, number>()
  private runningPid: number | null = null
  private runningLogin = ''
  private runningViaSteam = false
  private runningSteamId = ''
  private busySteamId = ''
  private steamLaunchDeadline = 0
  private monitorAbort: AbortController | null = null
  private statusText = ''
  private statusColor: string = P.MUTED

  private cfgStore!: ConfigStore
  private cfg!: Config
  private tokenStore!: StalzoneTokenStore
  private profiles!: ProfileStore
  private rewardsStore!: RewardsStore
  private rewardsClient!: RewardsClient
  private rewardsError = ''
  private rewardsOffline = false
  private rewardsSyncing = false
  private rewardsSyncPromise: Promise<void> | null = null
  private rewardsClaimingDay: number | null = null
  private rewardsApplyingId = ''
  private rewardsLinkingSteam = false
  private rewardsLinkPromise: Promise<RewardsState> | null = null
  private steamLinkCleanup: (() => void) | null = null
  private backgroundStore!: BackgroundStore
  private storeError = ''
  private install: GameInstall | null = null

  private gameChip: ChipView = { text: '●  Игра не найдена', color: P.RED, ok: false }
  private hwidChip: ChipView = { text: '●  HWID не готов', color: P.YELLOW, ok: false }
  private steamChip: ChipView = { text: '●  Steam не найден', color: P.MUTED_DARK, ok: false }
  private steamState: SteamDialogState = {
    available: false,
    accounts: [],
    activeId: '',
    running: false
  }

  // UI log
  private logs: LogEntry[] = []
  private nextLogId = 1

  // Emission state
  private emissionData: EmissionData | null = null
  private emissionError = ''
  private emissionErrorLogged = ''
  private emissionSeenStart: Date | null = null
  private emissionLocalRecent: [Date, Date] | null = null
  private emissionFirstDone = false
  private emissionGeneration = 0
  private emissionWaiter: Waiter | null = null

  // Storm state
  private stormData: StormData | null = null
  private stormError = ''
  private stormErrorLogged = ''
  private stormPhase: string | null = null
  private stormFirstDone = false
  private stormGeneration = 0
  private stormWaiter: Waiter | null = null
  private stormSeenEnd: Date | null = null
  private stormSeenStart: Date | null = null
  private stormLocalEnd: [Date, Date | null] | null = null

  // Timers
  private tickTimer: NodeJS.Timeout | null = null
  private pollTimer: NodeJS.Timeout | null = null
  private autoRefreshTimer: NodeJS.Timeout | null = null

  private lastSnapshotJson = ''

  constructor(dialogs: ControllerDialogs = defaultDialogs, options: ControllerOptions = {}) {
    this.dialogs = dialogs
    this.updateTarget = options.updateTarget ?? { supported: false, targetExe: '' }
    this.packaged = Boolean(options.packaged)
    this.openExternal =
      options.openExternal ??
      (async () => {
        throw new Error('Не удалось открыть браузер для входа в Steam.')
      })
  }

  setOnChange(callback: ((snapshot: AppSnapshot) => void) | null): void {
    this.onChange = callback
  }

  // ------------------------------------------------------------------
  // Startup / shutdown
  // ------------------------------------------------------------------
  start(): void {
    this.cfgStore = new ConfigStore()
    this.cfg = this.cfgStore.config
    this.tokenStore = new StalzoneTokenStore()
    if (this.tokenStore.loadError) this.log(this.tokenStore.loadError, 'warn')
    this.migrateLegacyToken()
    this.rewardsStore = new RewardsStore()
    this.rewardsClient = new RewardsClient({ store: this.rewardsStore, packaged: this.packaged })
    this.backgroundStore = new BackgroundStore()
    const reconciled = this.backgroundStore.reconcile(this.cfg.custom_backgrounds)
    const configPatch: Partial<Config> = {}
    if (reconciled.changed) configPatch.custom_backgrounds = reconciled.entries
    const selectedCustom = parseCustomBackgroundValue(this.cfg.background)
    if (
      selectedCustom &&
      !reconciled.entries.some((entry) => entry.id === selectedCustom)
    ) {
      configPatch.background = 'theme'
    }
    if (Object.keys(configPatch).length) {
      this.cfgStore.update(configPatch)
      this.cfg = this.cfgStore.config
    }
    try {
      this.profiles = new ProfileStore()
    } catch (exc) {
      if (!(exc instanceof StoreError) && !(exc instanceof Error)) throw exc
      // Keep the launcher usable: the unreadable file was moved aside.
      this.profiles = new ProfileStore(undefined, false)
      this.storeError = friendlyError(exc)
    }
    this.install = detectGame(this.cfg)
    if (this.install && !this.cfg.game_root) {
      this.cfgStore.update({ game_root: this.install.root })
      this.cfg = this.cfgStore.config
    }

    this.log(`${APP_DISPLAY_NAME} ${APP_VERSION} готов к работе.`, 'info')
    if (this.cfgStore.loadError) {
      this.log(this.cfgStore.loadError, 'warn')
    }
    if (this.rewardsStore.loadError) {
      this.log(this.rewardsStore.loadError, 'warn')
    }
    if (this.storeError) {
      this.log(`${this.storeError} Создан новый пустой список аккаунтов.`, 'warn')
    }
    if (this.install) {
      this.log(`Папка игры: ${this.install.root}`, 'info')
    } else {
      this.log('Папка игры не найдена. Откройте «Настройки» и укажите папку STALZONE.', 'warn')
    }

    this.firstRunSetup()
    this.updateGameChip()
    this.startEmissionWatch()
    this.startStormWatch()
    if (this.cfg.auto_refresh_on_start && this.profiles.all().length) {
      this.autoRefreshTimer = setTimeout(() => {
        this.autoRefreshTimer = null
        void this.startAutoRefresh()
      }, 700)
    }
    this.pollTimer = setTimeout(() => this.pollRunningGame(), 2500)
    this.tickTimer = setInterval(() => this.tick(), 1000)
    this.updater = new AutoUpdater({
      currentVersion: APP_VERSION,
      installSupported: this.updateTarget.supported,
      targetExe: this.updateTarget.targetExe,
      workDir: path.join(getRuntimePaths().dataDir, 'updates'),
      autoCheck: Boolean(this.cfg.auto_check_updates),
      skippedVersion: this.cfg.skipped_update_version,
      onChange: () => this.pushSnapshot(),
      log: (message, level = 'info') => this.log(message, level)
    })
    this.pushSnapshot()
    if (this.cfg.auto_check_updates) {
      void this.updater.check({ silent: true })
    }
  }

  dispose(): void {
    if (this.closing) return
    this.closing = true
    if (this.monitorAbort) {
      this.monitorAbort.abort()
      this.monitorAbort = null
    }
    this.emissionWaiter?.stop()
    this.stormWaiter?.stop()
    this.steamLinkCleanup?.()
    this.steamLinkCleanup = null
    this.updater?.dispose()
    this.updater = null
    if (this.tickTimer) clearInterval(this.tickTimer)
    if (this.pollTimer) clearTimeout(this.pollTimer)
    if (this.autoRefreshTimer) clearTimeout(this.autoRefreshTimer)
    this.tickTimer = null
    this.pollTimer = null
    this.autoRefreshTimer = null
    try {
      this.cfgStore?.save()
    } catch {
      // ignore
    }
  }

  // ------------------------------------------------------------------
  // Logging & snapshot plumbing
  // ------------------------------------------------------------------
  private setupLogFile(message: string, level: LogLevel): void {
    try {
      const file = getRuntimePaths().logFile
      fs.mkdirSync(path.dirname(file), { recursive: true })
      let size = 0
      try {
        size = fs.statSync(file).size
      } catch {
        size = 0
      }
      const line = `${localLogStamp(new Date())} ${level === 'warn' ? 'WARNING' : level === 'error' ? 'ERROR' : 'INFO'} ${message}\n`
      const bytes = Buffer.byteLength(line, 'utf8')
      if (size > 0 && size + bytes > LOG_MAX_BYTES) {
        try {
          fs.rmSync(`${file}.${LOG_BACKUPS}`, { force: true })
        } catch {
          // ignore
        }
        for (let i = LOG_BACKUPS - 1; i >= 1; i--) {
          try {
            if (fs.existsSync(`${file}.${i}`)) fs.renameSync(`${file}.${i}`, `${file}.${i + 1}`)
          } catch {
            // ignore
          }
        }
        try {
          fs.renameSync(file, `${file}.1`)
        } catch {
          // ignore
        }
      }
      fs.appendFileSync(file, line, 'utf8')
    } catch {
      // Logging must never break the launcher.
    }
  }

  private redactSecrets(text: string): string {
    let out = text.replace(
      /([?&](?:token|access_token|session|password|passhash|pass|secret|code)=)[^&\s]+/gi,
      '$1<redacted>'
    )
    const secrets: string[] = []
    const stored = this.tokenStore ? this.tokenStore.get() : ''
    if (stored) secrets.push(stored)
    const legacy = this.cfgStore ? this.cfgStore.legacyToken : ''
    if (legacy) secrets.push(legacy)
    const envToken = (process.env.STALZONE_TOKEN || '').trim()
    if (envToken) secrets.push(envToken)
    if (this.profiles) {
      for (const profile of this.profiles.all()) {
        if (profile.session) secrets.push(profile.session)
        if (profile.password) secrets.push(profile.password)
      }
    }
    for (const secret of secrets) {
      if (secret.length < 4) continue
      out = out.split(secret).join('<redacted>')
    }
    return out
  }

  /** Log to file and append a UI line. */
  log(message: string, level: LogLevel = 'info'): void {
    const text = this.redactSecrets(String(message))
    this.setupLogFile(text, level)
    const now = new Date()
    const stamp = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`
    this.logs.push({
      id: this.nextLogId++,
      time: stamp,
      level,
      prefix: prefixFor(level),
      message: text
    })
    if (this.logs.length > MAX_UI_LOGS) {
      this.logs = this.logs.slice(TRIM_UI_LOGS)
    }
    this.pushSnapshot()
  }

  clearLog(): void {
    this.logs = []
    this.pushSnapshot()
  }

  private setStatus(text: string, color: string = P.MUTED): void {
    this.statusText = text
    this.statusColor = color
    this.pushSnapshot()
  }

  private pushSnapshot(): void {
    if (!this.cfg || !this.profiles) return
    const snapshot = this.buildSnapshot()
    const json = JSON.stringify(snapshot)
    if (json === this.lastSnapshotJson) return
    this.lastSnapshotJson = json
    if (this.onChange) {
      try {
        this.onChange(snapshot)
      } catch {
        // UI callback errors are non-fatal.
      }
    }
  }

  private tick(): void {
    if (this.closing) return
    try {
      this.noteStormExpiry()
    } catch {
      // ignore
    }
    this.pushSnapshot()
  }

  // ------------------------------------------------------------------
  // Settings helpers
  // ------------------------------------------------------------------
  private stalzoneToken(): string {
    const stored = this.tokenStore ? this.tokenStore.get() : ''
    if (stored) return stored
    const legacy = this.cfgStore ? this.cfgStore.legacyToken : ''
    if (legacy) return legacy
    return (process.env.STALZONE_TOKEN || '').trim()
  }

  private migrateLegacyToken(): void {
    const legacy = this.cfgStore.legacyToken.trim()
    if (!legacy) return
    try {
      if (!this.tokenStore.has()) this.tokenStore.set(legacy)
      this.cfgStore.legacyToken = ''
      this.cfgStore.save()
      this.log('Токен API STALZONE перенесён в защищённое хранилище Windows.', 'ok')
    } catch (exc) {
      this.log(
        `Не удалось перенести токен API STALZONE в защищённое хранилище: ${friendlyError(exc)} Токен оставлен в config.json без изменений.`,
        'warn'
      )
    }
  }

  private emissionRequestSettings(): { enabled: boolean; token: string; region: string } {
    const cfg = this.cfg
    return {
      enabled: Boolean(cfg.emission_enabled),
      token: this.stalzoneToken(),
      region: String(cfg.emission_region || 'ru').trim().toLowerCase() || 'ru'
    }
  }

  private stormRequestSettings(): { enabled: boolean; region: string } {
    const cfg = this.cfg
    let region = String(cfg.storm_region || '').trim().toLowerCase()
    if (region !== 'ru' && region !== 'eu') {
      const emissionRegion = String(cfg.emission_region || '').trim().toLowerCase()
      region = emissionRegion === 'eu' ? 'eu' : 'ru'
    }
    return { enabled: Boolean(cfg.storm_enabled), region }
  }

  // ------------------------------------------------------------------
  // Snapshot building
  // ------------------------------------------------------------------
  private normalizeSelection(): Profile[] {
    const profiles = this.profiles.all()
    if (this.selectedLogin && !this.profiles.get(this.selectedLogin)) {
      this.selectedLogin = ''
    }
    if (!this.selectedLogin && profiles.length) {
      this.selectedLogin = profiles[0].login
    }
    return profiles
  }

  private profileStatus(profile: Profile): ProfileStatusView {
    const key = profile.login.toLowerCase()
    if (this.checking.has(key)) return { text: 'Проверка…', color: P.YELLOW, bg: P.YELLOW_SOFT }
    const status = this.sessionStatus.get(key)
    if (status === true) return { text: 'Сессия OK', color: P.GREEN, bg: P.GREEN_SOFT }
    if (status === false) return { text: 'Нужен вход', color: P.RED, bg: P.RED_SOFT }
    if (profile.session) return { text: 'Сессия сохранена', color: P.MUTED, bg: P.PANEL_3 }
    return { text: 'Нет сессии', color: P.YELLOW, bg: P.YELLOW_SOFT }
  }

  private profileToView(profile: Profile): ProfileView {
    const key = profile.login.toLowerCase()
    const status = this.profileStatus(profile)
    const running = Boolean(this.runningLogin && key === this.runningLogin.toLowerCase())
    const meta: string[] = []
    if (profile.email_hint) meta.push(`Почта: ${profile.email_hint}`)
    if (profile.license_accepted) meta.push('Лицензия принята')
    meta.push(`Последний вход: ${fmtTimeIso(profile.last_used)}`)
    if (profile.steam_id) {
      meta.push('Steam: ' + (profile.steam_persona || profile.steam_account || profile.steam_id))
    }
    if (profile.remember_password && profile.password) meta.push('Пароль сохранён (DPAPI)')

    let hint: string
    let hintColor: string
    if (running) {
      hint = this.runningViaSteam
        ? 'Игра запущена через Steam.'
        : 'Игра уже запущена под этим аккаунтом.'
      hintColor = P.GREEN
    } else if (this.checking.has(key)) {
      hint = 'Проверяю сохранённую сессию…'
      hintColor = P.YELLOW
    } else if (this.sessionStatus.get(key) === false) {
      const reason = this.lastError.get(key)
      if (reason) {
        hint = `${reason} Нажмите «Обновить сессию» или «✎ Изменить», чтобы войти заново.`
      } else {
        hint = 'Сессия устарела. Нажмите «Обновить сессию» или «✎ Изменить», чтобы войти заново.'
      }
      hintColor = P.YELLOW
    } else if (this.sessionStatus.get(key) === true) {
      hint = 'Всё готово. Нажмите «Играть».'
      hintColor = P.MUTED_DARK
    } else {
      hint = 'Сессия ещё не проверялась — она обновится автоматически при запуске.'
      hintColor = P.MUTED_DARK
    }

    return {
      login: profile.login,
      display_login: profile.display_login,
      name: profileName(profile),
      initials: profileInitials(profile),
      email_hint: profile.email_hint,
      license_accepted: profile.license_accepted,
      steam_id: profile.steam_id,
      steam_account: profile.steam_account,
      steam_persona: profile.steam_persona,
      note: profile.note,
      added_at: profile.added_at,
      last_used: profile.last_used,
      remember_password: profile.remember_password,
      has_password: Boolean(profile.password),
      session_present: Boolean(profile.session),
      status,
      checking: this.checking.has(key),
      last_error: this.lastError.get(key) || '',
      running,
      selected: profile.login.toLowerCase() === this.selectedLogin.toLowerCase(),
      meta,
      hint,
      hintColor
    }
  }

  private effectivePrevious(data: EmissionData): [Date | null, Date | null] {
    const apiStart = data.previousStart
    const apiEnd = data.previousEnd
    const recent = this.emissionLocalRecent
    if (recent === null) return [apiStart, apiEnd]
    const [localStart, localEnd] = recent
    if (apiStart !== null && apiStart.getTime() === localStart.getTime() && apiEnd !== null && apiEnd.getTime() >= localStart.getTime()) {
      return [apiStart, apiEnd]
    }
    if (apiStart !== null && apiEnd !== null && apiEnd.getTime() >= localEnd.getTime()) {
      return [apiStart, apiEnd]
    }
    return [localStart, localEnd]
  }

  private emissionStartForEstimate(): Date | null {
    const data = this.emissionData
    if (data === null) return null
    if (data.currentStart !== null) return data.currentStart
    const [start] = this.effectivePrevious(data)
    return start
  }

  private renderEmission(): EmissionView {
    const { enabled, token, region } = this.emissionRequestSettings()
    return renderEmissionView({
      enabled,
      token,
      region,
      data: this.emissionData,
      error: this.emissionError,
      previous: this.emissionData ? this.effectivePrevious(this.emissionData) : [null, null]
    })
  }

  private renderStorm(): StormView {
    const { enabled, region } = this.stormRequestSettings()
    const data = this.stormData
    return renderStormView({
      enabled,
      region,
      data,
      error: this.stormError,
      lastEnd: data ? stormLastEnd(data, this.stormLocalEnd) : [null, null],
      emissionStart: this.emissionStartForEstimate(),
      seenStart: this.stormSeenStart
    })
  }

  private configView(): ConfigView {
    const view: ConfigView = {
      ...this.cfg,
      custom_backgrounds: this.cfg.custom_backgrounds.map((item) => ({ ...item })),
      has_stalzone_token: Boolean(this.stalzoneToken())
    }
    delete (view as Partial<Config>).stalzone_token
    return view
  }

  buildSnapshot(): AppSnapshot {
    if (!this.cfg || !this.profiles) throw new Error('Controller is not started')
    const profiles = this.normalizeSelection()
    return {
      version: APP_VERSION,
      config: this.configView(),
      install: this.install && this.install.isValid() ? { root: this.install.root } : null,
      profiles: profiles.map((profile) => this.profileToView(profile)),
      selectedLogin: this.selectedLogin,
      busy: this.busy,
      busyAction: this.busyAction,
      runningPid: this.runningPid,
      runningLogin: this.runningLogin,
      runningViaSteam: this.runningViaSteam,
      statusText: this.statusText,
      statusColor: this.statusColor,
      logs: [...this.logs],
      emission: this.renderEmission(),
      storm: this.renderStorm(),
      chips: {
        game: { ...this.gameChip },
        hwid: { ...this.hwidChip },
        steam: { ...this.steamChip }
      },
      endpointLabel: String(this.cfg.endpoint || '').replace(/^https?:\/\//, ''),
      storeError: this.storeError,
      update: this.currentUpdateView(),
      steam: {
        available: this.steamState.available,
        accounts: this.steamState.accounts.map((account) => ({ ...account })),
        activeId: this.steamState.activeId,
        running: this.steamState.running
      },
      runningSteamId: this.runningSteamId,
      busySteamId: this.busySteamId,
      cosmetics: this.cosmeticState(),
      rewards: this.rewardsState()
    }
  }

  private rewardsState(): RewardsState {
    const calendar = this.rewardsClient ? this.rewardsClient.cachedCalendar() : null
    const syncedAt = this.rewardsStore ? this.rewardsStore.getCalendarSyncedAt() : 0
    const stale =
      !calendar ||
      (syncedAt > 0 && Date.now() - syncedAt > REWARDS_STALE_MS) ||
      (this.rewardsOffline && Boolean(calendar))
    const availableDay =
      calendar && calendar.phase === 'active'
        ? calendar.days.find((day) => day.status === 'available')?.day ?? null
        : null
    return {
      calendar,
      syncedAt,
      stale,
      offline: this.rewardsOffline,
      syncing: this.rewardsSyncing,
      claimingDay: this.rewardsClaimingDay,
      applyingId: this.rewardsApplyingId,
      linkingSteam: this.rewardsLinkingSteam,
      error: this.rewardsError,
      availableDay
    }
  }

  getRewardsState(): RewardsState {
    return this.rewardsState()
  }

  private toRewardsError(exc: unknown): RewardsError {
    if (exc instanceof RewardsError) return exc
    if (exc instanceof Error) {
      return new RewardsError(exc.message || 'Не удалось выполнить запрос к серверу наград.')
    }
    return new RewardsError('Не удалось выполнить запрос к серверу наград.')
  }

  async rewardsSync(): Promise<RewardsState> {
    if (!this.rewardsClient) throw new Error('Приложение ещё не готово')
    if (this.rewardsSyncPromise) {
      await this.rewardsSyncPromise
      return this.rewardsState()
    }
    this.rewardsSyncing = true
    this.rewardsError = ''
    this.pushSnapshot()
    const run = (async () => {
      try {
        await this.rewardsClient.sync()
        this.rewardsOffline = false
        this.rewardsError = ''
      } catch (exc) {
        const err = this.toRewardsError(exc)
        this.rewardsError = err.message
        this.rewardsOffline = err.offline
      } finally {
        this.rewardsSyncing = false
        this.rewardsSyncPromise = null
      }
    })()
    this.rewardsSyncPromise = run
    await run
    this.pushSnapshot()
    return this.rewardsState()
  }

  async rewardsClaim(day: number): Promise<RewardsState> {
    if (!this.rewardsClient) throw new Error('Приложение ещё не готово')
    if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > EVENT_DAYS) {
      throw new Error('Укажите день вахты от 1 до 31.')
    }
    const reward = rewardForDay(day)
    if (!reward) throw new Error('Неизвестный день календаря.')
    if (this.rewardsClaimingDay !== null) {
      throw new Error('Получение награды уже выполняется.')
    }
    this.rewardsClaimingDay = day
    this.rewardsError = ''
    this.pushSnapshot()
    try {
      const result = await this.rewardsClient.claim(day)
      this.rewardsOffline = false
      this.rewardsError = ''
      this.log(
        result.alreadyClaimed
          ? `Награда за ${day} января уже получена: «${reward.name}».`
          : `Получена награда за ${day} января: «${reward.name}».`,
        'ok'
      )
      return this.rewardsState()
    } catch (exc) {
      const err = this.toRewardsError(exc)
      this.rewardsError = err.message
      this.rewardsOffline = err.offline
      throw new RewardsError(err.message, {
        code: err.code,
        status: err.status,
        offline: err.offline
      })
    } finally {
      this.rewardsClaimingDay = null
      this.pushSnapshot()
    }
  }

  async rewardsApply(rewardId: string): Promise<RewardsState> {
    if (!this.cfg || !this.rewardsStore) throw new Error('Приложение ещё не готово')
    const id = typeof rewardId === 'string' ? rewardId.trim() : ''
    const reward = rewardById(id)
    if (!reward) throw new Error('Неизвестная награда.')
    if (!this.rewardsStore.isUnlocked(id)) {
      throw new Error('Эта награда ещё не получена в календаре «Январская вахта».')
    }
    this.rewardsApplyingId = id
    this.pushSnapshot()
    try {
      if (reward.kind === 'theme') {
        this.cfgStore.update({ theme: reward.id, background: 'theme' })
        this.cfg = this.cfgStore.config
      } else if (reward.kind === 'background') {
        this.cfgStore.update({ background: reward.id })
        this.cfg = this.cfgStore.config
      } else if (reward.kind === 'snowfall') {
        this.cfgStore.update({ snow_effect: reward.id })
        this.cfg = this.cfgStore.config
      } else if (reward.kind === 'frame') {
        this.rewardsStore.setSelection({ frame: reward.id })
      } else if (reward.kind === 'title') {
        this.rewardsStore.setSelection({ title: reward.id })
      }
      this.rewardsError = ''
      this.log(`Применена награда «${reward.name}».`, 'ok')
      return this.rewardsState()
    } finally {
      this.rewardsApplyingId = ''
      this.pushSnapshot()
    }
  }

  async rewardsLinkSteam(): Promise<RewardsState> {
    if (!this.rewardsClient) throw new Error('Приложение ещё не готово')
    if (this.rewardsLinkPromise) return this.rewardsLinkPromise
    this.rewardsLinkingSteam = true
    this.rewardsError = ''
    this.pushSnapshot()
    const run = (async (): Promise<RewardsState> => {
      let loopback: SteamLinkLoopback | null = null
      let linkError: RewardsError | null = null
      try {
        loopback = await startSteamLinkLoopback()
        this.steamLinkCleanup = () => loopback?.close()
        const link = await this.rewardsClient.startSteamLink(loopback.callbackUrl)
        if (!isSafeSteamAuthUrl(link.authUrl)) {
          throw new RewardsError('Сервер наград вернул некорректную ссылку Steam.', {
            code: 'INVALID_RESPONSE'
          })
        }
        await this.openExternal(link.authUrl)
        const code = await loopback.waitForCode()
        const result = await this.rewardsClient.exchangeSteamLink(code)
        this.rewardsOffline = false
        this.rewardsError = ''
        this.log(
          result.merged
            ? 'Steam привязан: прогресс устройства перенесён на Steam-аккаунт.'
            : 'Steam привязан к календарю «Январская вахта».',
          'ok'
        )
      } catch (exc) {
        const err = this.toRewardsError(exc)
        this.log(`Не удалось привязать Steam: ${err.message}`, 'warn')
        linkError = new RewardsError(err.message, {
          code: err.code,
          status: err.status,
          offline: err.offline
        })
      } finally {
        if (loopback) loopback.close()
        this.steamLinkCleanup = null
        this.rewardsLinkingSteam = false
        this.pushSnapshot()
      }
      if (linkError) throw linkError
      return this.rewardsState()
    })()
    this.rewardsLinkPromise = run
    try {
      return await run
    } finally {
      if (this.rewardsLinkPromise === run) this.rewardsLinkPromise = null
    }
  }

  private cosmeticState(): CosmeticState {
    const selection = this.rewardsStore
      ? this.rewardsStore.getSelection()
      : { frame: '', title: '' }
    return {
      unlocked: this.rewardsStore ? this.rewardsStore.getUnlocked() : [],
      frame: selection.frame,
      title: selection.title
    }
  }

  private currentUpdateView(): UpdateView {
    if (this.updater) return this.updater.getView()
    return emptyUpdateView(APP_VERSION, {
      autoCheck: this.cfg ? Boolean(this.cfg.auto_check_updates) : true,
      installSupported: this.updateTarget.supported
    })
  }

  getSnapshot(): AppSnapshot {
    return this.buildSnapshot()
  }

  // ------------------------------------------------------------------
  // Chips
  // ------------------------------------------------------------------
  private updateGameChip(): void {
    this.install = detectGame(this.cfg)
    if (this.install) {
      this.gameChip = { text: '●  Игра готова', color: P.GREEN, ok: true }
    } else {
      this.gameChip = { text: '●  Игра не найдена', color: P.RED, ok: false }
    }
    if (isValidHwid(this.cfg.hwid)) {
      this.hwidChip = { text: '●  HWID готов', color: P.GREEN, ok: true }
    } else {
      this.hwidChip = { text: '●  HWID не готов', color: P.YELLOW, ok: false }
    }
    void this.updateSteamState()
    this.pushSnapshot()
  }

  private async readSteamState(): Promise<SteamDialogState> {
    if (!steam.available()) {
      return { available: false, accounts: [], activeId: '', running: false }
    }
    const accounts = steam.sortedAccounts(await steam.readAccounts())
    const active = accounts.length ? await steam.activeAccount(accounts) : null
    const running = steam.isRunning()
    const views: SteamAccountView[] = accounts.map((account) => ({
      ...account,
      label: steam.steamAccountLabel(account),
      display_name: steam.steamAccountDisplayName(account),
      initials: steam.steamAccountInitials(account)
    }))
    return {
      available: true,
      accounts: views,
      activeId: active ? active.steamid : '',
      running
    }
  }

  private async updateSteamState(): Promise<void> {
    if (!steam.available()) {
      this.steamChip = { text: '●  Steam не найден', color: P.MUTED_DARK, ok: false }
      this.steamState = { available: false, accounts: [], activeId: '', running: false }
      this.pushSnapshot()
      return
    }
    try {
      const accounts = await steam.readAccounts()
      const current = accounts.length ? await steam.activeAccount(accounts) : null
      const running = steam.isRunning()
      const views: SteamAccountView[] = steam.sortedAccounts(accounts).map((account) => ({
        ...account,
        label: steam.steamAccountLabel(account),
        display_name: steam.steamAccountDisplayName(account),
        initials: steam.steamAccountInitials(account)
      }))
      this.steamState = {
        available: true,
        accounts: views,
        activeId: current ? current.steamid : '',
        running
      }
      if (current === null) {
        this.steamChip = { text: '●  Steam: войти', color: P.YELLOW, ok: false }
      } else {
        let name = steam.steamAccountDisplayName(current)
        if (Array.from(name).length > 14) {
          name = Array.from(name).slice(0, 13).join('') + '…'
        }
        const suffix = running ? '' : ' (выкл)'
        this.steamChip = {
          text: `●  Steam: ${name}${suffix}`,
          color: running ? P.GREEN : P.YELLOW,
          ok: running
        }
      }
    } catch {
      this.steamChip = { text: '●  Ошибка Steam', color: P.RED, ok: false }
      this.steamState = { available: true, accounts: [], activeId: '', running: false }
    }
    this.pushSnapshot()
  }

  async refreshSteamState(): Promise<void> {
    await this.updateSteamState()
  }

  // ------------------------------------------------------------------
  // First run / registry import
  // ------------------------------------------------------------------
  private firstRunSetup(): void {
    if (this.cfg.first_run_done) return
    if (!this.profiles.all().length) {
      let login = ''
      let session = ''
      try {
        const acc = readCurrentExboAccount()
        login = acc.login
        session = acc.session
      } catch {
        login = ''
      }
      if (login && session) {
        this.log(`Найден аккаунт ${login}; импортирую…`, 'info')
        void this.autoImportCurrent(login, session)
      }
    }
    this.cfgStore.update({ first_run_done: true })
    this.cfg = this.cfgStore.config
  }

  private async autoImportCurrent(login: string, session: string): Promise<void> {
    this.busy = true
    this.busyAction = ''
    this.pushSnapshot()
    let profile: Profile | null = null
    let failure: unknown = null
    try {
      profile = await this.buildProfileFromSession(login, session)
    } catch (exc) {
      failure = exc
    }
    this.busy = false
    this.busyAction = ''
    if (profile !== null) {
      if (!this.profiles.get(profile.login)) {
        this.profiles.upsert(profile)
        this.sessionStatus.set(profile.login.toLowerCase(), true)
        this.selectedLogin = profile.login
        this.cfgStore.update({ last_profile: profile.login })
        this.cfg = this.cfgStore.config
        this.log(`Импортирован ${profileName(profile)}.`, 'ok')
        this.pushSnapshot()
      }
    } else {
      // Keep the session even if it could not be validated right now.
      const fallback = newProfile({
        login,
        session,
        display_login: login,
        remember_password: false
      })
      const reason = friendlyError(failure)
      try {
        this.profiles.upsert(fallback)
      } catch {
        // ignore store failures here
      }
      this.sessionStatus.set(login.toLowerCase(), false)
      this.lastError.set(login.toLowerCase(), reason)
      this.selectedLogin = login
      this.cfgStore.update({ last_profile: login })
      this.cfg = this.cfgStore.config
      this.log(`Импортирован ${login}, но сессию нужно обновить: ${reason}`, 'warn')
    }
    this.pushSnapshot()
  }

  async importCurrentAccount(): Promise<void> {
    let login: string
    let session: string
    try {
      const acc = readCurrentExboAccount()
      login = acc.login
      session = acc.session
    } catch (exc) {
      await this.dialogs.error(
        APP_DISPLAY_NAME,
        `Не найден аккаунт, под которым выполнен вход.\n\n${friendlyError(exc)}`
      )
      return
    }
    this.setStatus('Импортирую текущий аккаунт…', P.YELLOW)
    try {
      const profile = await this.buildProfileFromSession(login, session)
      this.saveProfile(profile, true)
      this.log(`Импортирован ${profileName(profile)}.`, 'ok')
      this.setStatus('Аккаунт импортирован', P.GREEN)
    } catch (exc) {
      this.setStatus('Не удалось импортировать', P.RED)
      await this.dialogs.error(
        APP_DISPLAY_NAME,
        `Не удалось проверить аккаунт из официального лаунчера.\n\n${friendlyError(exc)}`
      )
    }
  }

  // ------------------------------------------------------------------
  // Profile operations
  // ------------------------------------------------------------------
  private authCooldownLeft(login: string): number {
    const key = login.trim().toLowerCase()
    const deadline = this.authCooldown.get(key)
    if (!deadline) return 0
    const left = deadline - monotonicSeconds()
    if (left <= 0) {
      this.authCooldown.delete(key)
      return 0
    }
    return Math.ceil(left)
  }

  /** Do not hammer /auth while the server asked us to wait. */
  private ensureAuthAllowed(login: string): void {
    const left = this.authCooldownLeft(login)
    if (left > 0) {
      const exc = new AuthError('BANNED', { timeLeft: left })
      this.log(`Вход для ${login} на паузе: ${exc.message}`, 'warn')
      throw exc
    }
  }

  private rememberAuthError(login: string, exc: unknown): void {
    if (exc instanceof AuthError && exc.retryAfter > 0) {
      const key = login.trim().toLowerCase()
      const deadline = monotonicSeconds() + exc.retryAfter
      if (deadline > (this.authCooldown.get(key) ?? 0)) {
        this.authCooldown.set(key, deadline)
      }
    }
  }

  private makeApi(hwidValue: string): ExboApi {
    const cfg = this.cfg
    return new ExboApi(
      bootstrapSha1(cfg),
      hwidValue,
      cfg.install_id,
      cfg.endpoint,
      (m) => this.log(m, 'info')
    )
  }

  private prepareAuth(): ExboApi {
    const cfg = this.cfg
    const hwidValue = ensureHwid(cfg)
    this.cfgStore.save()
    return this.makeApi(hwidValue)
  }

  private async buildProfileFromSession(login: string, session: string): Promise<Profile> {
    this.ensureAuthAllowed(login)
    const api = this.prepareAuth()
    const result = await api.silentAuth(login, session)
    if (!ExboApi.isOk(result)) {
      const exc = new AuthError(String(result.type ?? 'UNKNOWN'), result)
      this.rememberAuthError(login, exc)
      this.log(`Не удалось импортировать ${login}: ${exc.message}`, 'warn')
      throw exc
    }
    return newProfile({
      login,
      session: String(result.session || session),
      display_login: String(result.displayLogin || login),
      email_hint: String(result.mailAbbreviation || ''),
      license_accepted: Boolean(result.licenseAccepted ?? true),
      remember_password: false
    })
  }

  private async buildProfileFromPassword(login: string, password: string, remember: boolean): Promise<Profile> {
    this.ensureAuthAllowed(login)
    const api = this.prepareAuth()
    const result = await api.passwordLogin(login, password)
    if (!ExboApi.isOk(result)) {
      const exc = new AuthError(String(result.type ?? 'UNKNOWN'), result)
      this.rememberAuthError(login, exc)
      this.log(`Не удалось войти в ${login}: ${exc.message}`, 'warn')
      throw exc
    }
    const session = String(result.session || '')
    if (!session) {
      throw new ApiError('Сервер не вернул сессию для этого аккаунта')
    }
    return newProfile({
      login,
      session,
      display_login: String(result.displayLogin || login),
      password: remember ? password : '',
      remember_password: Boolean(remember),
      email_hint: String(result.mailAbbreviation || ''),
      license_accepted: Boolean(result.licenseAccepted ?? true)
    })
  }

  private saveProfile(profile: Profile, select = false): void {
    const existing = this.profiles.get(profile.login)
    if (existing) profile.added_at = existing.added_at
    this.profiles.upsert(profile)
    if (select) {
      this.selectedLogin = profile.login
      this.cfgStore.update({ last_profile: profile.login })
      this.cfg = this.cfgStore.config
    }
    const key = profile.login.toLowerCase()
    this.sessionStatus.set(key, true)
    this.lastError.delete(key)
    this.authCooldown.delete(profile.login.trim().toLowerCase())
    this.setStatus(`Аккаунт готов: ${profileName(profile)}`, P.GREEN)
    this.pushSnapshot()
  }

  private selectedProfileOrThrow(): Profile {
    const profile = this.selectedLogin ? this.profiles.get(this.selectedLogin) : undefined
    if (!profile) throw new ApiError('Сначала выберите аккаунт')
    return profile
  }

  private defaultError(exc: unknown): void {
    const text = friendlyError(exc)
    this.log(`Ошибка: ${text}`, 'error')
    this.setStatus(text, P.RED)
  }

  // ------------------------------------------------------------------
  // Session refresh
  // ------------------------------------------------------------------
  async refreshSelected(): Promise<void> {
    if (this.busy) return
    let profile: Profile
    try {
      profile = this.selectedProfileOrThrow()
    } catch (exc) {
      this.defaultError(exc)
      return
    }
    await this.refreshProfile(profile.login)
  }

  async refreshProfile(login: string): Promise<void> {
    if (this.busy) return
    const profile = this.profiles.get(login)
    if (!profile) throw new ApiError('Сначала выберите аккаунт')
    const key = profile.login.toLowerCase()
    // A refresh may be triggered from several places at once (F5 arrives both
    // as a DOM keydown and as a main-process shortcut, plus auto-refresh).
    if (this.checking.has(key)) return
    this.checking.add(key)
    this.setStatus(`Обновляю ${profile.login}…`, P.YELLOW)
    try {
      this.ensureAuthAllowed(profile.login)
      const api = this.prepareAuth()
      const password = profile.remember_password ? profile.password : ''
      const result = await api.authenticate(profile.login, profile.session, password)
      if (!ExboApi.isOk(result)) {
        throw new AuthError(String(result.type ?? 'UNKNOWN'), result)
      }
      const updated = cloneProfile(profile)
      updated.session = String(result.session || updated.session)
      updated.display_login = String(result.displayLogin || updated.display_login || updated.login)
      updated.email_hint = String(result.mailAbbreviation || updated.email_hint)
      updated.license_accepted = Boolean(result.licenseAccepted ?? updated.license_accepted)
      this.checking.delete(key)
      this.profiles.upsert(updated)
      this.sessionStatus.set(key, true)
      this.lastError.delete(key)
      this.authCooldown.delete(key)
      this.pushSnapshot()
      this.log(`Сессия обновлена: ${profileName(updated)}.`, 'ok')
      this.setStatus('Сессия обновлена', P.GREEN)
    } catch (exc) {
      this.checking.delete(key)
      this.rememberAuthError(profile.login, exc)
      this.sessionStatus.set(key, false)
      this.lastError.set(key, friendlyError(exc))
      this.pushSnapshot()
      this.log(`Не удалось обновить сессию ${profile.login}: ${friendlyError(exc)}`, 'error')
      this.setStatus('Не удалось обновить сессию', P.RED)
    }
  }

  private setChecking(key: string, value: boolean): void {
    if (value) this.checking.add(key)
    else this.checking.delete(key)
    this.pushSnapshot()
  }

  private applyAutoRefreshOk(profile: Profile): void {
    const key = profile.login.toLowerCase()
    this.checking.delete(key)
    this.authCooldown.delete(profile.login.trim().toLowerCase())
    this.profiles.upsert(profile)
    this.sessionStatus.set(key, true)
    this.pushSnapshot()
  }

  private applyAutoRefreshFail(key: string, reason: string): void {
    this.checking.delete(key)
    this.sessionStatus.set(key, false)
    this.lastError.set(key, reason)
    this.pushSnapshot()
  }

  private async startAutoRefresh(): Promise<void> {
    const profiles = this.profiles.all()
    if (!profiles.length) return
    let hwidValue: string
    let bootstrap: string
    try {
      hwidValue = ensureHwid(this.cfg)
      this.cfgStore.save()
      bootstrap = bootstrapSha1(this.cfg)
    } catch (exc) {
      this.log(`Проверка сессий пропущена: ${friendlyError(exc)}`, 'warn')
      return
    }
    const cfg = this.cfg
    const api = new ExboApi(bootstrap, hwidValue, cfg.install_id, cfg.endpoint, (m) =>
      this.log(m, 'info')
    )
    for (const profile of profiles) {
      if (this.closing) return
      const key = profile.login.toLowerCase()
      this.setChecking(key, true)
      const left = this.authCooldownLeft(profile.login)
      if (left > 0) {
        const reason = new AuthError('BANNED', { timeLeft: left }).message
        this.applyAutoRefreshFail(key, reason)
        continue
      }
      try {
        const result = await api.silentAuth(profile.login, profile.session)
        if (ExboApi.isOk(result)) {
          const updated = cloneProfile(profile)
          updated.session = String(result.session || updated.session)
          updated.display_login = String(result.displayLogin || updated.display_login)
          updated.email_hint = String(result.mailAbbreviation || updated.email_hint)
          updated.license_accepted = Boolean(result.licenseAccepted ?? updated.license_accepted)
          this.applyAutoRefreshOk(updated)
        } else {
          const exc = new AuthError(String(result.type ?? 'UNKNOWN'), result)
          this.rememberAuthError(profile.login, exc)
          this.applyAutoRefreshFail(key, exc.message)
        }
      } catch (exc) {
        this.applyAutoRefreshFail(key, friendlyError(exc))
      }
      await sleep(250)
    }
  }

  // ------------------------------------------------------------------
  // Play / stop
  // ------------------------------------------------------------------
  async playSelected(): Promise<void> {
    let profile: Profile
    try {
      profile = this.selectedProfileOrThrow()
    } catch (exc) {
      this.defaultError(exc)
      return
    }
    await this.playProfile(profile.login)
  }

  async playProfile(login: string): Promise<void> {
    if (this.busy) return
    const profile = this.profiles.get(login)
    if (!profile) throw new ApiError('Сначала выберите аккаунт')
    if (!this.install || !this.install.isValid()) {
      this.install = detectGame(this.cfg)
    }
    if (!this.install) {
      await this.dialogs.error(
        APP_DISPLAY_NAME,
        'Папка игры STALZONE не найдена.\n\nОткройте «Настройки» и укажите папку, в которой есть bin_ru и assets.'
      )
      return
    }
    const install = this.install
    const running = findGamePids(install.root)
    if (running.length && !this.cfg.allow_multiple_instances) {
      if (this.cfg.confirm_before_close) {
        const ok = await this.dialogs.confirm(
          APP_DISPLAY_NAME,
          'Клиент STALZONE уже запущен. Закрыть его и сменить аккаунт?'
        )
        if (!ok) return
      }
      this.log('Закрываю запущенную игру перед сменой аккаунта…', 'warn')
      await killGameProcesses(install.root)
      this.clearRunningState()
      this.pushSnapshot()
    }

    const steamTarget = await this.resolveSteamTarget(profile)

    this.busy = true
    this.busyAction = 'exbo'
    this.setStatus(`Вхожу как ${profile.login}…`, P.YELLOW)
    this.selectProfileState(profile.login)
    this.log(`Подготавливаю ${profileName(profile)} (${profile.login})…`, 'info')

    try {
      this.ensureAuthAllowed(profile.login)
      if (steamTarget) {
        let steamSwitched = false
        try {
          this.log('Steam: переключаю аккаунт…', 'info')
          await steam.switchAccount(steamTarget, (message) => this.log('Steam: ' + message, 'info'))
          steamSwitched = true
        } catch (exc) {
          this.log(
            `Steam: ${friendlyError(exc)} Запускаю без смены Steam-аккаунта.`,
            'warn'
          )
        }
        if (steamSwitched) void this.updateSteamState()
      }
      const api = this.prepareAuth()
      const cfg = this.cfg
      const password = profile.remember_password ? profile.password : ''
      const result = await api.authenticate(profile.login, profile.session, password)
      if (!ExboApi.isOk(result)) {
        throw new AuthError(String(result.type ?? 'UNKNOWN'), result)
      }
      const updated = cloneProfile(profile)
      updated.session = String(result.session || updated.session)
      updated.display_login = String(result.displayLogin || updated.display_login || updated.login)
      updated.email_hint = String(result.mailAbbreviation || updated.email_hint)
      updated.license_accepted = Boolean(result.licenseAccepted ?? updated.license_accepted)
      updated.last_used = utcNow()

      const token = String(result.token || '')
      if (!token) throw new ApiError('Вход выполнен, но сервер не вернул токен')
      const gameSession = await api.joinGame(token, updated.login)
      const server = await api.getServer(token, updated.login, cfg.server_id)
      const runCommand = server.runCommand
      if (typeof runCommand !== 'string' || !runCommand.trim()) {
        throw new ApiError('Сервер не выдал команду запуска')
      }
      const args = buildLaunchArgs(
        runCommand,
        install.root,
        updated.login,
        gameSession,
        updated.display_login || updated.login,
        cfg.memory_mb
      )
      // Launch phase (mirrors the Python `done` callback).
      this.profiles.upsert(updated)
      const key = updated.login.toLowerCase()
      this.sessionStatus.set(key, true)
      this.lastError.delete(key)
      this.authCooldown.delete(updated.login.trim().toLowerCase())
      this.cfgStore.update({ last_profile: updated.login })
      this.cfg = this.cfgStore.config
      this.log(`Вход выполнен: ${updated.display_login || updated.login}.`, 'ok')
      this.log('Запускаю STALZONE…', 'info')
      this.log('Команда: ' + displayCommand(args), 'info')
      const proc = launchGame(install, args)
      this.runningPid = proc.pid
      this.runningLogin = updated.login
      this.runningViaSteam = false
      this.runningSteamId = ''
      this.steamLaunchDeadline = 0
      this.startMonitor(install)
      this.setStatus(`Запускаю ${profileName(updated)}…`, P.YELLOW)
      this.finishBusy()
    } catch (exc) {
      this.busy = false
      this.busyAction = ''
      this.rememberAuthError(profile.login, exc)
      const key = profile.login.toLowerCase()
      this.sessionStatus.set(key, exc instanceof AuthError ? false : null)
      this.lastError.set(key, friendlyError(exc))
      this.pushSnapshot()
      this.log(`Не удалось запустить игру: ${friendlyError(exc)}`, 'error')
      this.setStatus('Не удалось запустить игру', P.RED)
      if (!(exc instanceof AuthError) && !(exc instanceof NetworkError)) {
        await this.dialogs.error(APP_DISPLAY_NAME, friendlyError(exc))
      }
    }
  }

  /**
   * Launch STALZONE through Steam under a Steam account (not an EXBO
   * account). No EXBO API calls are made: the game is started by Steam and
   * signs in with the Steam account itself.
   */
  async playViaSteam(login: string): Promise<void> {
    if (this.busy) return
    const profile = this.profiles.get(login)
    if (!profile) throw new ApiError('Сначала выберите аккаунт')
    if (!this.install || !this.install.isValid()) {
      this.install = detectGame(this.cfg)
    }
    if (!this.install) {
      await this.dialogs.error(
        APP_DISPLAY_NAME,
        'Папка игры STALZONE не найдена.\n\nОткройте «Настройки» и укажите папку, в которой есть bin_ru и assets.'
      )
      return
    }
    const install = this.install
    const running = findGamePids(install.root)
    if (running.length && !this.cfg.allow_multiple_instances) {
      if (this.cfg.confirm_before_close) {
        const ok = await this.dialogs.confirm(
          APP_DISPLAY_NAME,
          'Клиент STALZONE уже запущен. Закрыть его и запустить через Steam?'
        )
        if (!ok) return
      }
      this.log('Закрываю запущенную игру перед запуском через Steam…', 'warn')
      await killGameProcesses(install.root)
      this.clearRunningState()
      this.pushSnapshot()
    }

    if (!steam.available()) {
      const message =
        'Steam не найден на этом компьютере.\n\nУстановите и запустите Steam, чтобы играть через Steam.'
      this.log('Steam не найден на этом компьютере.', 'warn')
      await this.dialogs.error(APP_DISPLAY_NAME, message)
      return
    }

    let accounts: SteamAccount[]
    let active: SteamAccount | null
    try {
      accounts = await steam.readAccounts()
      active = accounts.length ? await steam.activeAccount(accounts) : null
    } catch (exc) {
      const message = `Не удалось прочитать аккаунты Steam.\n\n${friendlyError(exc)}`
      this.log(`Steam: ${friendlyError(exc)}`, 'warn')
      await this.dialogs.error(APP_DISPLAY_NAME, message)
      return
    }

    let target: SteamAccount | null
    if (profile.steam_id) {
      target = steam.accountById(profile.steam_id, accounts) ?? null
      if (target === null) {
        const message =
          'Привязанный Steam-аккаунт больше не сохранён в Steam. Привяжите его заново или отвяжите в окне «Steam-аккаунты».'
        this.log(`Steam: ${message}`, 'warn')
        await this.dialogs.error(APP_DISPLAY_NAME, message)
        return
      }
    } else {
      target = active
      if (target === null) {
        const message =
          'Steam не запущен или вход в Steam не выполнен.\n\nОткройте «Steam-аккаунты», войдите в Steam или привяжите Steam-аккаунт к профилю.'
        this.log(`Steam: ${message}`, 'warn')
        await this.dialogs.error(APP_DISPLAY_NAME, message)
        return
      }
    }

    const steamRunning = steam.isRunning()
    const sameAccount = active !== null && active.steamid === target.steamid
    let switchId = ''
    if (!steamRunning || !sameAccount) {
      if (steamRunning) {
        const appid = steam.runningAppId()
        const extra = appid
          ? `\n\nЗапущена игра Steam (appid ${appid}); она будет закрыта.`
          : ''
        if (!this.cfg.auto_switch_steam || appid) {
          const ok = await this.dialogs.confirm(
            APP_DISPLAY_NAME,
            `Переключить Steam на аккаунт ${steam.steamAccountLabel(target)}?\n\nSteam будет перезапущен.${extra}`
          )
          if (!ok) {
            this.log('Запуск через Steam отменён: смена Steam-аккаунта отклонена.', 'warn')
            return
          }
        }
      }
      switchId = target.steamid
    }

    this.busy = true
    this.busyAction = 'steam'
    this.busySteamId = target.steamid
    this.setStatus(`Запускаю ${profileName(profile)} через Steam…`, P.YELLOW)
    this.selectProfileState(profile.login)
    this.log(
      `Запускаю STALZONE через Steam: ${profileName(profile)} (${profile.login})…`,
      'info'
    )

    try {
      if (switchId) {
        this.log('Steam: переключаю аккаунт…', 'info')
        await steam.switchAccount(switchId, (message) =>
          this.log('Steam: ' + message, 'info')
        )
      } else {
        this.log(`Steam: используется ${steam.steamAccountLabel(target)}.`, 'info')
      }
      const updated = cloneProfile(profile)
      updated.last_used = utcNow()
      this.profiles.upsert(updated)
      this.cfgStore.update({ last_profile: updated.login })
      this.cfg = this.cfgStore.config
      await steam.launchViaSteam(steam.STALZONE_STEAM_APP_ID, (message) =>
        this.log('Steam: ' + message, 'info')
      )
      this.runningPid = null
      this.runningLogin = updated.login
      this.runningViaSteam = true
      this.runningSteamId = target.steamid
      this.steamLaunchDeadline = Date.now() + STEAM_LAUNCH_GRACE_MS
      this.startMonitor(install)
      this.setStatus(`Запускаю ${profileName(updated)} через Steam…`, P.YELLOW)
      this.log('STALZONE запускается через Steam. Вход EXBO не требуется.', 'ok')
      void this.updateSteamState()
      this.finishBusy()
    } catch (exc) {
      this.busy = false
      this.busyAction = ''
      this.busySteamId = ''
      const message = friendlyError(exc)
      this.pushSnapshot()
      this.log(`Не удалось запустить игру через Steam: ${message}`, 'error')
      this.setStatus('Не удалось запустить игру через Steam', P.RED)
      await this.dialogs.error(APP_DISPLAY_NAME, message)
    }
  }

  /**
   * Launch STALZONE through Steam under a specific saved Steam account.
   * Used by the Steam cards in the accounts sidebar.
   */
  async playSteamAccount(steamid: string): Promise<void> {
    if (this.busy) return
    if (!this.install || !this.install.isValid()) {
      this.install = detectGame(this.cfg)
    }
    if (!this.install) {
      await this.dialogs.error(
        APP_DISPLAY_NAME,
        'Папка игры STALZONE не найдена.\n\nОткройте «Настройки» и укажите папку, в которой есть bin_ru и assets.'
      )
      return
    }
    const install = this.install
    const running = findGamePids(install.root)
    if (running.length && !this.cfg.allow_multiple_instances) {
      if (this.cfg.confirm_before_close) {
        const ok = await this.dialogs.confirm(
          APP_DISPLAY_NAME,
          'Клиент STALZONE уже запущен. Закрыть его и запустить через Steam?'
        )
        if (!ok) return
      }
      this.log('Закрываю запущенную игру перед запуском через Steam…', 'warn')
      await killGameProcesses(install.root)
      this.clearRunningState()
      this.pushSnapshot()
    }

    if (!steam.available()) {
      const message =
        'Steam не найден на этом компьютере.\n\nУстановите и запустите Steam, чтобы играть через Steam.'
      this.log('Steam не найден на этом компьютере.', 'warn')
      await this.dialogs.error(APP_DISPLAY_NAME, message)
      return
    }

    let accounts: SteamAccount[]
    let active: SteamAccount | null
    try {
      accounts = await steam.readAccounts()
      active = accounts.length ? await steam.activeAccount(accounts) : null
    } catch (exc) {
      const message = `Не удалось прочитать аккаунты Steam.\n\n${friendlyError(exc)}`
      this.log(`Steam: ${friendlyError(exc)}`, 'warn')
      await this.dialogs.error(APP_DISPLAY_NAME, message)
      return
    }

    const target = steam.accountById(steamid, accounts) ?? null
    if (target === null) {
      const message = 'Этот Steam-аккаунт больше не сохранён в Steam.'
      this.log(`Steam: ${message}`, 'warn')
      await this.dialogs.error(APP_DISPLAY_NAME, message)
      return
    }

    const steamRunning = steam.isRunning()
    const sameAccount = active !== null && active.steamid === target.steamid
    let switchId = ''
    if (!steamRunning || !sameAccount) {
      if (steamRunning) {
        const appid = steam.runningAppId()
        const extra = appid
          ? `\n\nЗапущена игра Steam (appid ${appid}); она будет закрыта.`
          : ''
        if (!this.cfg.auto_switch_steam || appid) {
          const ok = await this.dialogs.confirm(
            APP_DISPLAY_NAME,
            `Переключить Steam на аккаунт ${steam.steamAccountLabel(target)}?\n\nSteam будет перезапущен.${extra}`
          )
          if (!ok) {
            this.log('Запуск через Steam отменён: смена Steam-аккаунта отклонена.', 'warn')
            return
          }
        }
      }
      switchId = target.steamid
    }

    const bound = this.profiles.all().find((profile) => profile.steam_id === target.steamid) ?? null
    this.busy = true
    this.busyAction = 'steam'
    this.busySteamId = target.steamid
    this.setStatus(
      `Запускаю ${steam.steamAccountDisplayName(target)} через Steam…`,
      P.YELLOW
    )
    this.log(
      `Запускаю STALZONE через Steam под Steam-аккаунтом ${steam.steamAccountLabel(target)}…`,
      'info'
    )

    try {
      if (switchId) {
        this.log('Steam: переключаю аккаунт…', 'info')
        await steam.switchAccount(switchId, (message) =>
          this.log('Steam: ' + message, 'info')
        )
      } else {
        this.log(`Steam: используется ${steam.steamAccountLabel(target)}.`, 'info')
      }
      if (bound) {
        const updated = cloneProfile(bound)
        updated.last_used = utcNow()
        this.profiles.upsert(updated)
        this.cfgStore.update({ last_profile: updated.login })
        this.cfg = this.cfgStore.config
      }
      await steam.launchViaSteam(steam.STALZONE_STEAM_APP_ID, (message) =>
        this.log('Steam: ' + message, 'info')
      )
      this.runningPid = null
      this.runningLogin = bound ? bound.login : ''
      this.runningViaSteam = true
      this.runningSteamId = target.steamid
      this.steamLaunchDeadline = Date.now() + STEAM_LAUNCH_GRACE_MS
      this.startMonitor(install)
      this.setStatus(
        bound
          ? `Запускаю ${profileName(bound)} через Steam…`
          : `Запускаю ${steam.steamAccountDisplayName(target)} через Steam…`,
        P.YELLOW
      )
      this.log('STALZONE запускается через Steam. Вход EXBO не требуется.', 'ok')
      void this.updateSteamState()
      this.finishBusy()
    } catch (exc) {
      this.busy = false
      this.busyAction = ''
      this.busySteamId = ''
      const message = friendlyError(exc)
      this.pushSnapshot()
      this.log(`Не удалось запустить игру через Steam: ${message}`, 'error')
      this.setStatus('Не удалось запустить игру через Steam', P.RED)
      await this.dialogs.error(APP_DISPLAY_NAME, message)
    }
  }

  private finishBusy(): void {
    this.busy = false
    this.busyAction = ''
    this.busySteamId = ''
    this.pushSnapshot()
  }

  private clearRunningState(): void {
    this.runningPid = null
    this.runningLogin = ''
    this.runningViaSteam = false
    this.runningSteamId = ''
    this.steamLaunchDeadline = 0
  }

  private async resolveSteamTarget(profile: Profile): Promise<string> {
    if (!profile.steam_id) return ''
    if (!steam.available()) {
      this.log('Steam не установлен; пропускаю смену Steam-аккаунта.', 'warn')
      return ''
    }
    let accounts: SteamAccount[]
    let target: SteamAccount | null
    let running: boolean
    let active: SteamAccount | null
    try {
      accounts = await steam.readAccounts()
      target = steam.accountById(profile.steam_id, accounts) ?? null
      running = steam.isRunning()
      active = accounts.length ? await steam.activeAccount(accounts) : null
    } catch (exc) {
      this.log(`Steam: ${friendlyError(exc)}`, 'warn')
      return ''
    }
    if (target === null) {
      this.log('Steam: привязанный аккаунт больше не сохранён в Steam.', 'warn')
      return ''
    }
    if (running && active !== null && active.steamid === target.steamid) return ''
    if (running) {
      const appid = steam.runningAppId()
      const extra = appid
        ? `\n\nЗапущена игра Steam (appid ${appid}); она будет закрыта.`
        : ''
      if (!this.cfg.auto_switch_steam || appid) {
        const ok = await this.dialogs.confirm(
          APP_DISPLAY_NAME,
          `Переключить Steam на аккаунт ${steam.steamAccountLabel(target)}?\n\nSteam будет перезапущен.${extra}`
        )
        if (!ok) {
          this.log('Смена Steam-аккаунта отменена; запускаю без неё.', 'warn')
          return ''
        }
      }
    }
    return target.steamid
  }

  private startMonitor(install: GameInstall): void {
    if (this.monitorAbort) this.monitorAbort.abort()
    const controller = new AbortController()
    this.monitorAbort = controller
    const onLine = (line: string): void => {
      if (INTERESTING_LOG.test(line)) this.log('[client] ' + line, 'info')
      const low = line.toLowerCase()
      if (low.includes('configured user:')) {
        const user = line.split(':').slice(1).join(':').trim()
        this.setStatus('Игра вошла как ' + user, P.GREEN)
      }
      if (low.includes('distributor:')) this.log('[client] ' + line, 'ok')
    }
    void monitorClientLog(install.root, onLine, controller.signal, 100)
      .then(() => {
        if (!controller.signal.aborted && !this.closing) {
          this.log('Мониторинг клиента завершён.', 'info')
        }
      })
      .catch(() => undefined)
  }

  async stopGame(): Promise<void> {
    if (!this.install) return
    const pids = await killGameProcesses(this.install.root)
    if (pids.length) {
      this.log(`Остановлены процессы игры: ${pids.join(', ')}.`, 'warn')
    } else {
      this.log('Запущенный процесс STALZONE не найден.', 'info')
    }
    this.clearRunningState()
    if (this.monitorAbort) {
      this.monitorAbort.abort()
      this.monitorAbort = null
    }
    this.pushSnapshot()
    this.setStatus('Игра остановлена', P.MUTED)
  }

  // ------------------------------------------------------------------
  // Running game poll
  // ------------------------------------------------------------------
  private pollRunningGame(): void {
    if (this.closing) return
    try {
      if (this.install) {
        const pids = findGamePids(this.install.root)
        if (pids.length) {
          if (!this.runningPid) {
            this.runningPid = pids[0]
            this.steamLaunchDeadline = 0
            this.log(`STALZONE запущен (PID ${pids[0]}).`, 'ok')
            const who = this.runningLogin ? ` (${this.runningLogin})` : ''
            this.setStatus(
              this.runningViaSteam
                ? `Игра запущена через Steam${who}`
                : `Игра запущена${this.runningLogin ? ' под ' + this.runningLogin : ''}`,
              P.GREEN
            )
          }
        } else if (this.runningPid) {
          const was = this.runningLogin
          this.clearRunningState()
          this.log(`STALZONE закрыт${was ? ' (был ' + was + ')' : ''}.`, 'info')
          this.setStatus('Игра закрыта', P.MUTED)
        } else if (
          this.runningViaSteam &&
          this.steamLaunchDeadline > 0 &&
          Date.now() > this.steamLaunchDeadline
        ) {
          const was = this.runningLogin
          this.clearRunningState()
          this.log(
            `STALZONE не появился после запуска через Steam${was ? ' (' + was + ')' : ''}.`,
            'warn'
          )
          this.setStatus('Игра не запустилась через Steam', P.RED)
        }
      }
    } catch {
      // process poll failed; try again later
    }
    this.pollTimer = setTimeout(() => this.pollRunningGame(), 3000)
  }

  // ------------------------------------------------------------------
  // Selection
  // ------------------------------------------------------------------
  private selectProfileState(login: string): void {
    this.selectedLogin = login
    this.cfg.last_profile = login
    try {
      this.cfgStore.save()
    } catch {
      // ignore save errors
    }
    this.pushSnapshot()
  }

  selectProfile(login: string): void {
    this.selectProfileState(login)
  }

  // ------------------------------------------------------------------
  // Emission watcher
  // ------------------------------------------------------------------
  private startEmissionWatch(): void {
    this.emissionWaiter = new Waiter()
    void this.emissionLoop()
  }

  private async emissionLoop(): Promise<void> {
    let failures = 0
    const waiter = this.emissionWaiter as Waiter
    while (!this.closing && !waiter['stopped']) {
      const { enabled, token, region } = this.emissionRequestSettings()
      const generation = this.emissionGeneration
      if (!enabled || !token) {
        await waiter.wait(1000)
        continue
      }
      let delay = EMISSION_POLL_SECONDS * 1000
      const started = Date.now()
      try {
        const data = await fetchEmission(token, region)
        failures = 0
        this.applyEmissionData(generation, data)
      } catch (exc) {
        failures += 1
        const message =
          (exc instanceof Error ? exc.message : '') ||
          (exc instanceof Error ? exc.name : '') ||
          'Error'
        this.applyEmissionError(generation, message)
        delay = Math.min(60, 10 * failures) * 1000
      }
      const elapsed = Date.now() - started
      if (this.closing) break
      await waiter.wait(Math.max(1000, delay - elapsed))
    }
  }

  private applyEmissionData(generation: number, data: EmissionData): void {
    if (this.closing || generation !== this.emissionGeneration) return
    const hadError = Boolean(this.emissionError)
    this.emissionData = data
    this.emissionError = ''
    if (hadError) {
      this.emissionErrorLogged = ''
      this.log('Связь с API STALZONE восстановлена.', 'info')
    }

    const nowDt = data.now()
    const first = !this.emissionFirstDone
    const oldStart = this.emissionSeenStart
    const newStart = data.currentStart

    if (first && data.previousStart && data.previousEnd) {
      if (data.previousEnd.getTime() >= data.previousStart.getTime()) {
        this.emissionLocalRecent = [data.previousStart, data.previousEnd]
      }
    }

    if (newStart !== null) {
      if (oldStart === null || newStart.getTime() !== oldStart.getTime()) {
        const elapsed = Math.max(0, diffSeconds(nowDt, newStart))
        const when = formatLocal(newStart, { reference: nowDt })
        if (first) {
          this.log(
            `⚡ Выброс уже идёт: начался в ${when}, идёт ${fmtDuration(elapsed)}.`,
            'warn'
          )
          this.notifyEmission(
            '⚡ Выброс уже идёт',
            `Выброс начался в ${when} и идёт уже ${fmtDuration(elapsed)}.`
          )
        } else {
          this.log(`⚡ Выброс начался в ${when}!`, 'warn')
          this.notifyEmission(
            '⚡ Выброс в STALZONE',
            `Начался выброс в ${when}. Успейте укрыться!`
          )
        }
      }
    } else if (oldStart !== null) {
      const apiHasEnd =
        data.previousStart !== null &&
        data.previousStart.getTime() === oldStart.getTime() &&
        data.previousEnd !== null &&
        data.previousEnd.getTime() >= oldStart.getTime()
      let endTime = apiHasEnd ? (data.previousEnd as Date) : nowDt
      if (endTime.getTime() < oldStart.getTime()) endTime = nowDt
      const duration = Math.max(0, diffSeconds(endTime, oldStart))
      this.emissionLocalRecent = [oldStart, endTime]
      this.log(`Выброс закончился: длился ${fmtDuration(duration)}.`, 'ok')
      this.notifyEmission(
        'Выброс закончился',
        `Длился ${fmtDuration(duration)}. Можно выходить из укрытия.`,
        true
      )
    } else if (first) {
      const [effectiveStart, effectiveEnd] = this.effectivePrevious(data)
      if (effectiveEnd !== null) {
        const ago = Math.max(0, diffSeconds(nowDt, effectiveEnd))
        this.log(`Выброс: сейчас тишина, последний закончился ${fmtAgo(ago)}.`, 'info')
      } else if (effectiveStart !== null) {
        this.log(
          'Выброс: сейчас тишина, прошлый выброс ещё не завершён по данным API.',
          'info'
        )
      } else {
        this.log('Выброс: сейчас тишина, прошлых выбросов в API нет.', 'info')
      }
    } else {
      const recent = this.emissionLocalRecent
      const [effectiveStart, effectiveEnd] = this.effectivePrevious(data)
      if (
        effectiveStart !== null &&
        effectiveEnd !== null &&
        (recent === null || effectiveStart.getTime() !== recent[0].getTime()) &&
        (recent === null || effectiveEnd.getTime() > recent[1].getTime())
      ) {
        // A whole emission started and ended between two polls.
        const duration = Math.max(0, diffSeconds(effectiveEnd, effectiveStart))
        this.emissionLocalRecent = [effectiveStart, effectiveEnd]
        const suffix = ` Длился ${fmtDuration(duration)}.`
        this.log(`Выброс прошёл между опросами.${suffix}`, 'warn')
        this.notifyEmission(
          'Выброс закончился',
          `Выброс прошёл, пока лаунчер не опрашивал API.${suffix}`,
          false
        )
      } else if (effectiveStart !== null && effectiveEnd !== null) {
        // API caught up with the emission we already saw end.
        this.emissionLocalRecent = [effectiveStart, effectiveEnd]
      }
    }

    this.emissionSeenStart = newStart
    this.emissionFirstDone = true
    this.pushSnapshot()
  }

  private applyEmissionError(generation: number, message: string): void {
    if (this.closing || generation !== this.emissionGeneration) return
    this.emissionError = message
    if (message !== this.emissionErrorLogged) {
      this.emissionErrorLogged = message
      this.log(`Статус выброса недоступен: ${message}`, 'warn')
    }
    this.pushSnapshot()
  }

  private notifyEmission(title: string, message: string, sound = true): void {
    if (!this.cfg.emission_notify) return
    void toast(title, message, { sound }).catch(() => false)
  }

  private onEmissionSettingsChanged(): void {
    this.emissionGeneration += 1
    this.emissionData = null
    this.emissionError = ''
    this.emissionErrorLogged = ''
    this.emissionSeenStart = null
    this.emissionLocalRecent = null
    this.emissionFirstDone = false
    this.emissionWaiter?.wake()
    this.pushSnapshot()
  }

  refreshEmission(): { openSettings: boolean } {
    const { enabled, token } = this.emissionRequestSettings()
    if (!enabled || !token) return { openSettings: true }
    this.emissionWaiter?.wake()
    return { openSettings: false }
  }

  // ------------------------------------------------------------------
  // Snowstorm watcher
  // ------------------------------------------------------------------
  private startStormWatch(): void {
    this.stormWaiter = new Waiter()
    void this.stormLoop()
  }

  private async stormLoop(): Promise<void> {
    let failures = 0
    const waiter = this.stormWaiter as Waiter
    while (!this.closing) {
      const { enabled, region } = this.stormRequestSettings()
      const generation = this.stormGeneration
      if (!enabled) {
        await waiter.wait(1000)
        continue
      }
      let delay = STORM_POLL_SECONDS * 1000
      const started = Date.now()
      try {
        const data = await fetchStorm(region)
        failures = 0
        this.applyStormData(generation, data)
      } catch (exc) {
        failures += 1
        const message =
          (exc instanceof Error ? exc.message : '') ||
          (exc instanceof Error ? exc.name : '') ||
          'Error'
        this.applyStormError(generation, message)
        delay = Math.min(STORM_POLL_SECONDS, 300 * failures) * 1000
      }
      const elapsed = Date.now() - started
      if (this.closing) break
      await waiter.wait(Math.max(1000, delay - elapsed))
    }
  }

  private noteStormExpiry(): void {
    const data = this.stormData
    if (data === null || !data.hasData) return
    if (!stormExpired(data, data.now())) return
    const end = stormActiveEnd(data)
    if (end === null) return
    const start = data.startedAt
    if (this.stormLocalEnd === null || end.getTime() > this.stormLocalEnd[0].getTime()) {
      this.stormLocalEnd = [end, start]
    }
    if (this.stormSeenEnd === null || end.getTime() > this.stormSeenEnd.getTime()) {
      this.stormSeenEnd = end
    }
  }

  private applyStormData(generation: number, data: StormData): void {
    if (this.closing || generation !== this.stormGeneration) return
    const hadError = Boolean(this.stormError)
    this.stormData = data
    this.stormError = ''
    if (hadError) {
      this.stormErrorLogged = ''
      this.log('Связь с трекером снежной бури восстановлена.', 'info')
    }

    if (data.hasData) {
      const nowDt = data.now()
      const phase = data.phase
      const first = !this.stormFirstDone
      const prev = this.stormPhase
      const started = data.startedAt
      if (first) {
        const displayPhase = stormDisplayPhase(data, nowDt)
        if (data.lastEndedAt !== null) this.stormSeenEnd = data.lastEndedAt
        if (displayPhase !== null && STORM_PHASES.includes(displayPhase)) {
          const start = started || data.lastStartedAt || nowDt
          this.stormSeenStart = start
          const elapsed = Math.max(0, diffSeconds(nowDt, start))
          const when = formatLocal(start, { reference: nowDt })
          this.log(
            '❄ Снежная буря уже идёт: началась в ' +
              `${when}, идёт ${fmtDuration(elapsed)}.`,
            'warn'
          )
        } else if (phase !== null && STORM_PHASES.includes(phase)) {
          // Cached active phase whose expected end is already past.
          const end = stormActiveEnd(data) || nowDt
          const start = started || data.lastStartedAt
          if (start !== null) {
            this.stormSeenStart = start
            this.stormLocalEnd = [end, start]
          }
          if (this.stormSeenEnd === null || end.getTime() > this.stormSeenEnd.getTime()) {
            this.stormSeenEnd = end
          }
          const duration = stormDuration(start, end)
          if (duration !== null) {
            this.log(
              '❄ Снежная буря закончилась: длилась ' + `${fmtDuration(duration)}.`,
              'ok'
            )
          } else {
            this.log('❄ Снежная буря закончилась.', 'ok')
          }
        } else if (data.forecastAt !== null && data.forecastAt.getTime() > nowDt.getTime()) {
          const left = diffSeconds(data.forecastAt, nowDt)
          this.log(
            '❄ Снежная буря: сейчас тишина, следующая ожидается в ' +
              `${formatLocal(data.forecastAt, { reference: nowDt })} ` +
              `(через ${fmtDuration(left)}).`,
            'info'
          )
        } else if (data.lastEndedAt !== null) {
          const ago = Math.max(0, diffSeconds(nowDt, data.lastEndedAt))
          this.log(
            '❄ Снежная буря: сейчас тишина, последняя закончилась ' + `${fmtAgo(ago)}.`,
            'info'
          )
        } else {
          this.log('❄ Снежная буря: сейчас тишина, прошлых бурь трекер не знает.', 'info')
        }
      } else if (phase === null) {
        if (prev !== null && STORM_PHASES.includes(prev)) {
          this.finishStorm(data, nowDt, started)
        } else {
          this.detectStormBetweenPolls(data)
        }
      } else if (phase === prev) {
        // no transition
      } else if (phase === PHASE_PREPARATION) {
        const start = started || nowDt
        this.stormSeenStart = start
        const left = Math.max(0, Math.round(20 - diffSeconds(nowDt, start)))
        const tail = left > 0 ? `через ${left} с` : 'вот-вот'
        this.log(`❄ Приближается снежная буря: начнётся ${tail}.`, 'warn')
        this.notifyStorm(
          '❄ Приближается снежная буря',
          `Метель начнётся ${tail}. Успейте укрыться!`
        )
      } else if (phase === PHASE_ACTIVE) {
        const start = started || nowDt
        this.stormSeenStart = start
        this.log(
          '❄ Снежная буря началась: метель усиливается, продлится ~30 мин.',
          'warn'
        )
        if (prev !== PHASE_PREPARATION) {
          this.notifyStorm(
            '❄ Снежная буря началась',
            'Метель усиливается. Продлится около 30 минут — берегитесь холода!'
          )
        }
      } else if (phase === PHASE_ENDING) {
        const endIn =
          data.expectedEndAt !== null ? Math.max(0, diffSeconds(data.expectedEndAt, nowDt)) : 20
        const tail = endIn >= 1 ? `через ${Math.max(1, Math.round(endIn))} с` : 'вот-вот'
        this.log(`❄ Снежная буря стихает: закончится ${tail}.`, 'warn')
        if (prev === null) {
          this.notifyStorm('❄ Снежная буря стихает', `Метель закончится ${tail}.`)
        }
      }
      this.stormPhase = phase
      if (phase !== null && STORM_PHASES.includes(phase) && started !== null) {
        this.stormSeenStart = started
      }
      this.stormFirstDone = true
    }
    this.pushSnapshot()
  }

  private finishStorm(data: StormData, nowDt: Date, started: Date | null): void {
    let start: Date | null =
      started ||
      this.stormSeenStart ||
      (stormDuration(data.lastStartedAt, data.lastEndedAt) !== null ? data.lastStartedAt : null)
    let endTime: Date | null = data.lastEndedAt
    const local = this.stormLocalEnd
    if (
      local !== null &&
      local[0].getTime() <= nowDt.getTime() &&
      (endTime === null || local[0].getTime() > endTime.getTime())
    ) {
      endTime = local[0]
      if (start === null) start = local[1]
    }
    const tenMinAgo = nowDt.getTime() - 10 * 60 * 1000
    if (
      endTime === null ||
      (start !== null && endTime.getTime() < start.getTime()) ||
      endTime.getTime() < tenMinAgo
    ) {
      endTime = nowDt
    }
    if (start === null && data.lastEndedAt !== null) endTime = data.lastEndedAt
    if (start !== null && endTime.getTime() < start.getTime()) endTime = nowDt
    let duration: number | null = start !== null ? Math.max(0, diffSeconds(endTime, start)) : null
    if (duration !== null && duration > 45 * 60) duration = null
    this.stormLocalEnd = [endTime, start]
    if (this.stormSeenEnd === null || endTime.getTime() > this.stormSeenEnd.getTime()) {
      this.stormSeenEnd = endTime
    }
    if (duration !== null) {
      this.log('❄ Снежная буря закончилась: длилась ' + `${fmtDuration(duration)}.`, 'ok')
      this.notifyStorm(
        '❄ Снежная буря закончилась',
        `Метель стихла. Длилась ${fmtDuration(duration)}.`
      )
    } else {
      this.log('❄ Снежная буря закончилась.', 'ok')
      this.notifyStorm('❄ Снежная буря закончилась', 'Метель стихла.')
    }
  }

  private detectStormBetweenPolls(data: StormData): void {
    const lastEnd = data.lastEndedAt
    if (lastEnd === null) return
    if (this.stormSeenEnd === null) {
      this.stormSeenEnd = lastEnd
      return
    }
    if (diffSeconds(lastEnd, this.stormSeenEnd) > 90) {
      const start = data.lastStartedAt
      const duration = stormDuration(start, lastEnd)
      this.stormLocalEnd = [lastEnd, start]
      const suffix = duration !== null ? ` Длилась ${fmtDuration(duration)}.` : ''
      this.log(`❄ Снежная буря прошла между опросами.${suffix}`, 'warn')
      this.notifyStorm(
        '❄ Снежная буря закончилась',
        `Буря прошла, пока лаунчер не опрашивал трекер.${suffix}`,
        false
      )
      this.stormSeenEnd = lastEnd
    } else if (lastEnd.getTime() > this.stormSeenEnd.getTime()) {
      this.stormSeenEnd = lastEnd
    }
  }

  private applyStormError(generation: number, message: string): void {
    if (this.closing || generation !== this.stormGeneration) return
    this.stormError = message
    if (message !== this.stormErrorLogged) {
      this.stormErrorLogged = message
      this.log(`Статус снежной бури недоступен: ${message}`, 'warn')
    }
    this.pushSnapshot()
  }

  private notifyStorm(title: string, message: string, sound = true): void {
    if (!this.cfg.storm_notify) return
    void toast(title, message, { sound }).catch(() => false)
  }

  private onStormSettingsChanged(): void {
    this.stormGeneration += 1
    this.stormData = null
    this.stormError = ''
    this.stormErrorLogged = ''
    this.stormPhase = null
    this.stormFirstDone = false
    this.stormSeenEnd = null
    this.stormSeenStart = null
    this.stormLocalEnd = null
    this.stormWaiter?.wake()
    this.pushSnapshot()
  }

  refreshStorm(): { openSettings: boolean } {
    const { enabled } = this.stormRequestSettings()
    if (!enabled) return { openSettings: true }
    this.stormWaiter?.wake()
    return { openSettings: false }
  }

  // ------------------------------------------------------------------
  // STALZONE profile (official eapi.stalzone.net API)
  // ------------------------------------------------------------------
  private stalzoneSettings(): { token: string; region: string } {
    const cfg = this.cfg
    return {
      token: this.stalzoneToken(),
      region: String(cfg.emission_region || 'ru').trim().toLowerCase() || 'ru'
    }
  }

  private requireStalzoneToken(token: string): string {
    if (!token) {
      throw new StalzoneError('Не указан токен API STALZONE. Укажите его в настройках.', {
        code: 'token'
      })
    }
    return token
  }

  private mergeClanInfo(base: CharacterClanView, info: StalzoneClanInfo): CharacterClanView {
    return {
      ...base,
      id: info.id || base.id,
      name: info.name || base.name,
      tag: info.tag || base.tag,
      level: info.level ?? base.level,
      levelPoints: info.levelPoints ?? base.levelPoints,
      registrationTime: info.registrationTime || base.registrationTime,
      alliance: info.alliance || base.alliance,
      description: info.description || base.description,
      leader: info.leader || base.leader,
      memberCount: info.memberCount ?? base.memberCount
    }
  }

  async getStalzoneCharacters(): Promise<StalzoneCharactersResult> {
    const { token, region } = this.stalzoneSettings()
    this.requireStalzoneToken(token)
    try {
      const characters = await fetchCharacters(token, region)
      return { region, characters }
    } catch (exc) {
      this.log(`Не удалось загрузить список персонажей STALZONE: ${friendlyError(exc)}`, 'warn')
      throw exc
    }
  }

  async getStalzoneProfile(query: string): Promise<CharacterProfileView> {
    const cleaned = String(query || '').trim()
    if (!cleaned) {
      throw new StalzoneError('Укажите имя персонажа или UUID.', { code: 'bad-request' })
    }
    const { token, region } = this.stalzoneSettings()
    this.requireStalzoneToken(token)

    const uuidQuery = isUuidLike(cleaned)
    let resolvedUuid = ''
    if (!uuidQuery) {
      // /characters uses UserAuth and gives the UUID of the user's own
      // characters; by-uuid lookup works more reliably than by-name.
      try {
        const characters = await fetchCharacters(token, region)
        const needle = cleaned.toLowerCase()
        const match = characters.find(
          (item) =>
            item.name.toLowerCase() === needle ||
            item.uuid.toLowerCase() === needle ||
            item.id.toLowerCase() === needle
        )
        resolvedUuid = (() => {
          const candidate = match?.uuid || match?.id || ''
          return isUuidLike(candidate) ? candidate : ''
        })()
      } catch {
        // The list endpoint needs a UserAuth token; fall back to by-name.
      }
    }

    let profile: CharacterProfileView
    try {
      if (uuidQuery) {
        profile = await fetchCharacterProfile(token, region, { uuid: cleaned })
      } else if (resolvedUuid) {
        try {
          profile = await fetchCharacterProfile(token, region, { uuid: resolvedUuid })
        } catch (exc) {
          if (exc instanceof StalzoneError && (exc.code === 'not-found' || exc.code === 'empty')) {
            profile = await fetchCharacterProfile(token, region, { name: cleaned })
          } else {
            throw exc
          }
        }
      } else {
        profile = await fetchCharacterProfile(token, region, { name: cleaned })
      }
    } catch (exc) {
      this.log(`Не удалось загрузить профиль STALZONE: ${friendlyError(exc)}`, 'warn')
      throw exc
    }

    const warnings: string[] = []
    if (profile.clan) {
      let clan: CharacterClanView = { ...profile.clan }
      if (clan.id) {
        try {
          const info = await fetchClanInfo(token, region, clan.id)
          clan = this.mergeClanInfo(clan, info)
        } catch (exc) {
          warnings.push(`Не удалось обновить данные клана: ${friendlyError(exc)}`)
        }
        try {
          const members = await fetchClanMembers(token, region, clan.id)
          clan.members = members
            .slice()
            .sort(
              (a, b) =>
                clanMemberRankOrder(a.rank) - clanMemberRankOrder(b.rank) ||
                a.name.localeCompare(b.name, 'ru')
            )
          clan.membersLoaded = true
          clan.membersError = ''
        } catch (exc) {
          clan.membersError = friendlyError(exc)
          warnings.push(`Список участников клана недоступен: ${clan.membersError}`)
        }
      }
      profile = { ...profile, clan }
    }
    profile = { ...profile, warnings }
    this.log(
      `Профиль STALZONE загружен: ${profile.username || 'персонаж'} (${region.toUpperCase()}).`,
      'ok'
    )
    return profile
  }

  // ------------------------------------------------------------------
  // Account dialogs
  // ------------------------------------------------------------------
  getCurrentExboInfo(): CurrentExboInfo {
    try {
      const { login, session } = readCurrentExboAccount()
      const short = session.length > 16 ? session.slice(0, 8) + '…' + session.slice(-6) : session
      return {
        ok: true,
        login,
        sessionShort: short,
        exists: Boolean(this.profiles.get(login))
      }
    } catch (exc) {
      return { ok: false, error: friendlyError(exc) }
    }
  }

  private async steamAccountForBinding(steamId: string | undefined): Promise<SteamAccount | null> {
    if (!steamId) return null
    if (!steam.available()) return null
    try {
      const accounts = await steam.readAccounts()
      return steam.accountById(steamId, accounts) ?? null
    } catch {
      return null
    }
  }

  private async applySteamBinding(profile: Profile, steamId: string | undefined): Promise<void> {
    const account = await this.steamAccountForBinding(steamId)
    if (account !== null) {
      profile.steam_id = account.steamid
      profile.steam_account = account.account_name
      profile.steam_persona = account.persona_name
    }
  }

  async addAccountWithPassword(input: AddPasswordInput): Promise<void> {
    const login = input.login.trim()
    const password = input.password
    if (!login || !password) throw new Error('Введите логин и пароль.')
    const profile = await this.buildProfileFromPassword(login, password, Boolean(input.remember))
    await this.applySteamBinding(profile, input.steamId)
    this.saveProfile(profile, true)
    this.log(`Добавлен ${profileName(profile)} (${profile.login}).`, 'ok')
  }

  async addAccountWithSession(input: AddSessionInput): Promise<void> {
    const login = input.login.trim()
    const session = input.session.trim()
    if (!login || !session) throw new Error('Введите логин и сессию.')
    const profile = await this.buildProfileFromSession(login, session)
    await this.applySteamBinding(profile, input.steamId)
    this.saveProfile(profile, true)
    this.log(`Добавлен ${profileName(profile)} (${profile.login}).`, 'ok')
  }

  async addCurrentAccount(steamId?: string): Promise<void> {
    const { login, session } = readCurrentExboAccount()
    const profile = await this.buildProfileFromSession(login, session)
    await this.applySteamBinding(profile, steamId)
    this.saveProfile(profile, true)
    this.log(`Добавлен ${profileName(profile)} (${profile.login}).`, 'ok')
  }

  async editProfile(input: EditProfileInput): Promise<void> {
    const profile = this.profiles.get(input.login)
    if (!profile) throw new Error('Аккаунт не найден.')
    const password = input.password
    const remember = Boolean(input.remember)
    const updated = cloneProfile(profile)

    // Steam binding
    if (!input.steamId) {
      updated.steam_id = ''
      updated.steam_account = ''
      updated.steam_persona = ''
    } else if (input.steamId === profile.steam_id) {
      // unchanged
    } else {
      const account = await this.steamAccountForBinding(input.steamId)
      if (account !== null) {
        updated.steam_id = account.steamid
        updated.steam_account = account.account_name
        updated.steam_persona = account.persona_name
      } else {
        updated.steam_id = input.steamId
        updated.steam_account = ''
        updated.steam_persona = ''
      }
    }

    if (password) {
      updated.password = password
      updated.remember_password = true
    } else if (!remember) {
      updated.password = ''
      updated.remember_password = false
    } else {
      updated.remember_password = true
      if (!updated.password) {
        throw new Error('Введите пароль, чтобы включить «Запомнить пароль».')
      }
    }

    this.profiles.upsert(updated)
    this.log('Настройки аккаунта сохранены.', 'ok')
    this.pushSnapshot()
  }

  async removeProfile(login: string): Promise<boolean> {
    const profile = this.profiles.get(login)
    if (!profile) return false
    const ok = await this.dialogs.confirm(
      APP_DISPLAY_NAME,
      `Удалить ${profile.login} из ExboSwitch?\n\nСам аккаунт EXBO не удаляется.`
    )
    if (!ok) return false
    this.profiles.remove(profile.login)
    const key = profile.login.toLowerCase()
    this.sessionStatus.delete(key)
    this.lastError.delete(key)
    if (this.selectedLogin.toLowerCase() === key) this.selectedLogin = ''
    this.pushSnapshot()
    this.log(`Удалён ${profile.login}.`, 'warn')
    return true
  }

  // ------------------------------------------------------------------
  // Steam dialogs
  // ------------------------------------------------------------------
  async getSteamChoices(profileLogin?: string): Promise<SteamChoice[]> {
    const choices: SteamChoice[] = [{ value: '', label: 'Не привязывать Steam-аккаунт', account: null }]
    const profile = profileLogin ? this.profiles.get(profileLogin) : undefined
    if (!steam.available()) return choices
    let accounts: SteamAccount[]
    try {
      accounts = steam.sortedAccounts(await steam.readAccounts())
    } catch {
      return choices
    }
    const seenLabels = new Set<string>()
    let boundSeen = false
    for (const account of accounts) {
      let label = steam.steamAccountLabel(account)
      if (seenLabels.has(label)) label = `${label} · ${account.steamid.slice(-4)}`
      seenLabels.add(label)
      if (profile && profile.steam_id === account.steamid) boundSeen = true
      choices.push({ value: label, label, account })
    }
    if (profile && profile.steam_id && !boundSeen) {
      const label = `${profile.steam_persona || profile.steam_account || profile.steam_id} (не сохранён)`
      choices.push({
        value: label,
        label,
        account: {
          steamid: profile.steam_id,
          account_name: profile.steam_account,
          persona_name: profile.steam_persona,
          auto_login: false,
          most_recent: false,
          timestamp: 0,
          remember_password: false
        }
      })
    }
    return choices
  }

  async getSteamDialogState(): Promise<SteamDialogState> {
    const state = await this.readSteamState()
    this.steamState = state
    this.pushSnapshot()
    return state
  }

  async steamSwitch(steamid: string): Promise<void> {
    const accounts = await steam.readAccounts()
    const account = steam.accountById(steamid, accounts)
    const label = account ? steam.steamAccountLabel(account) : steamid
    await steam.switchAccount(steamid, (message) => this.log('Steam: ' + message, 'info'))
    this.log(`Steam: переключён на ${label}.`, 'ok')
    await this.updateSteamState()
  }

  async steamPrepareLogin(): Promise<void> {
    await steam.prepareLogin((message) => this.log('Steam: ' + message, 'info'))
    this.log('Steam: открыт экран входа.', 'info')
    await this.updateSteamState()
  }

  async steamOpenMain(): Promise<void> {
    await steam.openSteam((message) => this.log('Steam: ' + message, 'info'))
    await this.updateSteamState()
  }

  async steamLink(login: string, steamid: string | null): Promise<SteamLinkResult> {
    const profile = this.profiles.get(login)
    if (!profile) throw new Error('Сначала выберите аккаунт')
    const updated = cloneProfile(profile)
    let message: string
    if (!steamid) {
      updated.steam_id = ''
      updated.steam_account = ''
      updated.steam_persona = ''
      message = `Steam отвязан от ${profile.login}.`
    } else if (updated.steam_id === steamid) {
      updated.steam_id = ''
      updated.steam_account = ''
      updated.steam_persona = ''
      message = `Steam отвязан от ${profile.login}.`
    } else {
      const accounts = await steam.readAccounts()
      const account = steam.accountById(steamid, accounts)
      if (!account) throw new Error('Steam-аккаунт не найден.')
      updated.steam_id = account.steamid
      updated.steam_account = account.account_name
      updated.steam_persona = account.persona_name
      message = `${profile.login} будет использовать Steam-аккаунт ${steam.steamAccountLabel(account)}.`
    }
    this.profiles.upsert(updated)
    this.pushSnapshot()
    this.log(message, 'ok')
    return { message }
  }

  // ------------------------------------------------------------------
  // Settings
  // ------------------------------------------------------------------
  async saveSettings(input: SettingsInput): Promise<void> {
    const gameRoot = String(input.game_root || '').trim()
    const launcherRoot = String(input.launcher_root || '').trim()
    const endpoint = normalizeEndpoint(input.endpoint)
    const memory = Math.round(Number(input.memory_mb || 0) / 256) * 256

    if (!endpoint) {
      throw new Error(
        'Недопустимый сервер авторизации EXBO. Разрешены только https://launcher.stalcraft.net и https://launcher.stalcraftx.ru.'
      )
    }

    if (gameRoot) {
      const candidate = new GameInstall(gameRoot)
      if (!candidate.isValid()) {
        throw new Error('Эта папка не похожа на установку STALZONE (нужны bin_ru и assets).')
      }
    }

    if (input.stalzone_token !== undefined && typeof input.stalzone_token !== 'string') {
      throw new Error('Некорректный токен API STALZONE.')
    }
    const clearToken = Boolean(input.clear_stalzone_token)
    const newToken = typeof input.stalzone_token === 'string' ? input.stalzone_token.trim() : ''
    if (newToken.length > MAX_TOKEN_LENGTH) throw new Error('Токен STALZONE слишком длинный.')

    const oldCfg = this.cfg
    const oldToken = this.stalzoneToken()
    const oldRegion =
      String(oldCfg.emission_region || 'ru')
        .trim()
        .toLowerCase() || 'ru'
    const oldEnabled = Boolean(oldCfg.emission_enabled)
    const oldStormEnabled = Boolean(oldCfg.storm_enabled)
    let oldStormRegion = String(oldCfg.storm_region || '').trim().toLowerCase()
    if (oldStormRegion !== 'ru' && oldStormRegion !== 'eu') {
      oldStormRegion = oldRegion === 'eu' ? 'eu' : 'ru'
    }

    const emissionRegion = String(input.emission_region || '').trim().toLowerCase() || 'ru'
    const emissionEnabled = Boolean(input.emission_enabled)
    const emissionNotify = Boolean(input.emission_notify)
    let stormRegion = String(input.storm_region || '').trim().toLowerCase() || 'ru'
    if (!(STORM_REGIONS as readonly string[]).includes(stormRegion)) stormRegion = 'ru'
    const stormEnabled = Boolean(input.storm_enabled)
    const stormNotify = Boolean(input.storm_notify)

    const stormChanged = stormRegion !== oldStormRegion || stormEnabled !== oldStormEnabled
    const oldAutoCheck = Boolean(oldCfg.auto_check_updates)
    const autoCheckUpdates =
      typeof input.auto_check_updates === 'boolean' ? input.auto_check_updates : oldAutoCheck

    const unlocked = this.rewardsStore.getUnlocked()
    const theme = typeof input.theme === 'string' && input.theme ? input.theme : oldCfg.theme
    if (!isKnownThemeId(theme)) throw new Error('Неизвестная тема оформления.')
    if (theme !== oldCfg.theme && !isCosmeticUnlocked(theme, unlocked)) {
      throw new Error('Эта тема ещё не открыта в календаре «Январская вахта».')
    }

    const background =
      typeof input.background === 'string' && input.background
        ? input.background
        : oldCfg.background
    if (background !== oldCfg.background) {
      if (background !== 'theme') {
        const customId = parseCustomBackgroundValue(background)
        if (customId) {
          if (!this.cfg.custom_backgrounds.some((entry) => entry.id === customId)) {
            throw new Error('Выбранный фон не найден. Загрузите его заново.')
          }
        } else if (!isKnownBackgroundId(background)) {
          throw new Error('Неизвестный фон оформления.')
        } else if (!isCosmeticUnlocked(background, unlocked)) {
          throw new Error('Этот фон ещё не открыт в календаре «Январская вахта».')
        }
      }
    } else if (background !== 'theme' && !parseCustomBackgroundValue(background)) {
      if (!isKnownBackgroundId(background)) throw new Error('Неизвестный фон оформления.')
    }

    const snowEffect =
      typeof input.snow_effect === 'string' ? input.snow_effect : oldCfg.snow_effect
    if (snowEffect !== '' && !isKnownSnowfallId(snowEffect)) {
      throw new Error('Неизвестный эффект снега.')
    }
    if (snowEffect !== oldCfg.snow_effect && snowEffect !== '') {
      if (!isCosmeticUnlocked(snowEffect, unlocked)) {
        throw new Error('Этот эффект снега ещё не открыт в календаре «Январская вахта».')
      }
    }

    const oldSelection = this.rewardsStore.getSelection()
    const frame = typeof input.frame === 'string' ? input.frame : oldSelection.frame
    if (frame !== '' && !isKnownFrameId(frame)) throw new Error('Неизвестная рамка аватара.')
    if (frame !== oldSelection.frame && frame !== '' && !isCosmeticUnlocked(frame, unlocked)) {
      throw new Error('Эта рамка ещё не открыта в календаре «Январская вахта».')
    }
    const title = typeof input.title === 'string' ? input.title : oldSelection.title
    if (title !== '' && !isKnownTitleId(title)) throw new Error('Неизвестный титул.')
    if (title !== oldSelection.title && title !== '' && !isCosmeticUnlocked(title, unlocked)) {
      throw new Error('Этот титул ещё не открыт в календаре «Январская вахта».')
    }

    const bgDim =
      typeof input.bg_dim === 'number' ? clampInt(input.bg_dim, 0, 80, oldCfg.bg_dim) : oldCfg.bg_dim
    const bgBlur =
      typeof input.bg_blur === 'number'
        ? clampInt(input.bg_blur, 0, 24, oldCfg.bg_blur)
        : oldCfg.bg_blur
    const bgMuted =
      typeof input.bg_muted === 'boolean' ? input.bg_muted : Boolean(oldCfg.bg_muted)
    const glassPanels =
      typeof input.glass_panels === 'boolean'
        ? input.glass_panels
        : Boolean(oldCfg.glass_panels)

    if (clearToken) {
      this.tokenStore.clear()
      this.cfgStore.legacyToken = ''
    } else if (newToken) {
      this.tokenStore.set(newToken)
      this.cfgStore.legacyToken = ''
    }
    const emissionChanged =
      this.stalzoneToken() !== oldToken ||
      emissionRegion !== oldRegion ||
      emissionEnabled !== oldEnabled

    this.cfgStore.update({
      game_root: gameRoot,
      launcher_root: launcherRoot,
      endpoint,
      memory_mb: memory,
      auto_refresh_on_start: Boolean(input.auto_refresh_on_start),
      allow_multiple_instances: Boolean(input.allow_multiple_instances),
      confirm_before_close: Boolean(input.confirm_before_close),
      auto_switch_steam: Boolean(input.auto_switch_steam),
      emission_region: emissionRegion,
      emission_enabled: emissionEnabled,
      emission_notify: emissionNotify,
      storm_region: stormRegion,
      storm_enabled: stormEnabled,
      storm_notify: stormNotify,
      auto_check_updates: autoCheckUpdates,
      theme,
      background,
      bg_dim: bgDim,
      bg_blur: bgBlur,
      bg_muted: bgMuted,
      glass_panels: glassPanels,
      snow_effect: snowEffect
    })
    this.rewardsStore.setSelection({ frame, title })
    this.cfg = this.cfgStore.config
    this.updateGameChip()
    if (emissionChanged) this.onEmissionSettingsChanged()
    if (stormChanged) this.onStormSettingsChanged()
    if (autoCheckUpdates !== oldAutoCheck && this.updater) {
      this.updater.setAutoCheck(autoCheckUpdates)
      if (autoCheckUpdates) void this.updater.check({ silent: true })
    }
    this.log('Настройки сохранены.', 'ok')
    this.pushSnapshot()
  }

  // ------------------------------------------------------------------
  // Custom backgrounds
  // ------------------------------------------------------------------
  async saveBackground(input: SaveBackgroundInput): Promise<CustomBackground[]> {
    const bytes = toBytes(input && input.bytes)
    const dims = validateCompressedBackground(bytes)
    if (this.cfg.custom_backgrounds.length >= MAX_CUSTOM_BACKGROUNDS) {
      throw new Error(`Можно хранить не больше ${MAX_CUSTOM_BACKGROUNDS} своих фонов. Удалите один из существующих.`)
    }
    const id = this.backgroundStore.newId()
    this.backgroundStore.write(id, bytes)
    const entry: CustomBackground = {
      id,
      name: sanitizeBackgroundName(input && input.name),
      added_at: utcNow(),
      width: dims.width,
      height: dims.height,
      bytes: bytes.byteLength,
      suggested_dim: clampInt(input && input.suggested_dim, 0, 80, 0)
    }
    const entries = [...this.cfg.custom_backgrounds, entry]
    try {
      this.cfgStore.update({ custom_backgrounds: entries })
    } catch (exc) {
      this.backgroundStore.remove(id)
      throw exc
    }
    this.cfg = this.cfgStore.config
    this.log(`Свой фон «${entry.name}» добавлен.`, 'ok')
    this.pushSnapshot()
    return this.cfg.custom_backgrounds.map((item) => ({ ...item }))
  }

  async deleteBackground(id: string): Promise<CustomBackground[]> {
    const cleanId = String(id || '').trim()
    const entry = this.cfg.custom_backgrounds.find((item) => item.id === cleanId)
    if (!entry) throw new Error('Такой фон не найден.')
    const entries = this.cfg.custom_backgrounds.filter((item) => item.id !== cleanId)
    const patch: Partial<Config> = { custom_backgrounds: entries }
    if (this.cfg.background === `custom:${cleanId}`) patch.background = 'theme'
    try {
      this.cfgStore.update(patch)
    } catch (exc) {
      throw exc
    }
    try {
      this.backgroundStore.remove(cleanId)
    } catch {
      // The config no longer references the file; orphan cleanup retries at startup.
    }
    this.cfg = this.cfgStore.config
    this.log(`Свой фон «${entry.name}» удалён.`, 'info')
    this.pushSnapshot()
    return this.cfg.custom_backgrounds.map((item) => ({ ...item }))
  }

  async getBackgroundImage(id: string): Promise<Uint8Array> {
    const cleanId = String(id || '').trim()
    if (!this.cfg.custom_backgrounds.some((item) => item.id === cleanId)) {
      throw new Error('Такой фон не найден.')
    }
    return this.backgroundStore.read(cleanId)
  }

  // ------------------------------------------------------------------
  // Updates
  // ------------------------------------------------------------------
  getUpdateView(): UpdateView {
    return this.currentUpdateView()
  }

  /** Manual check: clears a skipped version so the banner can show up again. */
  async checkForUpdates(): Promise<UpdateView> {
    if (!this.updater) throw new Error('Приложение ещё не готово')
    if (this.cfg.skipped_update_version) {
      this.cfgStore.update({ skipped_update_version: '' })
      this.cfg = this.cfgStore.config
      this.updater.setSkippedVersion('')
    }
    const view = await this.updater.check({ silent: false })
    this.pushSnapshot()
    return view
  }

  async downloadUpdate(): Promise<UpdateView> {
    if (!this.updater) throw new Error('Приложение ещё не готово')
    const view = await this.updater.download()
    this.pushSnapshot()
    return view
  }

  async installUpdate(): Promise<void> {
    if (!this.updater) throw new Error('Приложение ещё не готово')
    await this.updater.install()
    this.pushSnapshot()
  }

  async skipUpdate(): Promise<UpdateView> {
    if (!this.updater) throw new Error('Приложение ещё не готово')
    const view = this.updater.getView()
    if (view.status !== 'available' || !view.latestVersion) return view
    this.cfgStore.update({ skipped_update_version: view.latestVersion })
    this.cfg = this.cfgStore.config
    this.updater.setSkippedVersion(view.latestVersion)
    this.log(`Уведомление об обновлении ${view.latestVersion} скрыто до следующей проверки.`, 'info')
    this.pushSnapshot()
    return this.updater.getView()
  }

  externalUrl(kind: ExternalLinkKind): string {
    const key = String(kind)
    const url = Object.prototype.hasOwnProperty.call(EXTERNAL_LINKS, key)
      ? (EXTERNAL_LINKS as Record<string, string | undefined>)[key]
      : undefined
    if (!url) throw new Error('Неизвестная ссылка.')
    return url
  }

  detectGameFolder(): string | null {
    const install = detectGame(this.cfg)
    if (!install) return null
    return install.root
  }

  async recomputeHwid(): Promise<HwidResult> {
    const value = computeHwid()
    this.cfg.hwid = value
    this.cfgStore.save()
    this.updateGameChip()
    this.log('Аппаратный ID пересчитан.', 'ok')
    return { value }
  }
}

// Keep helper exports available to tests.
export { STORM_TOTAL_SECONDS, addSeconds, stormExpired }
