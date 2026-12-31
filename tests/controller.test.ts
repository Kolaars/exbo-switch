import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PALETTE as P } from '../src/shared/palette'
import { BackgroundStore } from '../src/main/backgrounds'
import { RewardsStore } from '../src/main/rewards-store'
import { APP_VERSION } from '../src/shared/types'
import { DAY_REWARDS, MILESTONE_REWARDS } from '../src/shared/cosmetics'
import type { Config, ProfileView, SteamAccount, UpdateView } from '../src/shared/types'

const m = vi.hoisted(() => {
  const pending = (): Promise<never> => new Promise<never>(() => undefined)
  const steam = {
    STALZONE_STEAM_APP_ID: 1818450,
    available: vi.fn(() => false),
    readAccounts: vi.fn(async (): Promise<any[]> => []),
    sortedAccounts: vi.fn((accounts: any[]) => [...accounts]),
    accountById: vi.fn((id: string, accounts: any[]) =>
      accounts.find((account) => account.steamid === id)
    ),
    activeAccount: vi.fn(async (): Promise<any> => null),
    steamAccountLabel: vi.fn((account: any) => account.account_name),
    steamAccountDisplayName: vi.fn((account: any) => account.persona_name || account.account_name),
    steamAccountInitials: vi.fn(() => 'ST'),
    isRunning: vi.fn(() => false),
    runningAppId: vi.fn(() => 0),
    switchAccount: vi.fn(async () => undefined),
    launchViaSteam: vi.fn(async () => undefined),
    prepareLogin: vi.fn(async () => undefined),
    openSteam: vi.fn(async () => undefined)
  }
  const api = {
    ctor: vi.fn(),
    authenticate: vi.fn(),
    silentAuth: vi.fn(),
    passwordLogin: vi.fn(),
    joinGame: vi.fn(),
    getServer: vi.fn()
  }
  return {
    pending,
    steam,
    api,
    updater: {
      constructor: vi.fn(),
      check: vi.fn(),
      download: vi.fn(),
      install: vi.fn(),
      dispose: vi.fn(),
      setAutoCheck: vi.fn(),
      setSkippedVersion: vi.fn(),
      view: null as any
    },
    fetchEmission: vi.fn(),
    fetchStorm: vi.fn(),
    fetchCharacters: vi.fn(),
    fetchCharacterProfile: vi.fn(),
    fetchClanInfo: vi.fn(),
    fetchClanMembers: vi.fn(),
    toast: vi.fn(),
    detectGame: vi.fn(),
    buildLaunchArgs: vi.fn(),
    launchGame: vi.fn(),
    findGamePids: vi.fn(),
    killGameProcesses: vi.fn(),
    monitorClientLog: vi.fn(),
    bootstrapSha1: vi.fn(),
    ensureHwid: vi.fn(),
    computeHwid: vi.fn(),
    readCurrentExboAccount: vi.fn()
  }
})

vi.mock('../src/main/api', () => {
  class ExboApi {
    static isOk(result: any): boolean {
      return Boolean(result) && result.type === 'OK'
    }
    constructor(...args: any[]) {
      m.api.ctor(...args)
    }
    authenticate(...args: any[]): any {
      return m.api.authenticate(...args)
    }
    silentAuth(...args: any[]): any {
      return m.api.silentAuth(...args)
    }
    passwordLogin(...args: any[]): any {
      return m.api.passwordLogin(...args)
    }
    joinGame(...args: any[]): any {
      return m.api.joinGame(...args)
    }
    getServer(...args: any[]): any {
      return m.api.getServer(...args)
    }
  }
  return { ExboApi }
})

vi.mock('../src/main/emission', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/emission')>()
  return { ...actual, fetchEmission: (...args: any[]) => m.fetchEmission(...args) }
})

vi.mock('../src/main/storm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/storm')>()
  return { ...actual, fetchStorm: (...args: any[]) => m.fetchStorm(...args) }
})

vi.mock('../src/main/stalzone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/stalzone')>()
  return {
    ...actual,
    fetchCharacters: (...args: any[]) => m.fetchCharacters(...args),
    fetchCharacterProfile: (...args: any[]) => m.fetchCharacterProfile(...args),
    fetchClanInfo: (...args: any[]) => m.fetchClanInfo(...args),
    fetchClanMembers: (...args: any[]) => m.fetchClanMembers(...args)
  }
})

vi.mock('../src/main/notify', () => ({
  toast: (...args: any[]) => m.toast(...args)
}))

vi.mock('../src/main/game', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/game')>()
  return {
    ...actual,
    detectGame: (...args: any[]) => m.detectGame(...args),
    buildLaunchArgs: (...args: any[]) => m.buildLaunchArgs(...args),
    launchGame: (...args: any[]) => m.launchGame(...args),
    findGamePids: (...args: any[]) => m.findGamePids(...args),
    killGameProcesses: (...args: any[]) => m.killGameProcesses(...args),
    monitorClientLog: (...args: any[]) => m.monitorClientLog(...args),
    bootstrapSha1: (...args: any[]) => m.bootstrapSha1(...args)
  }
})

vi.mock('../src/main/hwid', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/hwid')>()
  return {
    ...actual,
    computeHwid: (...args: any[]) => m.computeHwid(...args),
    ensureHwid: (...args: any[]) => m.ensureHwid(...args)
  }
})

vi.mock('../src/main/steam', () => m.steam)

vi.mock('../src/main/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/store')>()
  return {
    ...actual,
    readCurrentExboAccount: (...args: any[]) => m.readCurrentExboAccount(...args)
  }
})

vi.mock('../src/main/updater', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/updater')>()
  class AutoUpdater {
    constructor(options: any) {
      m.updater.constructor(options)
      m.updater.view = {
        ...m.updater.view,
        autoCheck: options?.autoCheck ?? m.updater.view.autoCheck,
        installSupported: options?.installSupported ?? m.updater.view.installSupported
      }
    }

    getView(): any {
      return { ...m.updater.view }
    }

    setAutoCheck(enabled: boolean): void {
      m.updater.setAutoCheck(enabled)
      m.updater.view = { ...m.updater.view, autoCheck: Boolean(enabled) }
    }

    setSkippedVersion(version: string): void {
      m.updater.setSkippedVersion(version)
      m.updater.view = {
        ...m.updater.view,
        skipped: Boolean(version && version === m.updater.view.latestVersion)
      }
    }

    async check(options?: any): Promise<any> {
      const result = await m.updater.check(options)
      if (result && typeof result === 'object') m.updater.view = result
      return this.getView()
    }

    async download(): Promise<any> {
      const result = await m.updater.download()
      if (result && typeof result === 'object') m.updater.view = result
      return this.getView()
    }

    async install(): Promise<any> {
      await m.updater.install()
      m.updater.view = { ...m.updater.view, status: 'installing' }
      return this.getView()
    }

    dispose(): void {
      m.updater.dispose()
    }
  }
  return { ...actual, AutoUpdater }
})

import { AppController } from '../src/main/controller'
import { ApiError, GameError, StalzoneError } from '../src/main/errors'
import { parsePayload } from '../src/main/emission'
import { parseStatus } from '../src/main/storm'
import { ProfileStore, newProfile } from '../src/main/store'
import { emptyUpdateView } from '../src/main/updater'
import {
  VALID_HWID,
  makeConfig,
  makeFakeGame,
  makeProfile,
  makeTempDir,
  removeDir,
  writeFile
} from './helpers'

const dirs: string[] = []
let savedHome: string | undefined
let savedToken: string | undefined

let home = ''
let controller: AppController | null = null
let dialogs: {
  confirm: ReturnType<typeof vi.fn>
  info: ReturnType<typeof vi.fn>
  error: ReturnType<typeof vi.fn>
}
let snapshots: any[] = []

function resetGroup(group: Record<string, any>): void {
  for (const fn of Object.values(group)) {
    if (fn && typeof fn.mockReset === 'function') fn.mockReset()
  }
}

function resetMocks(): void {
  resetGroup(m.api)
  resetGroup(m.steam)
  resetGroup(m.updater)
  m.updater.view = emptyUpdateView(APP_VERSION)
  m.updater.check.mockResolvedValue(undefined)
  m.updater.download.mockResolvedValue(undefined)
  m.updater.install.mockResolvedValue(undefined)
  m.fetchEmission.mockReset()
  m.fetchStorm.mockReset()
  m.fetchCharacters.mockReset()
  m.fetchCharacterProfile.mockReset()
  m.fetchClanInfo.mockReset()
  m.fetchClanMembers.mockReset()
  m.toast.mockReset()
  m.detectGame.mockReset()
  m.buildLaunchArgs.mockReset()
  m.launchGame.mockReset()
  m.findGamePids.mockReset()
  m.killGameProcesses.mockReset()
  m.monitorClientLog.mockReset()
  m.bootstrapSha1.mockReset()
  m.ensureHwid.mockReset()
  m.computeHwid.mockReset()
  m.readCurrentExboAccount.mockReset()

  m.api.authenticate.mockResolvedValue({
    type: 'OK',
    session: 'fresh-session',
    displayLogin: 'Alpha',
    mailAbbreviation: 'a***@example.test',
    licenseAccepted: true,
    token: 'test-token'
  })
  m.api.silentAuth.mockResolvedValue({
    type: 'OK',
    session: 'silent-session',
    displayLogin: 'Alpha',
    mailAbbreviation: 'a***@example.test',
    licenseAccepted: true
  })
  m.api.passwordLogin.mockResolvedValue({
    type: 'OK',
    session: 'password-session',
    displayLogin: 'Alpha'
  })
  m.api.joinGame.mockResolvedValue('game-session')
  m.api.getServer.mockResolvedValue({
    runCommand: '<java>/java/bin/stalzone.exe -Xmx<mem>m exbo.stalcraft.engine.clientcore.Main'
  })
  m.fetchEmission.mockImplementation(m.pending)
  m.fetchStorm.mockImplementation(m.pending)
  m.fetchCharacters.mockResolvedValue([])
  m.toast.mockResolvedValue(true)
  m.detectGame.mockReturnValue(null)
  m.buildLaunchArgs.mockReturnValue(['C:\\Game\\stalzonew.exe', '--session', 'game-session'])
  m.launchGame.mockReturnValue({ pid: 4242, child: { unref: () => undefined } })
  m.findGamePids.mockReturnValue([])
  m.killGameProcesses.mockResolvedValue([])
  m.monitorClientLog.mockImplementation(m.pending)
  m.bootstrapSha1.mockReturnValue('deadbeef')
  m.ensureHwid.mockReturnValue(VALID_HWID)
  m.computeHwid.mockReturnValue('b'.repeat(80))
  m.readCurrentExboAccount.mockImplementation(() => {
    throw new Error('Аккаунт EXBO не найден')
  })

  m.steam.available.mockReturnValue(false)
  m.steam.readAccounts.mockResolvedValue([])
  m.steam.sortedAccounts.mockImplementation((accounts: any[]) => [...accounts])
  m.steam.accountById.mockImplementation((id: string, accounts: any[]) =>
    accounts.find((account) => account.steamid === id)
  )
  m.steam.activeAccount.mockResolvedValue(null)
  m.steam.steamAccountLabel.mockImplementation((account: any) =>
    account.persona_name &&
    account.persona_name.toLowerCase() !== account.account_name.toLowerCase()
      ? `${account.persona_name} (${account.account_name})`
      : account.account_name
  )
  m.steam.steamAccountDisplayName.mockImplementation(
    (account: any) => account.persona_name || account.account_name
  )
  m.steam.steamAccountInitials.mockReturnValue('ST')
  m.steam.isRunning.mockReturnValue(false)
  m.steam.runningAppId.mockReturnValue(0)
  m.steam.switchAccount.mockResolvedValue(undefined)
  m.steam.launchViaSteam.mockResolvedValue(undefined)
  m.steam.prepareLogin.mockResolvedValue(undefined)
  m.steam.openSteam.mockResolvedValue(undefined)
}

function writeConfig(overrides: Partial<Config> = {}): void {
  writeFile(path.join(home, 'config.json'), JSON.stringify(makeConfig(home, overrides)))
}

function seedProfiles(profiles: ReturnType<typeof makeProfile>[]): void {
  const store = new ProfileStore()
  for (const profile of profiles) store.upsert(profile)
}

function startController(
  dialogOverrides: Partial<typeof dialogs> = {},
  options: {
    updateTarget?: { supported: boolean; targetExe: string }
    openExternal?: (url: string) => Promise<void>
  } = {}
): AppController {
  dialogs = {
    confirm: vi.fn(async () => true),
    info: vi.fn(async () => undefined),
    error: vi.fn(async () => undefined),
    ...dialogOverrides
  }
  const ctrl = new AppController(dialogs as any, options)
  snapshots = []
  ctrl.setOnChange((snapshot) => snapshots.push(snapshot))
  ctrl.start()
  controller = ctrl
  return ctrl
}

function availableUpdate(overrides: Partial<UpdateView> = {}): UpdateView {
  return {
    ...emptyUpdateView(APP_VERSION),
    status: 'available',
    latestVersion: '1.2.0',
    releaseName: 'EXBO Switch 1.2.0 — автообновление',
    releaseUrl: 'https://github.com/Kolaars/exbo-switch/releases/tag/v1.2.0',
    publishedAt: '2026-12-26T12:00:00Z',
    notes: '## Что нового\n\n- Автообновление',
    assetName: 'ExboSwitch.exe',
    assetSize: 1024,
    totalBytes: 1024,
    downloadAvailable: true,
    ...overrides
  }
}

function steamAccount(overrides: Partial<SteamAccount> = {}): SteamAccount {
  return {
    steamid: '76561198000000001',
    account_name: 'demo_steam',
    persona_name: 'Demo Persona',
    auto_login: false,
    most_recent: true,
    timestamp: 1700000000,
    remember_password: true,
    ...overrides
  }
}

beforeEach(() => {
  savedHome = process.env.EXBOSWITCH_HOME
  savedToken = process.env.STALZONE_TOKEN
  delete process.env.STALZONE_TOKEN
  home = makeTempDir('exboswitch-controller-')
  dirs.push(home)
  process.env.EXBOSWITCH_HOME = home
  resetMocks()
})

afterEach(() => {
  try {
    controller?.dispose()
  } catch {
    // ignore
  }
  controller = null
  if (savedHome === undefined) delete process.env.EXBOSWITCH_HOME
  else process.env.EXBOSWITCH_HOME = savedHome
  if (savedToken === undefined) delete process.env.STALZONE_TOKEN
  else process.env.STALZONE_TOKEN = savedToken
  for (const dir of dirs.splice(0)) removeDir(dir)
})

// ---------------------------------------------------------------------------
// Startup / snapshot
// ---------------------------------------------------------------------------
describe('AppController startup', () => {
  it('initializes stores, logs readiness and builds the empty snapshot', () => {
    writeConfig()
    const ctrl = startController()
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.profiles).toEqual([])
    expect(snapshot.install).toBeNull()
    expect(snapshot.selectedLogin).toBe('')
    expect(snapshot.chips.game).toMatchObject({ text: '●  Игра не найдена', color: P.RED, ok: false })
    expect(snapshot.chips.hwid).toMatchObject({ text: '●  HWID готов', color: P.GREEN, ok: true })
    expect(snapshot.chips.steam).toMatchObject({
      text: '●  Steam не найден',
      color: P.MUTED_DARK,
      ok: false
    })
    const messages = snapshot.logs.map((entry: any) => entry.message)
    expect(messages[0]).toMatch(/^EXBO Switch .* готов к работе\.$/)
    expect(messages).toContain('Папка игры не найдена. Откройте «Настройки» и укажите папку STALZONE.')
    const logFile = path.join(home, 'launcher.log')
    expect(fs.existsSync(logFile)).toBe(true)
    expect(fs.readFileSync(logFile, 'utf8')).toContain('EXBO Switch')
    expect(snapshots.length).toBeGreaterThan(0)
  })

  it('marks the first run as done even without a registry account', () => {
    writeConfig({ first_run_done: false })
    startController()
    const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(saved.first_run_done).toBe(true)
    expect(m.readCurrentExboAccount).toHaveBeenCalledTimes(1)
  })

  it('auto-imports the registry account on the first run', async () => {
    writeConfig({ first_run_done: false })
    m.readCurrentExboAccount.mockReturnValue({ login: 'registryUser', session: 'reg-session' })
    m.api.silentAuth.mockResolvedValue({
      type: 'OK',
      session: 'fresh-registry-session',
      displayLogin: 'Registry User',
      mailAbbreviation: 'r***@example.test',
      licenseAccepted: false
    })
    const ctrl = startController()
    await vi.waitFor(() => expect(ctrl.getSnapshot().profiles).toHaveLength(1))
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.profiles[0]).toMatchObject({
      login: 'registryUser',
      display_login: 'Registry User',
      name: 'Registry User',
      initials: 'RU',
      email_hint: 'r***@example.test',
      license_accepted: false,
      selected: true
    })
    expect(snapshot.selectedLogin).toBe('registryUser')
    expect(snapshot.config.last_profile).toBe('registryUser')
    expect(snapshot.statusText).toBe('')
    const messages = snapshot.logs.map((entry: any) => entry.message)
    expect(messages).toContain('Найден аккаунт registryUser; импортирую…')
    expect(messages).toContain('Импортирован Registry User.')
    expect(m.api.silentAuth).toHaveBeenCalledWith('registryUser', 'reg-session')
    // Persisted encrypted profile store.
    expect(new ProfileStore().get('registryUser')?.session).toBe('fresh-registry-session')
  })

  it('keeps an unverified registry session during first-run import failure', async () => {
    writeConfig({ first_run_done: false })
    m.readCurrentExboAccount.mockReturnValue({ login: 'registryUser', session: 'reg-session' })
    m.api.silentAuth.mockResolvedValue({ type: 'WRONG_CREDENTIALS' })
    const ctrl = startController()
    await vi.waitFor(() => expect(ctrl.getSnapshot().profiles).toHaveLength(1))
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.profiles[0]).toMatchObject({
      login: 'registryUser',
      session_present: true,
      status: { text: 'Нужен вход', color: P.RED },
      last_error: 'Неверный логин или пароль.',
      selected: true
    })
    expect(snapshot.profiles[0].hint).toContain('Нажмите «Обновить сессию»')
    expect(snapshot.statusText).not.toContain('готов')
    expect(snapshot.logs.some((l: any) => l.message.includes('но сессию нужно обновить'))).toBe(true)
    expect(new ProfileStore().get('registryUser')?.session).toBe('reg-session')
  })

  it('recovers from a corrupt profiles.dat and exposes storeError', () => {
    writeConfig()
    writeFile(path.join(home, 'profiles.dat'), 'not-dpapi-bytes')
    const ctrl = startController()
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.storeError).not.toBe('')
    expect(snapshot.profiles).toEqual([])
    expect(
      snapshot.logs.some((entry: any) =>
        entry.message.includes('Создан новый пустой список аккаунтов.')
      )
    ).toBe(true)
    // The unreadable file was moved aside by ProfileStore.
    expect(fs.existsSync(path.join(home, 'profiles.dat.bad'))).toBe(true)
  })

  it('builds profile views with meta, hint, selection and install info', () => {
    const gameRoot = makeFakeGame(path.join(home, 'game'))
    writeConfig({ game_root: gameRoot })
    m.detectGame.mockReturnValue({ root: gameRoot, isValid: () => true })
    seedProfiles([
      makeProfile('alpha', {
        display_login: 'Alpha',
        email_hint: 'a***@example.test',
        remember_password: true,
        password: 'pw',
        steam_id: '76561198000000001',
        steam_account: 'demo_steam',
        steam_persona: 'Demo Persona',
        license_accepted: true,
        last_used: '2026-12-26T10:00:00+00:00'
      }),
      makeProfile('beta', { display_login: 'Beta' })
    ])
    const ctrl = startController()
    let snapshot = ctrl.getSnapshot()
    expect(snapshot.install).toEqual({ root: gameRoot })
    expect(snapshot.selectedLogin).toBe('alpha')
    expect(snapshot.chips.game).toMatchObject({ text: '●  Игра готова', color: P.GREEN, ok: true })
    const alpha = snapshot.profiles.find((p: ProfileView) => p.login === 'alpha') as ProfileView
    expect(alpha).toMatchObject({
      name: 'Alpha',
      initials: 'AL',
      selected: true,
      has_password: true,
      session_present: true,
      status: { text: 'Сессия сохранена', color: P.MUTED },
      hintColor: P.MUTED_DARK
    })
    expect(alpha.hint).toContain('Сессия ещё не проверялась')
    expect(alpha.meta).toEqual([
      'Почта: a***@example.test',
      'Лицензия принята',
      'Последний вход: 2026-12-26 10:00',
      'Steam: Demo Persona',
      'Пароль сохранён (DPAPI)'
    ])

    ctrl.selectProfile('BETA')
    snapshot = ctrl.getSnapshot()
    expect(snapshot.selectedLogin).toBe('BETA')
    expect(snapshot.profiles.find((p: ProfileView) => p.login === 'beta')?.selected).toBe(true)
    expect(JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).last_profile).toBe(
      'BETA'
    )

    // Unknown selection falls back to the first profile on the next snapshot.
    ctrl.selectProfile('ghost')
    expect(ctrl.getSnapshot().selectedLogin).toBe('alpha')
  })

  it('presents status hints for checking and failed sessions', () => {
    writeConfig()
    seedProfiles([makeProfile('alpha')])
    m.api.authenticate.mockReturnValue(m.pending())
    const ctrl = startController()
    void ctrl.refreshProfile('alpha')
    let alpha = ctrl.getSnapshot().profiles[0]
    expect(alpha.status.text).toBe('Проверка…')
    expect(alpha.checking).toBe(true)
    expect(alpha.hint).toContain('Проверяю сохранённую сессию')
  })

  it('disposes timers and saves the config idempotently', () => {
    writeConfig()
    const ctrl = startController()
    ctrl.dispose()
    ctrl.dispose()
    expect(controller).toBe(ctrl)
  })
})

// ---------------------------------------------------------------------------
// Session refresh
// ---------------------------------------------------------------------------
describe('AppController.refreshProfile', () => {
  it('updates the stored session and profile fields on success', async () => {
    writeConfig()
    seedProfiles([
      makeProfile('alpha', {
        session: 'old-session',
        display_login: 'Old',
        email_hint: 'old***@x',
        remember_password: true,
        password: 'secret-password'
      })
    ])
    m.api.authenticate.mockResolvedValue({
      type: 'OK',
      session: 'new-session',
      displayLogin: 'New Alpha',
      mailAbbreviation: 'new***@x',
      licenseAccepted: false
    })
    const ctrl = startController()
    await ctrl.refreshProfile('ALPHA')
    const profile = new ProfileStore().get('alpha')
    expect(profile).toMatchObject({
      login: 'alpha',
      session: 'new-session',
      display_login: 'New Alpha',
      email_hint: 'new***@x',
      license_accepted: false
    })
    expect(m.api.authenticate).toHaveBeenCalledWith('alpha', 'old-session', 'secret-password')
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.profiles[0]).toMatchObject({
      status: { text: 'Сессия OK', color: P.GREEN },
      hintColor: P.MUTED_DARK
    })
    expect(snapshot.profiles[0].hint).toBe('Всё готово. Нажмите «Играть».')
    expect(snapshot.statusText).toBe('Сессия обновлена')
    expect(snapshot.statusColor).toBe(P.GREEN)
    expect(snapshot.logs.some((l: any) => l.message === 'Сессия обновлена: New Alpha.')).toBe(true)
  })

  it('passes an empty password when remember_password is off', async () => {
    writeConfig()
    seedProfiles([makeProfile('alpha', { password: 'stale-password', remember_password: false })])
    const ctrl = startController()
    await ctrl.refreshProfile('alpha')
    expect(m.api.authenticate).toHaveBeenCalledWith('alpha', 'alpha-session', '')
  })

  it('marks the session as needing login on an auth failure', async () => {
    writeConfig()
    seedProfiles([makeProfile('alpha')])
    m.api.authenticate.mockResolvedValue({ type: 'WRONG_CREDENTIALS' })
    const ctrl = startController()
    await ctrl.refreshProfile('alpha')
    // The stored session is not erased on a failed refresh.
    expect(new ProfileStore().get('alpha')?.session).toBe('alpha-session')
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.profiles[0]).toMatchObject({
      status: { text: 'Нужен вход', color: P.RED },
      last_error: 'Неверный логин или пароль.',
      hintColor: P.YELLOW
    })
    expect(snapshot.profiles[0].hint).toContain('Неверный логин или пароль.')
    expect(snapshot.statusText).toBe('Не удалось обновить сессию')
    expect(snapshot.statusColor).toBe(P.RED)
    expect(snapshot.logs.some((l: any) => l.level === 'error' && l.message.includes('alpha'))).toBe(
      true
    )
  })

  it('deduplicates concurrent refreshes for the same login', async () => {
    writeConfig()
    seedProfiles([makeProfile('alpha')])
    let resolve!: (value: any) => void
    m.api.authenticate.mockReturnValue(
      new Promise((r) => {
        resolve = r
      })
    )
    const ctrl = startController()
    const first = ctrl.refreshProfile('alpha')
    const second = ctrl.refreshProfile('ALPHA')
    expect(m.api.authenticate).toHaveBeenCalledTimes(1)
    resolve({ type: 'OK', session: 'dedup-session', displayLogin: 'Alpha' })
    await Promise.all([first, second])
    expect(m.api.authenticate).toHaveBeenCalledTimes(1)
    expect(new ProfileStore().get('alpha')?.session).toBe('dedup-session')
  })

  it('respects the temporary server-side BANNED cooldown', async () => {
    writeConfig()
    seedProfiles([makeProfile('alpha')])
    m.api.authenticate.mockResolvedValue({ type: 'BANNED', timeLeft: 120 })
    const ctrl = startController()
    await ctrl.refreshProfile('alpha')
    expect(m.api.authenticate).toHaveBeenCalledTimes(1)
    let snapshot = ctrl.getSnapshot()
    expect(snapshot.profiles[0].last_error).toContain('временно ограничил вход')
    expect(snapshot.profiles[0].last_error).toContain('через 2:00.')

    await ctrl.refreshProfile('alpha')
    expect(m.api.authenticate).toHaveBeenCalledTimes(1)
    snapshot = ctrl.getSnapshot()
    expect(snapshot.logs.some((l: any) => l.message.includes('Вход для alpha на паузе'))).toBe(true)
  })

  it('rejects unknown logins and reports selection errors through refreshSelected', async () => {
    writeConfig()
    seedProfiles([makeProfile('alpha')])
    const ctrl = startController()
    await expect(ctrl.refreshProfile('nobody')).rejects.toThrow('Сначала выберите аккаунт')

    // Removing the selected profile clears the selection.
    await ctrl.removeProfile('alpha')
    await ctrl.refreshSelected()
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.statusText).toBe('Сначала выберите аккаунт')
    expect(snapshot.statusColor).toBe(P.RED)
    expect(snapshot.logs.some((l: any) => l.message === 'Ошибка: Сначала выберите аккаунт')).toBe(
      true
    )
  })
})

// ---------------------------------------------------------------------------
// Account add / edit / import / remove
// ---------------------------------------------------------------------------
describe('AppController account management', () => {
  it('validates addAccountWithPassword input and stores the password only when remembered', async () => {
    writeConfig()
    const ctrl = startController()
    await expect(
      ctrl.addAccountWithPassword({ login: '  ', password: 'pw', remember: false } as any)
    ).rejects.toThrow('Введите логин и пароль.')
    await expect(
      ctrl.addAccountWithPassword({ login: 'bob', password: '', remember: false } as any)
    ).rejects.toThrow('Введите логин и пароль.')

    m.api.passwordLogin.mockResolvedValue({
      type: 'OK',
      session: 'bob-session',
      displayLogin: 'Bobby',
      mailAbbreviation: 'b***@x',
      licenseAccepted: true
    })
    await ctrl.addAccountWithPassword({
      login: ' bob ',
      password: 'pw',
      remember: true,
      steamId: ''
    } as any)
    expect(m.api.passwordLogin).toHaveBeenCalledWith('bob', 'pw')
    const saved = new ProfileStore().get('bob')
    expect(saved).toMatchObject({
      login: 'bob',
      session: 'bob-session',
      display_login: 'Bobby',
      password: 'pw',
      remember_password: true,
      email_hint: 'b***@x',
      license_accepted: true
    })
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.profiles).toHaveLength(1)
    expect(snapshot.selectedLogin).toBe('bob')
    expect(snapshot.logs.some((l: any) => l.message === 'Добавлен Bobby (bob).')).toBe(true)
  })

  it('binds a Steam account on add when Steam is available', async () => {
    writeConfig()
    const account = steamAccount()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    const ctrl = startController()
    await ctrl.addAccountWithPassword({
      login: 'bob',
      password: 'pw',
      remember: false,
      steamId: account.steamid
    } as any)
    expect(new ProfileStore().get('bob')).toMatchObject({
      steam_id: account.steamid,
      steam_account: 'demo_steam',
      steam_persona: 'Demo Persona',
      password: '',
      remember_password: false
    })
  })

  it('rejects password logins that return no session', async () => {
    writeConfig()
    m.api.passwordLogin.mockResolvedValue({ type: 'OK', displayLogin: 'Bobby' })
    const ctrl = startController()
    await expect(
      ctrl.addAccountWithPassword({ login: 'bob', password: 'pw', remember: false } as any)
    ).rejects.toThrow(ApiError)
    expect(new ProfileStore().get('bob')).toBeUndefined()
  })

  it('adds accounts with a session and validates empty input', async () => {
    writeConfig()
    const ctrl = startController()
    await expect(
      ctrl.addAccountWithSession({ login: 'bob', session: '  ' } as any)
    ).rejects.toThrow('Введите логин и сессию.')
    await ctrl.addAccountWithSession({ login: ' bob ', session: ' sess ' } as any)
    expect(m.api.silentAuth).toHaveBeenCalledWith('bob', 'sess')
    expect(new ProfileStore().get('bob')).toMatchObject({
      session: 'silent-session',
      display_login: 'Alpha',
      remember_password: false
    })
  })

  it('imports the current EXBO account and reports registry errors', async () => {
    writeConfig()
    const ctrl = startController()
    await ctrl.importCurrentAccount()
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Не найден аккаунт, под которым выполнен вход.')
    )
    expect(new ProfileStore().all()).toEqual([])

    m.readCurrentExboAccount.mockReturnValue({ login: 'reg', session: 'reg-session' })
    m.api.silentAuth.mockResolvedValue({
      type: 'OK',
      session: 'checked',
      displayLogin: 'Reg User'
    })
    await ctrl.importCurrentAccount()
    expect(new ProfileStore().get('reg')).toMatchObject({ session: 'checked', display_login: 'Reg User' })
    expect(ctrl.getSnapshot().statusText).toBe('Аккаунт импортирован')
    expect(ctrl.getSnapshot().logs.some((l: any) => l.message === 'Импортирован Reg User.')).toBe(
      true
    )
  })

  it('reports import verification failures without saving a profile', async () => {
    writeConfig()
    m.readCurrentExboAccount.mockReturnValue({ login: 'reg', session: 'reg-session' })
    m.api.silentAuth.mockResolvedValue({ type: 'WRONG_CREDENTIALS' })
    const ctrl = startController()
    await ctrl.importCurrentAccount()
    expect(new ProfileStore().get('reg')).toBeUndefined()
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.statusText).toBe('Не удалось импортировать')
    expect(snapshot.statusColor).toBe(P.RED)
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Не удалось проверить аккаунт из официального лаунчера.')
    )
  })

  it('edits password and Steam binding rules', async () => {
    const account = steamAccount()
    writeConfig()
    seedProfiles([
      makeProfile('alpha', {
        password: 'old-pw',
        remember_password: true,
        steam_id: 'old-steam-id',
        steam_account: 'old_account',
        steam_persona: 'Old Persona'
      })
    ])
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    const ctrl = startController()

    await expect(ctrl.editProfile({ login: 'ghost' } as any)).rejects.toThrow('Аккаунт не найден.')

    // New password turns remember on.
    await ctrl.editProfile({ login: 'alpha', password: 'new-pw', remember: false } as any)
    expect(new ProfileStore().get('alpha')).toMatchObject({
      password: 'new-pw',
      remember_password: true
    })

    // Empty password + remember off clears the stored password.
    await ctrl.editProfile({ login: 'alpha', password: '', remember: false } as any)
    expect(new ProfileStore().get('alpha')).toMatchObject({
      password: '',
      remember_password: false
    })

    // Remember on without any stored password is rejected.
    await expect(
      ctrl.editProfile({ login: 'alpha', password: '', remember: true } as any)
    ).rejects.toThrow('Введите пароль, чтобы включить «Запомнить пароль».')

    // Changing the Steam binding resolves the account details.
    await ctrl.editProfile({
      login: 'alpha',
      password: '',
      remember: false,
      steamId: account.steamid
    } as any)
    expect(new ProfileStore().get('alpha')).toMatchObject({
      steam_id: account.steamid,
      steam_account: 'demo_steam',
      steam_persona: 'Demo Persona'
    })

    // Same id keeps the existing binding; empty id clears it.
    await ctrl.editProfile({
      login: 'alpha',
      password: '',
      remember: false,
      steamId: account.steamid
    } as any)
    expect(new ProfileStore().get('alpha')?.steam_id).toBe(account.steamid)
    await ctrl.editProfile({ login: 'alpha', password: '', remember: false } as any)
    expect(new ProfileStore().get('alpha')).toMatchObject({
      steam_id: '',
      steam_account: '',
      steam_persona: ''
    })
    expect(
      ctrl
        .getSnapshot()
        .logs.some((l: any) => l.message === 'Настройки аккаунта сохранены.')
    ).toBe(true)
  })

  it('shows current EXBO account info or an error', () => {
    writeConfig()
    seedProfiles([makeProfile('testuser')])
    const ctrl = startController()
    expect(ctrl.getCurrentExboInfo()).toEqual({
      ok: false,
      error: 'Аккаунт EXBO не найден'
    })
    m.readCurrentExboAccount.mockReturnValue({
      login: 'testuser',
      session: '1234567890abcdefghij'
    })
    expect(ctrl.getCurrentExboInfo()).toEqual({
      ok: true,
      login: 'testuser',
      sessionShort: '12345678…efghij',
      exists: true
    })
  })

  it('removes a profile only after confirmation', async () => {
    writeConfig()
    seedProfiles([makeProfile('alpha'), makeProfile('beta')])
    const declined = startController({ confirm: vi.fn(async () => false) })
    expect(await declined.removeProfile('nobody')).toBe(false)
    expect(await declined.removeProfile('alpha')).toBe(false)
    expect(dialogs.confirm).toHaveBeenCalledWith(
      'EXBO Switch',
      'Удалить alpha из ExboSwitch?\n\nСам аккаунт EXBO не удаляется.'
    )
    expect(new ProfileStore().get('alpha')).toBeDefined()

    declined.dispose()
    writeConfig()
    seedProfiles([makeProfile('alpha'), makeProfile('beta')])
    const confirmed = startController({ confirm: vi.fn(async () => true) })
    expect(await confirmed.removeProfile('alpha')).toBe(true)
    expect(new ProfileStore().get('alpha')).toBeUndefined()
    const snapshot = confirmed.getSnapshot()
    expect(snapshot.selectedLogin).toBe('beta')
    expect(snapshot.logs.some((l: any) => l.message === 'Удалён alpha.' && l.level === 'warn')).toBe(
      true
    )
  })
})

// ---------------------------------------------------------------------------
// Play / stop
// ---------------------------------------------------------------------------
describe('AppController play flow', () => {
  const gameRoot = (): string => makeFakeGame(path.join(home, 'game'))

  function readyToPlay(overrides: Partial<Config> = {}): string {
    const root = gameRoot()
    writeConfig({ game_root: root, ...overrides })
    m.detectGame.mockReturnValue({ root, isValid: () => true })
    return root
  }

  it('rejects unknown profiles and reports a missing game folder', async () => {
    writeConfig()
    seedProfiles([makeProfile('alpha')])
    const ctrl = startController()
    await expect(ctrl.playProfile('nobody')).rejects.toThrow('Сначала выберите аккаунт')
    await ctrl.playProfile('alpha')
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Папка игры STALZONE не найдена.')
    )
    expect(m.api.authenticate).not.toHaveBeenCalled()
  })

  it('asks before closing a running client and aborts when declined', async () => {
    readyToPlay({ confirm_before_close: true })
    seedProfiles([makeProfile('alpha')])
    m.findGamePids.mockReturnValue([555])
    const confirm = vi.fn(async () => false)
    const ctrl = startController({ confirm })
    await ctrl.playProfile('alpha')
    expect(confirm).toHaveBeenCalledWith(
      'EXBO Switch',
      'Клиент STALZONE уже запущен. Закрыть его и сменить аккаунт?'
    )
    expect(m.killGameProcesses).not.toHaveBeenCalled()
    expect(m.api.authenticate).not.toHaveBeenCalled()
  })

  it('kills the running client when confirmed and continues launching', async () => {
    const root = readyToPlay({ confirm_before_close: true })
    seedProfiles([makeProfile('alpha')])
    m.findGamePids.mockReturnValue([555])
    m.killGameProcesses.mockResolvedValue([555])
    const ctrl = startController({ confirm: vi.fn(async () => true) })
    await ctrl.playProfile('alpha')
    expect(m.killGameProcesses).toHaveBeenCalledWith(root)
    expect(m.api.authenticate).toHaveBeenCalledTimes(1)
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.runningPid).toBe(4242)
    expect(snapshot.logs.some((l: any) => l.message.includes('Закрываю запущенную игру'))).toBe(
      true
    )
  })

  it('keeps an already running client when multiple instances are allowed', async () => {
    readyToPlay({ confirm_before_close: true, allow_multiple_instances: true })
    seedProfiles([makeProfile('alpha')])
    m.findGamePids.mockReturnValue([555])
    const ctrl = startController()
    await ctrl.playProfile('alpha')
    expect(dialogs.confirm).not.toHaveBeenCalled()
    expect(m.killGameProcesses).not.toHaveBeenCalled()
    expect(m.api.authenticate).toHaveBeenCalledTimes(1)
  })

  it('authenticates, launches and records the running game', async () => {
    const root = readyToPlay({ memory_mb: 4096, server_id: 'stalcraft' })
    seedProfiles([
      makeProfile('alpha', {
        session: 'stored-session',
        display_login: 'Alpha',
        remember_password: true,
        password: 'stored-pw'
      })
    ])
    m.api.authenticate.mockResolvedValue({
      type: 'OK',
      session: 'refreshed-session',
      displayLogin: 'Alpha Pro',
      token: 'secret-token',
      licenseAccepted: true
    })
    m.api.joinGame.mockResolvedValue('game-session')
    m.api.getServer.mockResolvedValue({
      runCommand: '<java>/java/bin/stalzone.exe -Xmx<mem>m exbo.stalcraft.engine.clientcore.Main --session <sess>'
    })
    m.buildLaunchArgs.mockReturnValue([
      'C:\\Game\\stalzonew.exe',
      '--session',
      'game-session',
      '-Dsession=game-session'
    ])
    const ctrl = startController()
    await ctrl.playProfile('alpha')

    expect(m.api.authenticate).toHaveBeenCalledWith('alpha', 'stored-session', 'stored-pw')
    expect(m.api.joinGame).toHaveBeenCalledWith('secret-token', 'alpha')
    expect(m.api.getServer).toHaveBeenCalledWith('secret-token', 'alpha', 'stalcraft')
    expect(m.buildLaunchArgs).toHaveBeenCalledWith(
      expect.stringContaining('stalzone.exe'),
      root,
      'alpha',
      'game-session',
      'Alpha Pro',
      4096
    )
    expect(m.launchGame).toHaveBeenCalledWith(
      expect.objectContaining({ root }),
      ['C:\\Game\\stalzonew.exe', '--session', 'game-session', '-Dsession=game-session']
    )

    const stored = new ProfileStore().get('alpha')
    expect(stored).toMatchObject({
      session: 'refreshed-session',
      display_login: 'Alpha Pro'
    })
    expect(stored?.last_used).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/)
    expect(Math.abs(Date.parse(stored?.last_used ?? '') - Date.now())).toBeLessThan(5 * 60 * 1000)
    expect(JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).last_profile).toBe(
      'alpha'
    )

    const snapshot = ctrl.getSnapshot()
    expect(snapshot.runningPid).toBe(4242)
    expect(snapshot.runningLogin).toBe('alpha')
    expect(snapshot.runningViaSteam).toBe(false)
    expect(snapshot.busy).toBe(false)
    expect(snapshot.busyAction).toBe('')
    expect(snapshot.statusText).toBe('Запускаю Alpha Pro…')
    expect(snapshot.statusColor).toBe(P.YELLOW)
    expect(snapshot.profiles[0]).toMatchObject({
      status: { text: 'Сессия OK', color: P.GREEN },
      running: true,
      hint: 'Игра уже запущена под этим аккаунтом.',
      hintColor: P.GREEN
    })
    const messages = snapshot.logs.map((entry: any) => entry.message)
    expect(messages).toContain('Вход выполнен: Alpha Pro.')
    expect(messages).toContain('Запускаю STALZONE…')
    expect(messages).toContain(
      'Команда: C:\\Game\\stalzonew.exe --session <session-hidden> -Dsession=game-session'
    )
    expect(m.monitorClientLog).toHaveBeenCalledWith(
      root,
      expect.any(Function),
      expect.any(AbortSignal),
      100
    )
  })

  it('handles auth failures without an error dialog', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha')])
    m.api.authenticate.mockResolvedValue({ type: 'WRONG_CREDENTIALS' })
    const ctrl = startController()
    await ctrl.playProfile('alpha')
    expect(dialogs.error).not.toHaveBeenCalled()
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.busy).toBe(false)
    expect(snapshot.runningPid).toBeNull()
    expect(snapshot.statusText).toBe('Не удалось запустить игру')
    expect(snapshot.statusColor).toBe(P.RED)
    expect(snapshot.profiles[0]).toMatchObject({
      status: { text: 'Нужен вход', color: P.RED },
      last_error: 'Неверный логин или пароль.'
    })
    expect(snapshot.logs.some((l: any) => l.message.includes('Не удалось запустить игру: Неверный логин или пароль.'))).toBe(true)
    expect(m.launchGame).not.toHaveBeenCalled()
  })

  it('reports missing token and launch command failures through dialogs', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha')])
    m.api.authenticate.mockResolvedValue({ type: 'OK', session: 's', token: '' })
    const ctrl = startController()
    await ctrl.playProfile('alpha')
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      'Вход выполнен, но сервер не вернул токен'
    )
    expect(m.api.joinGame).not.toHaveBeenCalled()

    m.api.authenticate.mockResolvedValue({ type: 'OK', session: 's', token: 'tok' })
    m.api.getServer.mockResolvedValue({ runCommand: '   ' })
    await ctrl.playProfile('alpha')
    expect(dialogs.error).toHaveBeenLastCalledWith(
      'EXBO Switch',
      'Сервер не выдал команду запуска'
    )
    expect(m.launchGame).not.toHaveBeenCalled()
  })

  it('shows a dialog when launchGame throws a non-auth error', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha')])
    m.api.authenticate.mockResolvedValue({ type: 'OK', session: 's', token: 'tok' })
    m.launchGame.mockImplementation(() => {
      throw new GameError('Не удалось запустить игру: файл не найден')
    })
    const ctrl = startController()
    await ctrl.playProfile('alpha')
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      'Ошибка запуска игры: Не удалось запустить игру: файл не найден'
    )
    expect(ctrl.getSnapshot().runningPid).toBeNull()
    expect(ctrl.getSnapshot().statusText).toBe('Не удалось запустить игру')
  })

  it('switches the bound Steam account before launching and survives Steam errors', async () => {
    readyToPlay()
    const account = steamAccount({ steamid: '76561198000000009', account_name: 'bound' })
    seedProfiles([
      makeProfile('alpha', {
        steam_id: account.steamid,
        steam_account: 'bound',
        steam_persona: 'Bound Persona'
      })
    ])
    m.api.authenticate.mockResolvedValue({ type: 'OK', session: 's', token: 'tok' })
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    m.steam.isRunning.mockReturnValue(false)
    m.steam.switchAccount.mockRejectedValue(new Error('Steam не закрылся'))
    const ctrl = startController()
    await ctrl.playProfile('alpha')
    expect(m.steam.switchAccount).toHaveBeenCalledWith(account.steamid, expect.any(Function))
    expect(m.launchGame).toHaveBeenCalledTimes(1)
    const messages = ctrl.getSnapshot().logs.map((entry: any) => entry.message)
    expect(messages.some((msg) => msg.includes('Steam: Steam не закрылся'))).toBe(true)
    expect(messages.some((msg) => msg.includes('Запускаю без смены Steam-аккаунта.'))).toBe(true)
  })

  it('asks before switching away from a running Steam account and respects auto_switch_steam', async () => {
    readyToPlay()
    const bound = steamAccount({ steamid: '76561198000000009', account_name: 'bound' })
    const other = steamAccount()
    seedProfiles([makeProfile('alpha', { steam_id: bound.steamid })])
    m.api.authenticate.mockResolvedValue({ type: 'OK', session: 's', token: 'tok' })
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([other, bound])
    m.steam.isRunning.mockReturnValue(true)
    m.steam.activeAccount.mockResolvedValue(other)
    const confirm = vi.fn(async () => false)
    const ctrl = startController({ confirm })
    await ctrl.playProfile('alpha')
    expect(confirm).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Переключить Steam на аккаунт Demo Persona (bound)?')
    )
    expect(m.steam.switchAccount).not.toHaveBeenCalled()
    expect(m.launchGame).toHaveBeenCalledTimes(1)
    expect(
      ctrl.getSnapshot().logs.some((l: any) => l.message.includes('Смена Steam-аккаунта отменена'))
    ).toBe(true)
  })

  it('auto_switch_steam skips the prompt when no Steam game is running', async () => {
    readyToPlay({ auto_switch_steam: true })
    const bound = steamAccount({ steamid: '76561198000000009', account_name: 'bound' })
    const other = steamAccount()
    seedProfiles([makeProfile('alpha', { steam_id: bound.steamid })])
    m.api.authenticate.mockResolvedValue({ type: 'OK', session: 's', token: 'tok' })
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([other, bound])
    m.steam.isRunning.mockReturnValue(true)
    m.steam.activeAccount.mockResolvedValue(other)
    m.steam.runningAppId.mockReturnValue(0)
    m.steam.switchAccount.mockResolvedValue(undefined)
    const confirm = vi.fn(async () => false)
    const ctrl = startController({ confirm })
    await ctrl.playProfile('alpha')
    expect(confirm).not.toHaveBeenCalled()
    expect(m.steam.switchAccount).toHaveBeenCalledWith(bound.steamid, expect.any(Function))
    expect(m.launchGame).toHaveBeenCalledTimes(1)
  })

  it('stops the game, aborts monitoring and logs the result', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha')])
    const ctrl = startController()
    m.killGameProcesses.mockResolvedValue([101, 202])
    await ctrl.stopGame()
    expect(m.killGameProcesses).toHaveBeenCalledWith(path.join(home, 'game'))
    let snapshot = ctrl.getSnapshot()
    expect(snapshot.logs.some((l: any) => l.message === 'Остановлены процессы игры: 101, 202.')).toBe(
      true
    )
    expect(snapshot.statusText).toBe('Игра остановлена')
    expect(snapshot.statusColor).toBe(P.MUTED)
    expect(snapshot.runningPid).toBeNull()

    m.killGameProcesses.mockResolvedValue([])
    await ctrl.stopGame()
    snapshot = ctrl.getSnapshot()
    expect(snapshot.logs.some((l: any) => l.message === 'Запущенный процесс STALZONE не найден.')).toBe(
      true
    )
  })

  it('launches STALZONE through Steam under the active Steam account without EXBO auth', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha', { display_login: 'Alpha' })])
    const account = steamAccount()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    m.steam.activeAccount.mockResolvedValue(account)
    m.steam.isRunning.mockReturnValue(true)
    const ctrl = startController()
    await ctrl.playViaSteam('alpha')

    expect(m.steam.launchViaSteam).toHaveBeenCalledWith(1818450, expect.any(Function))
    expect(m.steam.switchAccount).not.toHaveBeenCalled()
    expect(m.api.authenticate).not.toHaveBeenCalled()
    expect(m.api.joinGame).not.toHaveBeenCalled()
    expect(m.api.getServer).not.toHaveBeenCalled()
    expect(m.buildLaunchArgs).not.toHaveBeenCalled()
    expect(m.launchGame).not.toHaveBeenCalled()

    const snapshot = ctrl.getSnapshot()
    expect(snapshot.busy).toBe(false)
    expect(snapshot.busyAction).toBe('')
    expect(snapshot.runningPid).toBeNull()
    expect(snapshot.runningLogin).toBe('alpha')
    expect(snapshot.runningViaSteam).toBe(true)
    expect(snapshot.statusText).toBe('Запускаю Alpha через Steam…')
    expect(snapshot.statusColor).toBe(P.YELLOW)
    expect(snapshot.profiles[0]).toMatchObject({
      running: true,
      hint: 'Игра запущена через Steam.',
      hintColor: P.GREEN
    })
    expect(new ProfileStore().get('alpha')?.last_used).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(m.monitorClientLog).toHaveBeenCalledWith(
      path.join(home, 'game'),
      expect.any(Function),
      expect.any(AbortSignal),
      100
    )
    const messages = snapshot.logs.map((entry: any) => entry.message)
    expect(messages).toContain('Steam: используется Demo Persona (demo_steam).')
    expect(messages).toContain('STALZONE запускается через Steam. Вход EXBO не требуется.')
  })

  it('validates the profile, Steam availability and active account before launching via Steam', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha')])
    const ctrl = startController()
    await expect(ctrl.playViaSteam('nobody')).rejects.toThrow('Сначала выберите аккаунт')
    await ctrl.playViaSteam('alpha')
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Steam не найден на этом компьютере')
    )
    expect(m.steam.launchViaSteam).not.toHaveBeenCalled()

    dialogs.error.mockClear()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([])
    await ctrl.playViaSteam('alpha')
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Steam не запущен или вход в Steam не выполнен')
    )
    expect(m.steam.launchViaSteam).not.toHaveBeenCalled()
  })

  it('asks before switching Steam for a linked account and aborts when declined', async () => {
    readyToPlay()
    const bound = steamAccount({
      steamid: '76561198000000009',
      account_name: 'bound',
      persona_name: 'Bound Persona'
    })
    const other = steamAccount()
    seedProfiles([makeProfile('alpha', { steam_id: bound.steamid })])
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([other, bound])
    m.steam.isRunning.mockReturnValue(true)
    m.steam.activeAccount.mockResolvedValue(other)
    const confirm = vi.fn(async () => false)
    const ctrl = startController({ confirm })
    await ctrl.playViaSteam('alpha')
    expect(confirm).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Переключить Steam на аккаунт Bound Persona (bound)?')
    )
    expect(m.steam.switchAccount).not.toHaveBeenCalled()
    expect(m.steam.launchViaSteam).not.toHaveBeenCalled()
    expect(
      ctrl
        .getSnapshot()
        .logs.some(
          (l: any) => l.message === 'Запуск через Steam отменён: смена Steam-аккаунта отклонена.'
        )
    ).toBe(true)
  })

  it('switches Steam to the linked account and starts a closed Steam before launching', async () => {
    readyToPlay()
    const bound = steamAccount({
      steamid: '76561198000000009',
      account_name: 'bound',
      persona_name: ''
    })
    seedProfiles([makeProfile('alpha', { steam_id: bound.steamid, steam_account: 'bound' })])
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([bound])
    m.steam.activeAccount.mockResolvedValue(bound)
    m.steam.isRunning.mockReturnValue(false)
    const confirm = vi.fn(async () => false)
    const ctrl = startController({ confirm })
    await ctrl.playViaSteam('alpha')
    expect(confirm).not.toHaveBeenCalled()
    expect(m.steam.switchAccount).toHaveBeenCalledWith(bound.steamid, expect.any(Function))
    expect(m.steam.launchViaSteam).toHaveBeenCalledWith(1818450, expect.any(Function))
  })

  it('stops with a hint when the linked Steam account is no longer saved', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha', { steam_id: 'gone' })])
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([steamAccount()])
    m.steam.isRunning.mockReturnValue(true)
    const ctrl = startController()
    await ctrl.playViaSteam('alpha')
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Привязанный Steam-аккаунт больше не сохранён в Steam')
    )
    expect(m.steam.launchViaSteam).not.toHaveBeenCalled()
  })

  it('closes a running client before launching via Steam when confirmed', async () => {
    const root = readyToPlay({ confirm_before_close: true })
    seedProfiles([makeProfile('alpha')])
    const account = steamAccount()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    m.steam.activeAccount.mockResolvedValue(account)
    m.steam.isRunning.mockReturnValue(true)
    m.findGamePids.mockReturnValue([555])
    m.killGameProcesses.mockResolvedValue([555])
    const confirm = vi.fn(async () => true)
    const ctrl = startController({ confirm })
    await ctrl.playViaSteam('alpha')
    expect(confirm).toHaveBeenCalledWith(
      'EXBO Switch',
      'Клиент STALZONE уже запущен. Закрыть его и запустить через Steam?'
    )
    expect(m.killGameProcesses).toHaveBeenCalledWith(root)
    expect(m.steam.launchViaSteam).toHaveBeenCalledTimes(1)
    expect(ctrl.getSnapshot().runningViaSteam).toBe(true)
  })

  it('reports Steam launch failures without leaving busy state', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha')])
    const account = steamAccount()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    m.steam.activeAccount.mockResolvedValue(account)
    m.steam.isRunning.mockReturnValue(true)
    m.steam.launchViaSteam.mockRejectedValue(new Error('Steam не принял команду'))
    const ctrl = startController()
    await ctrl.playViaSteam('alpha')
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.busy).toBe(false)
    expect(snapshot.busyAction).toBe('')
    expect(snapshot.runningViaSteam).toBe(false)
    expect(snapshot.runningLogin).toBe('')
    expect(snapshot.statusText).toBe('Не удалось запустить игру через Steam')
    expect(snapshot.statusColor).toBe(P.RED)
    expect(dialogs.error).toHaveBeenCalledWith('EXBO Switch', 'Steam не принял команду')
  })

  it('tracks the Steam-launched process, handles close and clears state on stop', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha')])
    const account = steamAccount()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    m.steam.activeAccount.mockResolvedValue(account)
    m.steam.isRunning.mockReturnValue(true)
    const ctrl = startController()
    await ctrl.playViaSteam('alpha')
    expect(ctrl.getSnapshot().runningViaSteam).toBe(true)

    // Still inside the grace period and no process yet: keep the pending state.
    clearTimeout((ctrl as any).pollTimer)
    m.findGamePids.mockReturnValue([])
    ;(ctrl as any).pollRunningGame()
    expect(ctrl.getSnapshot().runningViaSteam).toBe(true)

    clearTimeout((ctrl as any).pollTimer)
    m.findGamePids.mockReturnValue([777])
    ;(ctrl as any).pollRunningGame()
    let snapshot = ctrl.getSnapshot()
    expect(snapshot.runningPid).toBe(777)
    expect(snapshot.runningLogin).toBe('alpha')
    expect(snapshot.runningViaSteam).toBe(true)
    expect(snapshot.statusText).toBe('Игра запущена через Steam (alpha)')
    expect(snapshot.statusColor).toBe(P.GREEN)

    clearTimeout((ctrl as any).pollTimer)
    m.findGamePids.mockReturnValue([])
    ;(ctrl as any).pollRunningGame()
    snapshot = ctrl.getSnapshot()
    expect(snapshot.runningPid).toBeNull()
    expect(snapshot.runningLogin).toBe('')
    expect(snapshot.runningViaSteam).toBe(false)
    expect(snapshot.logs.some((l: any) => l.message === 'STALZONE закрыт (был alpha).')).toBe(true)

    await ctrl.playViaSteam('alpha')
    clearTimeout((ctrl as any).pollTimer)
    m.killGameProcesses.mockResolvedValue([])
    await ctrl.stopGame()
    snapshot = ctrl.getSnapshot()
    expect(snapshot.runningViaSteam).toBe(false)
    expect(snapshot.runningLogin).toBe('')
  })

  it('warns when Steam never spawns the game within the grace period', async () => {
    readyToPlay()
    seedProfiles([makeProfile('alpha')])
    const account = steamAccount()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    m.steam.activeAccount.mockResolvedValue(account)
    m.steam.isRunning.mockReturnValue(true)
    const ctrl = startController()
    await ctrl.playViaSteam('alpha')
    clearTimeout((ctrl as any).pollTimer)
    ;(ctrl as any).steamLaunchDeadline = Date.now() - 1
    m.findGamePids.mockReturnValue([])
    ;(ctrl as any).pollRunningGame()
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.runningViaSteam).toBe(false)
    expect(snapshot.runningLogin).toBe('')
    expect(snapshot.statusText).toBe('Игра не запустилась через Steam')
    expect(snapshot.statusColor).toBe(P.RED)
    expect(
      snapshot.logs.some(
        (l: any) => l.message === 'STALZONE не появился после запуска через Steam (alpha).'
      )
    ).toBe(true)
  })

  it('launches STALZONE under a chosen Steam account and switches when needed', async () => {
    readyToPlay({ auto_switch_steam: false })
    const polaris = steamAccount({
      steamid: '76561198000000001',
      account_name: 'demo_polaris',
      persona_name: 'Polaris'
    })
    const vega = steamAccount({
      steamid: '76561198000000002',
      account_name: 'demo_vega',
      persona_name: 'Vega',
      most_recent: false,
      auto_login: false
    })
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([vega, polaris])
    m.steam.sortedAccounts.mockImplementation((accounts: any[]) =>
      [...accounts].sort((a, b) => Number(b.most_recent) - Number(a.most_recent))
    )
    m.steam.activeAccount.mockResolvedValue(polaris)
    m.steam.isRunning.mockReturnValue(true)
    const confirm = vi.fn(async () => true)
    const ctrl = startController({ confirm })
    await ctrl.playSteamAccount(vega.steamid)

    expect(confirm).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Переключить Steam на аккаунт Vega (demo_vega)?')
    )
    expect(m.steam.switchAccount).toHaveBeenCalledWith(vega.steamid, expect.any(Function))
    expect(m.steam.launchViaSteam).toHaveBeenCalledWith(1818450, expect.any(Function))
    expect(m.api.authenticate).not.toHaveBeenCalled()
    expect(m.launchGame).not.toHaveBeenCalled()
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.busy).toBe(false)
    expect(snapshot.busySteamId).toBe('')
    expect(snapshot.runningViaSteam).toBe(true)
    expect(snapshot.runningSteamId).toBe(vega.steamid)
    expect(snapshot.runningLogin).toBe('')
    expect(snapshot.statusText).toBe('Запускаю Vega через Steam…')
    await vi.waitFor(() => {
      expect(ctrl.getSnapshot().steam.accounts.map((a) => a.steamid)).toEqual([
        polaris.steamid,
        vega.steamid
      ])
    })
    const messages = snapshot.logs.map((entry: any) => entry.message)
    expect(messages).toContain(
      'Запускаю STALZONE через Steam под Steam-аккаунтом Vega (demo_vega)…'
    )
    expect(messages).toContain('STALZONE запускается через Steam. Вход EXBO не требуется.')
  })

  it('launches directly when Steam already runs under the chosen account', async () => {
    readyToPlay({ auto_switch_steam: false })
    const vega = steamAccount({
      steamid: '76561198000000002',
      account_name: 'demo_vega',
      persona_name: 'Vega'
    })
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([vega])
    m.steam.activeAccount.mockResolvedValue(vega)
    m.steam.isRunning.mockReturnValue(true)
    const confirm = vi.fn(async () => true)
    const ctrl = startController({ confirm })
    await ctrl.playSteamAccount(vega.steamid)

    expect(confirm).not.toHaveBeenCalled()
    expect(m.steam.switchAccount).not.toHaveBeenCalled()
    expect(m.steam.launchViaSteam).toHaveBeenCalledWith(1818450, expect.any(Function))
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.runningSteamId).toBe(vega.steamid)
    expect(snapshot.logs.map((l: any) => l.message)).toContain(
      'Steam: используется Vega (demo_vega).'
    )
  })

  it('aborts playSteamAccount when the account switch is declined', async () => {
    readyToPlay({ auto_switch_steam: false })
    const polaris = steamAccount({
      steamid: '76561198000000001',
      account_name: 'demo_polaris',
      persona_name: 'Polaris'
    })
    const vega = steamAccount({
      steamid: '76561198000000002',
      account_name: 'demo_vega',
      persona_name: 'Vega'
    })
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([polaris, vega])
    m.steam.activeAccount.mockResolvedValue(polaris)
    m.steam.isRunning.mockReturnValue(true)
    const confirm = vi.fn(async () => false)
    const ctrl = startController({ confirm })
    await ctrl.playSteamAccount(vega.steamid)

    expect(confirm).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Переключить Steam на аккаунт Vega (demo_vega)?')
    )
    expect(m.steam.switchAccount).not.toHaveBeenCalled()
    expect(m.steam.launchViaSteam).not.toHaveBeenCalled()
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.busy).toBe(false)
    expect(snapshot.runningViaSteam).toBe(false)
    expect(snapshot.logs.map((l: any) => l.message)).toContain(
      'Запуск через Steam отменён: смена Steam-аккаунта отклонена.'
    )
  })

  it('reports missing Steam or an unknown Steam account for playSteamAccount', async () => {
    readyToPlay()
    const ctrl = startController()
    await ctrl.playSteamAccount('76561198000000002')
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      expect.stringContaining('Steam не найден на этом компьютере')
    )
    dialogs.error.mockClear()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([steamAccount()])
    await ctrl.playSteamAccount('missing')
    expect(dialogs.error).toHaveBeenCalledWith(
      'EXBO Switch',
      'Этот Steam-аккаунт больше не сохранён в Steam.'
    )
    expect(m.steam.launchViaSteam).not.toHaveBeenCalled()
  })

  it('marks a profile bound to the Steam account as running', async () => {
    const root = readyToPlay()
    const bound = steamAccount({
      steamid: '76561198000000009',
      account_name: 'bound_demo',
      persona_name: 'Bound Demo'
    })
    seedProfiles([
      makeProfile('alpha', {
        steam_id: bound.steamid,
        steam_account: 'bound_demo',
        steam_persona: 'Bound Demo'
      })
    ])
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([bound])
    m.steam.activeAccount.mockResolvedValue(bound)
    m.steam.isRunning.mockReturnValue(true)
    const ctrl = startController()
    await ctrl.playSteamAccount(bound.steamid)

    const snapshot = ctrl.getSnapshot()
    expect(snapshot.runningLogin).toBe('alpha')
    expect(snapshot.runningSteamId).toBe(bound.steamid)
    expect(snapshot.profiles[0]).toMatchObject({
      running: true,
      hint: 'Игра запущена через Steam.'
    })
    expect(new ProfileStore().get('alpha')?.last_used).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(m.findGamePids).toHaveBeenCalledWith(root)
  })
})

// ---------------------------------------------------------------------------
// Settings / HWID
// ---------------------------------------------------------------------------
describe('AppController settings and HWID', () => {
  it('rejects a game_root that is not a STALZONE install', async () => {
    writeConfig()
    const ctrl = startController()
    const before = ctrl.getSnapshot().config
    await expect(
      ctrl.saveSettings({
        ...before,
        game_root: path.join(home, 'empty-folder')
      } as any)
    ).rejects.toThrow('Эта папка не похожа на установку STALZONE')
    expect(ctrl.getSnapshot().config.game_root).toBe(path.join(home, 'game'))
  })

  it('normalizes, persists and applies settings', async () => {
    writeConfig()
    const gameRoot = makeFakeGame(path.join(home, 'custom-game'))
    m.detectGame.mockImplementation((cfg: any) =>
      cfg.game_root === gameRoot ? { root: gameRoot, isValid: () => true } : null
    )
    const ctrl = startController()
    await ctrl.saveSettings({
      game_root: ` ${gameRoot} `,
      launcher_root: 'E:\\Games\\EXBO',
      endpoint: 'https://launcher.stalcraftx.ru',
      memory_mb: 4100,
      auto_refresh_on_start: true,
      allow_multiple_instances: true,
      confirm_before_close: true,
      auto_switch_steam: true,
      stalzone_token: '  token-123  ',
      emission_region: ' EU ',
      emission_enabled: true,
      emission_notify: true,
      storm_region: 'mars',
      storm_enabled: true,
      storm_notify: false
    } as any)

    const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(saved).toMatchObject({
      game_root: gameRoot,
      launcher_root: 'E:\\Games\\EXBO',
      endpoint: 'https://launcher.stalcraftx.ru',
      memory_mb: 4096,
      auto_refresh_on_start: true,
      allow_multiple_instances: true,
      confirm_before_close: true,
      auto_switch_steam: true,
      emission_region: 'eu',
      emission_enabled: true,
      emission_notify: true,
      storm_region: 'ru',
      storm_enabled: true,
      storm_notify: false
    })
    expect(saved.stalzone_token).toBeUndefined()
    const savedToken = fs.readFileSync(path.join(home, 'stalzone.dat'))
    expect(savedToken.length).toBeGreaterThan(0)
    expect(savedToken.toString('utf8')).not.toContain('token-123')
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.config.has_stalzone_token).toBe(true)
    expect(JSON.stringify(snapshot)).not.toContain('token-123')
    expect(snapshot.config.memory_mb).toBe(4096)
    expect(snapshot.chips.game).toMatchObject({ text: '●  Игра готова', color: P.GREEN })
    expect(snapshot.endpointLabel).toBe('launcher.stalcraftx.ru')
    expect(snapshot.logs.some((l: any) => l.message === 'Настройки сохранены.')).toBe(true)
    // First poll after enabling picks up the new STALZONE token/region.
    await vi.waitFor(() =>
      expect(m.fetchEmission).toHaveBeenCalledWith('token-123', 'eu')
    )
    expect(m.fetchStorm).toHaveBeenCalledWith('ru')
  })

  it('recomputes and persists the HWID', async () => {
    writeConfig({ hwid: '' })
    const ctrl = startController()
    expect(ctrl.getSnapshot().chips.hwid).toMatchObject({ text: '●  HWID не готов', color: P.YELLOW })
    const value = 'c'.repeat(80)
    m.computeHwid.mockReturnValue(value)
    const result = await ctrl.recomputeHwid()
    expect(result).toEqual({ value })
    expect(ctrl.getSnapshot().config.hwid).toBe(value)
    expect(ctrl.getSnapshot().chips.hwid).toMatchObject({ text: '●  HWID готов', color: P.GREEN })
    expect(JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).hwid).toBe(value)
    expect(ctrl.getSnapshot().logs.some((l: any) => l.message === 'Аппаратный ID пересчитан.')).toBe(
      true
    )
  })

  it('detects the game folder via config', () => {
    writeConfig()
    m.detectGame.mockReturnValue({ root: 'E:\\Games\\STALZONE', isValid: () => true } as any)
    const ctrl = startController()
    expect(ctrl.detectGameFolder()).toBe('E:\\Games\\STALZONE')
    m.detectGame.mockReturnValue(null)
    expect(ctrl.detectGameFolder()).toBeNull()
  })

  it('saves appearance preferences and cosmetic selection', async () => {
    writeConfig({ game_root: '' })
    const ctrl = startController()
    const base = ctrl.getSnapshot().config
    await ctrl.saveSettings({
      ...base,
      theme: 'dark',
      background: 'classic',
      bg_dim: 120,
      bg_blur: -3,
      bg_muted: true,
      glass_panels: true,
      snow_effect: '',
      frame: '',
      title: ''
    } as any)
    const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(saved).toMatchObject({
      theme: 'dark',
      background: 'classic',
      bg_dim: 80,
      bg_blur: 0,
      bg_muted: true,
      glass_panels: true,
      snow_effect: ''
    })
    expect(ctrl.getSnapshot().cosmetics).toEqual({ unlocked: [], frame: '', title: '' })
  })

  it('rejects locked or unknown cosmetics and allows unlocked ones', async () => {
    writeConfig({ game_root: '' })
    new RewardsStore().addUnlocked([
      'new-year-night',
      'aurora',
      'snow-first',
      'frame-snowflake',
      'title-polar-explorer'
    ])
    const ctrl = startController()
    const base = ctrl.getSnapshot().config

    for (const patch of [
      { theme: 'polar-night' },
      { background: 'northern-lights' },
      { background: 'bg-unknown' },
      { theme: 'no-such-theme' },
      { snow_effect: 'snow-blizzard' },
      { snow_effect: 'no-such-snow' },
      { frame: 'frame-aurora' },
      { frame: 'no-such-frame' },
      { title: 'title-january-legend' },
      { title: 'no-such-title' }
    ]) {
      await expect(ctrl.saveSettings({ ...base, ...patch } as any)).rejects.toThrow()
    }
    expect(JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).theme).toBe('dark')
    expect(ctrl.getSnapshot().cosmetics).toEqual({
      unlocked: [
        'new-year-night',
        'aurora',
        'snow-first',
        'frame-snowflake',
        'title-polar-explorer'
      ],
      frame: '',
      title: ''
    })

    await ctrl.saveSettings({
      ...base,
      theme: 'new-year-night',
      background: 'aurora',
      snow_effect: 'snow-first',
      frame: 'frame-snowflake',
      title: 'title-polar-explorer'
    } as any)
    expect(ctrl.getSnapshot().config).toMatchObject({
      theme: 'new-year-night',
      background: 'aurora',
      snow_effect: 'snow-first'
    })
    expect(ctrl.getSnapshot().cosmetics).toMatchObject({
      frame: 'frame-snowflake',
      title: 'title-polar-explorer'
    })

    // Keeping an already unlocked selection is fine, clearing is fine too.
    await ctrl.saveSettings({
      ...ctrl.getSnapshot().config,
      frame: '',
      title: ''
    } as any)
    expect(ctrl.getSnapshot().cosmetics).toMatchObject({ frame: '', title: '' })
  })

  it('validates and stores custom backgrounds with delete and limit handling', async () => {
    writeConfig({ game_root: '' })
    const ctrl = startController()
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0x01, 0x11, 0x00,
      0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9
    ])

    await expect(
      ctrl.saveBackground({ name: 'bad', bytes: Uint8Array.from([1, 2, 3]), suggested_dim: 10 })
    ).rejects.toThrow('JPEG')
    await expect(
      ctrl.saveBackground({ name: 'empty', bytes: new Uint8Array(), suggested_dim: 10 })
    ).rejects.toThrow('Пустой')

    const entries = await ctrl.saveBackground({
      name: '  Мой\u0000 фон  ',
      bytes: jpeg,
      suggested_dim: 200
    })
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      name: 'Мой фон',
      width: 3,
      height: 2,
      bytes: jpeg.length,
      suggested_dim: 80
    })
    const id = entries[0].id
    expect(fs.existsSync(path.join(home, 'backgrounds', `${id}.jpg`))).toBe(true)
    expect(Array.from(await ctrl.getBackgroundImage(id))).toEqual(Array.from(jpeg))
    expect(ctrl.getSnapshot().config.custom_backgrounds).toEqual(entries)

    await expect(ctrl.getBackgroundImage('bg-ffffffff')).rejects.toThrow('не найден')

    await ctrl.saveSettings({
      ...ctrl.getSnapshot().config,
      background: `custom:${id}`,
      bg_dim: entries[0].suggested_dim
    } as any)
    expect(ctrl.getSnapshot().config.background).toBe(`custom:${id}`)

    const afterDelete = await ctrl.deleteBackground(id)
    expect(afterDelete).toEqual([])
    expect(ctrl.getSnapshot().config.background).toBe('theme')
    expect(fs.existsSync(path.join(home, 'backgrounds', `${id}.jpg`))).toBe(false)
    await expect(ctrl.deleteBackground(id)).rejects.toThrow('не найден')

    for (let index = 0; index < 5; index++) {
      await ctrl.saveBackground({ name: `Фон ${index + 1}`, bytes: jpeg, suggested_dim: 10 })
    }
    await expect(
      ctrl.saveBackground({ name: 'Лишний', bytes: jpeg, suggested_dim: 10 })
    ).rejects.toThrow('не больше 5')
    expect(ctrl.getSnapshot().config.custom_backgrounds).toHaveLength(5)
  })

  it('cleans up orphaned background files and missing entries at startup', async () => {
    const presentId = 'bg-abcdef'
    writeConfig({
      game_root: '',
      background: `custom:${presentId}`,
      custom_backgrounds: [
        {
          id: presentId,
          name: 'Потерянный',
          added_at: '2026-12-30T00:00:00+00:00',
          width: 3,
          height: 2,
          bytes: 23,
          suggested_dim: 10
        }
      ]
    })
    fs.mkdirSync(path.join(home, 'backgrounds'), { recursive: true })
    fs.writeFileSync(path.join(home, 'backgrounds', 'bg-999999.jpg'), 'orphan')
    const ctrl = startController()
    expect(ctrl.getSnapshot().config.custom_backgrounds).toEqual([])
    expect(ctrl.getSnapshot().config.background).toBe('theme')
    expect(fs.existsSync(path.join(home, 'backgrounds', 'bg-999999.jpg'))).toBe(false)

    controller?.dispose()
    controller = null
    writeConfig({ game_root: '' })
    fs.mkdirSync(path.join(home, 'backgrounds'), { recursive: true })
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0x01, 0x11, 0x00,
      0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9
    ])
    const store = new BackgroundStore()
    store.write('bg-123456', jpeg)
    writeConfig({
      game_root: '',
      background: 'custom:bg-123456',
      custom_backgrounds: [
        {
          id: 'bg-123456',
          name: 'Живой',
          added_at: '2026-12-30T00:00:00+00:00',
          width: 3,
          height: 2,
          bytes: jpeg.length,
          suggested_dim: 10
        }
      ]
    })
    const restarted = startController()
    expect(restarted.getSnapshot().config.custom_backgrounds).toHaveLength(1)
    expect(restarted.getSnapshot().config.background).toBe('custom:bg-123456')
  })

  it('reports emission/storm refresh preconditions', () => {
    writeConfig({ emission_enabled: false, storm_enabled: false })
    const ctrl = startController()
    expect(ctrl.refreshEmission()).toEqual({ openSettings: true })
    expect(ctrl.refreshStorm()).toEqual({ openSettings: true })

    controller?.dispose()
    writeConfig({
      emission_enabled: true,
      emission_region: 'eu',
      stalzone_token: 'tok',
      storm_enabled: true,
      storm_region: 'eu'
    })
    const enabled = startController()
    expect(enabled.refreshEmission()).toEqual({ openSettings: false })
    expect(enabled.refreshStorm()).toEqual({ openSettings: false })
    expect(m.fetchEmission).toHaveBeenCalledWith('tok', 'eu')
    expect(m.fetchStorm).toHaveBeenCalledWith('eu')
  })
})

// ---------------------------------------------------------------------------
// Steam helpers
// ---------------------------------------------------------------------------
describe('AppController Steam integration', () => {
  it('returns minimal dialog state and choices when Steam is unavailable', async () => {
    writeConfig()
    const ctrl = startController()
    expect(await ctrl.getSteamDialogState()).toEqual({
      available: false,
      accounts: [],
      activeId: '',
      running: false
    })
    expect(await ctrl.getSteamChoices()).toEqual([
      { value: '', label: 'Не привязывать Steam-аккаунт', account: null }
    ])
  })

  it('lists sorted Steam accounts with derived display fields', async () => {
    writeConfig()
    const demo = steamAccount()
    const bob = steamAccount({
      steamid: '76561198000000002',
      account_name: 'bob',
      persona_name: '',
      most_recent: false
    })
    seedProfiles([makeProfile('alpha', { steam_id: demo.steamid })])
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([bob, demo])
    m.steam.activeAccount.mockResolvedValue(demo)
    m.steam.isRunning.mockReturnValue(true)
    const ctrl = startController()
    const state = await ctrl.getSteamDialogState()
    expect(state.available).toBe(true)
    expect(state.activeId).toBe(demo.steamid)
    expect(state.running).toBe(true)
    expect(state.accounts.map((a) => a.steamid)).toEqual([bob.steamid, demo.steamid])
    expect(state.accounts[0]).toMatchObject({
      label: 'bob',
      display_name: 'bob',
      initials: 'ST'
    })
    expect(state.accounts[1]).toMatchObject({
      label: 'Demo Persona (demo_steam)',
      display_name: 'Demo Persona'
    })

    const choices = await ctrl.getSteamChoices('alpha')
    expect(choices.map((c) => c.label)).toEqual([
      'Не привязывать Steam-аккаунт',
      'bob',
      'Demo Persona (demo_steam)'
    ])
    expect(choices[2].account?.steamid).toBe(demo.steamid)
  })

  it('exposes the Steam dialog state in snapshots', async () => {
    writeConfig()
    const demo = steamAccount()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([demo])
    m.steam.activeAccount.mockResolvedValue(demo)
    m.steam.isRunning.mockReturnValue(true)
    const ctrl = startController()
    await vi.waitFor(() => expect(ctrl.getSnapshot().steam.accounts).toHaveLength(1))
    const state = ctrl.getSnapshot().steam
    expect(state).toMatchObject({ available: true, activeId: demo.steamid, running: true })
    expect(state.accounts[0]).toMatchObject({
      steamid: demo.steamid,
      label: 'Demo Persona (demo_steam)',
      display_name: 'Demo Persona',
      initials: 'ST'
    })
  })

  it('adds a missing bound account to Steam choices and deduplicates names', async () => {
    writeConfig()
    const a1 = steamAccount({ steamid: '76561198000000001', account_name: 'Same', persona_name: '' })
    const a2 = steamAccount({ steamid: '76561198000000002', account_name: 'Same', persona_name: '' })
    seedProfiles([
      makeProfile('alpha', {
        steam_id: '999',
        steam_account: 'lost',
        steam_persona: ''
      })
    ])
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([a1, a2])
    const ctrl = startController()
    const choices = await ctrl.getSteamChoices('alpha')
    expect(choices.map((c) => c.label)).toEqual([
      'Не привязывать Steam-аккаунт',
      'Same',
      'Same · 0002',
      'lost (не сохранён)'
    ])
    expect(choices[3].account).toMatchObject({
      steamid: '999',
      account_name: 'lost'
    })
  })

  it('switches, prepares login and opens Steam with logging', async () => {
    writeConfig()
    const account = steamAccount()
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    m.steam.accountById.mockReturnValue(account)
    const ctrl = startController()
    await ctrl.steamSwitch(account.steamid)
    expect(m.steam.switchAccount).toHaveBeenCalledWith(account.steamid, expect.any(Function))
    let messages = ctrl.getSnapshot().logs.map((entry: any) => entry.message)
    expect(messages).toContain('Steam: переключён на Demo Persona (demo_steam).')

    await ctrl.steamPrepareLogin()
    expect(m.steam.prepareLogin).toHaveBeenCalledWith(expect.any(Function))
    await ctrl.steamOpenMain()
    expect(m.steam.openSteam).toHaveBeenCalledWith(expect.any(Function))
    messages = ctrl.getSnapshot().logs.map((entry: any) => entry.message)
    expect(messages).toContain('Steam: открыт экран входа.')
  })

  it('links, rebinds and unlinks Steam accounts', async () => {
    writeConfig()
    const account = steamAccount()
    seedProfiles([
      makeProfile('alpha', {
        steam_id: 'old',
        steam_account: 'old_account',
        steam_persona: 'Old Persona'
      })
    ])
    m.steam.readAccounts.mockResolvedValue([account])
    const ctrl = startController()

    await expect(ctrl.steamLink('ghost', account.steamid)).rejects.toThrow(
      'Сначала выберите аккаунт'
    )
    await expect(ctrl.steamLink('alpha', 'missing-id')).rejects.toThrow(
      'Steam-аккаунт не найден.'
    )

    const linked = await ctrl.steamLink('alpha', account.steamid)
    expect(linked.message).toBe(
      'alpha будет использовать Steam-аккаунт Demo Persona (demo_steam).'
    )
    expect(new ProfileStore().get('alpha')).toMatchObject({
      steam_id: account.steamid,
      steam_account: 'demo_steam',
      steam_persona: 'Demo Persona'
    })

    // Passing the same id again unlinks.
    const same = await ctrl.steamLink('alpha', account.steamid)
    expect(same.message).toBe('Steam отвязан от alpha.')
    expect(new ProfileStore().get('alpha')).toMatchObject({
      steam_id: '',
      steam_account: '',
      steam_persona: ''
    })

    // Null steamid also unlinks.
    await ctrl.steamLink('alpha', null)
    expect(new ProfileStore().get('alpha')?.steam_id).toBe('')
  })

  it('updates the Steam chip from the active account', async () => {
    writeConfig()
    const account = steamAccount({ persona_name: 'Очень_длинное_имя_игрока' })
    m.steam.available.mockReturnValue(true)
    m.steam.readAccounts.mockResolvedValue([account])
    m.steam.activeAccount.mockResolvedValue(account)
    m.steam.isRunning.mockReturnValue(false)
    const ctrl = startController()
    await vi.waitFor(() =>
      expect(ctrl.getSnapshot().chips.steam.text).toMatch(/^● {2}Steam: /)
    )
    expect(ctrl.getSnapshot().chips.steam).toMatchObject({
      text: '●  Steam: Очень_длинное… (выкл)',
      color: P.YELLOW,
      ok: false
    })

    controller?.dispose()
    m.steam.isRunning.mockReturnValue(true)
    const running = startController()
    await vi.waitFor(() =>
      expect(running.getSnapshot().chips.steam).toMatchObject({
        color: P.GREEN,
        ok: true
      })
    )
    expect(running.getSnapshot().chips.steam.text).toBe('●  Steam: Очень_длинное…')
  })
})

// ---------------------------------------------------------------------------
// Watchers
// ---------------------------------------------------------------------------
describe('AppController emission watcher', () => {
  it('logs and notifies when an emission is active, then when it ends', async () => {
    writeConfig({
      emission_enabled: true,
      emission_notify: true,
      stalzone_token: 'tok'
    })
    const now = Date.now()
    const start = new Date(now - 10 * 60_000)
    const end = new Date(start.getTime() + 4 * 60_000)
    const active = parsePayload({
      currentStart: start.toISOString(),
      previousStart: null,
      previousEnd: null
    })
    const ended = parsePayload({
      currentStart: null,
      previousStart: start.toISOString(),
      previousEnd: end.toISOString()
    })
    m.fetchEmission.mockResolvedValueOnce(active)
    const ctrl = startController()
    await vi.waitFor(() =>
      expect(
        ctrl.getSnapshot().logs.some((l: any) => l.message.startsWith('⚡ Выброс уже идёт: начался в'))
      ).toBe(true)
    )
    expect(m.fetchEmission).toHaveBeenCalledWith('tok', 'ru')
    expect(m.toast).toHaveBeenCalledWith(
      '⚡ Выброс уже идёт',
      expect.stringContaining('Выброс начался в'),
      { sound: true }
    )

    m.fetchEmission.mockResolvedValueOnce(ended)
    ;(ctrl as any).emissionWaiter.wake()
    await vi.waitFor(() =>
      expect(
        ctrl.getSnapshot().logs.some((l: any) => l.message === 'Выброс закончился: длился 4 мин.')
      ).toBe(true)
    )
    expect(m.toast).toHaveBeenCalledWith(
      'Выброс закончился',
      'Длился 4 мин. Можно выходить из укрытия.',
      { sound: true }
    )
  })

  it('logs emission API errors once per distinct message', async () => {
    writeConfig({
      emission_enabled: true,
      emission_notify: false,
      stalzone_token: 'tok'
    })
    m.fetchEmission.mockRejectedValue(new Error('HTTP 500'))
    const ctrl = startController()
    await vi.waitFor(() =>
      expect(
        ctrl.getSnapshot().logs.some((l: any) => l.message === 'Статус выброса недоступен: HTTP 500')
      ).toBe(true)
    )
    expect(m.toast).not.toHaveBeenCalled()
  })

  it('handles the first quiet poll and settings resets', async () => {
    const gameRoot = makeFakeGame(path.join(home, 'game'))
    writeConfig({
      game_root: gameRoot,
      emission_enabled: true,
      stalzone_token: 'tok',
      emission_notify: true
    })
    const quiet = parsePayload({ currentStart: null, previousStart: null, previousEnd: null })
    m.fetchEmission.mockResolvedValueOnce(quiet)
    const ctrl = startController()
    await vi.waitFor(() =>
      expect(
        ctrl
          .getSnapshot()
          .logs.some((l: any) => l.message === 'Выброс: сейчас тишина, прошлых выбросов в API нет.')
      ).toBe(true)
    )
    expect(m.toast).not.toHaveBeenCalled()

    // Settings change wakes the watcher with the new token/region immediately.
    m.fetchEmission.mockImplementation(m.pending)
    await ctrl.saveSettings({
      ...ctrl.getSnapshot().config,
      stalzone_token: 'new-token',
      emission_region: 'eu'
    } as any)
    await vi.waitFor(() => expect(m.fetchEmission).toHaveBeenCalledWith('new-token', 'eu'))
  })
})

describe('AppController snowstorm watcher', () => {
  function payload(nowMs: number, region: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      server_time: nowMs,
      regions: {
        RU: {
          known: true,
          fresh: true,
          agent_online: true,
          game_connected: true,
          updated_at: nowMs - 1000,
          phase: null,
          started_at: null,
          expected_end_at: null,
          forecast_at: null,
          last_started_at: nowMs - 150 * 60_000,
          last_ended_at: nowMs - 90 * 60_000,
          phase_changed_at: nowMs - 90 * 60_000,
          ...region
        }
      }
    }
  }

  it('logs live phase transitions and sends storm notifications', async () => {
    writeConfig({
      emission_enabled: false,
      storm_enabled: true,
      storm_notify: true
    })
    let nowMs = Date.now()
    const idle = parseStatus(payload(nowMs), 'ru')
    const preparing = parseStatus(
      payload(nowMs, {
        phase: 'PREPARATION',
        started_at: nowMs - 10_000,
        expected_end_at: nowMs + 5 * 60_000,
        forecast_at: nowMs + 2_000,
        phase_changed_at: nowMs - 10_000
      }),
      'ru'
    )
    const active = parseStatus(
      payload(nowMs, {
        phase: 'ACTIVE',
        started_at: nowMs - 5_000,
        expected_end_at: nowMs + 29 * 60_000,
        forecast_at: null,
        phase_changed_at: nowMs - 5_000
      }),
      'ru'
    )
    m.fetchStorm.mockResolvedValueOnce(idle)
    const ctrl = startController()
    await vi.waitFor(() =>
      expect(
        ctrl
          .getSnapshot()
          .logs.some((l: any) =>
            l.message.startsWith('❄ Снежная буря: сейчас тишина, последняя закончилась')
          )
      ).toBe(true)
    )
    expect(m.fetchStorm).toHaveBeenCalledWith('ru')
    expect(m.toast).not.toHaveBeenCalled()

    m.fetchStorm.mockResolvedValueOnce(preparing)
    ;(ctrl as any).stormWaiter.wake()
    await vi.waitFor(() =>
      expect(
        ctrl
          .getSnapshot()
          .logs.some((l: any) =>
            l.message.startsWith('❄ Приближается снежная буря: начнётся через')
          )
      ).toBe(true)
    )
    expect(m.toast).toHaveBeenCalledWith(
      '❄ Приближается снежная буря',
      expect.stringContaining('Успейте укрыться!'),
      { sound: true }
    )

    m.fetchStorm.mockResolvedValueOnce(active)
    ;(ctrl as any).stormWaiter.wake()
    await vi.waitFor(() =>
      expect(
        ctrl
          .getSnapshot()
          .logs.some(
            (l: any) =>
              l.message === '❄ Снежная буря началась: метель усиливается, продлится ~30 мин.'
          )
      ).toBe(true)
    )
    // PREPARATION → ACTIVE does not duplicate the "started" toast.
    expect(m.toast.mock.calls.filter((call) => call[0] === '❄ Снежная буря началась')).toHaveLength(0)
    expect(ctrl.getSnapshot().storm).toBeTruthy()
    expect(m.toast).toHaveBeenCalledTimes(1)

    nowMs = Date.now()
    const ended = parseStatus(
      payload(nowMs, {
        phase: null,
        started_at: null,
        expected_end_at: null,
        forecast_at: null,
        last_started_at: nowMs - 10_000,
        last_ended_at: nowMs - 2_000,
        phase_changed_at: nowMs - 2_000
      }),
      'ru'
    )
    m.fetchStorm.mockResolvedValueOnce(ended)
    ;(ctrl as any).stormWaiter.wake()
    await vi.waitFor(() =>
      expect(
        ctrl
          .getSnapshot()
          .logs.some((l: any) => l.message.startsWith('❄ Снежная буря закончилась: длилась'))
      ).toBe(true)
    )
    expect(m.toast).toHaveBeenCalledWith(
      '❄ Снежная буря закончилась',
      expect.stringContaining('Метель стихла. Длилась'),
      { sound: true }
    )
  })

  it('logs tracker errors without notifying', async () => {
    writeConfig({
      emission_enabled: false,
      storm_enabled: true,
      storm_notify: true
    })
    m.fetchStorm.mockRejectedValue(new Error('tracker timeout'))
    const ctrl = startController()
    await vi.waitFor(() =>
      expect(
        ctrl
          .getSnapshot()
          .logs.some((l: any) => l.message === 'Статус снежной бури недоступен: tracker timeout')
      ).toBe(true)
    )
    expect(m.toast).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// Auto-update integration
// ---------------------------------------------------------------------------
describe('AppController updates', () => {
  it('creates the updater on start, runs a silent auto-check and forwards onChange/log', () => {
    writeConfig({ auto_check_updates: true, skipped_update_version: '1.2.0' })
    const ctrl = startController(
      {},
      { updateTarget: { supported: true, targetExe: 'E:\\Apps\\ExboSwitch.exe' } }
    )
    expect(m.updater.constructor).toHaveBeenCalledTimes(1)
    const options = m.updater.constructor.mock.calls[0][0]
    expect(options).toMatchObject({
      currentVersion: APP_VERSION,
      workDir: path.join(home, 'updates'),
      autoCheck: true,
      skippedVersion: '1.2.0',
      installSupported: true,
      targetExe: 'E:\\Apps\\ExboSwitch.exe'
    })
    expect(typeof options.onChange).toBe('function')
    expect(typeof options.log).toBe('function')
    expect(m.updater.check).toHaveBeenCalledWith({ silent: true })
    expect(ctrl.getSnapshot().update).toMatchObject({
      status: 'idle',
      currentVersion: APP_VERSION,
      autoCheck: true,
      installSupported: true
    })

    m.updater.view = availableUpdate()
    options.onChange()
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.update).toMatchObject({
      status: 'available',
      latestVersion: '1.2.0',
      releaseName: 'EXBO Switch 1.2.0 — автообновление'
    })
    expect(snapshots[snapshots.length - 1].update.status).toBe('available')

    options.log('Проверка журнала обновлений', 'warn')
    expect(
      ctrl
        .getSnapshot()
        .logs.some(
          (entry: any) => entry.message === 'Проверка журнала обновлений' && entry.level === 'warn'
        )
    ).toBe(true)
    expect(m.toast).not.toHaveBeenCalled()
  })

  it('respects auto_check_updates=false and keeps install support in the snapshot', () => {
    writeConfig({ auto_check_updates: false })
    const ctrl = startController()
    expect(m.updater.constructor.mock.calls[0][0].autoCheck).toBe(false)
    expect(m.updater.check).not.toHaveBeenCalled()
    expect(ctrl.getSnapshot().update).toMatchObject({
      status: 'idle',
      autoCheck: false,
      installSupported: false
    })
  })

  it('manual check clears a skipped version, calls a non-silent check and updates the snapshot', async () => {
    writeConfig({ auto_check_updates: false, skipped_update_version: '1.2.0' })
    m.updater.view = availableUpdate({ skipped: true })
    const ctrl = startController()
    expect(ctrl.getSnapshot().update.skipped).toBe(true)

    const checked = availableUpdate({ lastCheckedAt: 1_800_000_000_000 })
    m.updater.check.mockResolvedValueOnce(checked)
    const view = await ctrl.checkForUpdates()

    expect(m.updater.setSkippedVersion).toHaveBeenCalledWith('')
    expect(m.updater.check).toHaveBeenCalledWith({ silent: false })
    expect(view).toEqual(checked)
    expect(ctrl.getSnapshot().update.lastCheckedAt).toBe(1_800_000_000_000)
    expect(ctrl.getSnapshot().update.skipped).toBe(false)
    const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(saved.skipped_update_version).toBe('')
  })

  it('does not touch skipped_update_version when a manual check has nothing to clear', async () => {
    writeConfig({ auto_check_updates: false })
    const ctrl = startController()
    m.updater.check.mockResolvedValueOnce({
      ...emptyUpdateView(APP_VERSION),
      status: 'up-to-date',
      latestVersion: APP_VERSION,
      lastCheckedAt: 555
    })
    const view = await ctrl.checkForUpdates()
    expect(view.status).toBe('up-to-date')
    expect(m.updater.setSkippedVersion).not.toHaveBeenCalled()
    expect(ctrl.getSnapshot().update.status).toBe('up-to-date')
  })

  it('persists the skipped version so the banner stays hidden', async () => {
    writeConfig({ auto_check_updates: false })
    m.updater.view = availableUpdate()
    const ctrl = startController()
    const view = await ctrl.skipUpdate()
    expect(view.skipped).toBe(true)
    expect(m.updater.setSkippedVersion).toHaveBeenCalledWith('1.2.0')
    expect(ctrl.getSnapshot().update.skipped).toBe(true)
    const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(saved.skipped_update_version).toBe('1.2.0')
    expect(
      ctrl
        .getSnapshot()
        .logs.some((entry: any) =>
          entry.message.includes('Уведомление об обновлении 1.2.0 скрыто')
        )
    ).toBe(true)
  })

  it('skipUpdate is a no-op when no update is available', async () => {
    writeConfig({ auto_check_updates: false })
    const ctrl = startController()
    const view = await ctrl.skipUpdate()
    expect(view.status).toBe('idle')
    expect(m.updater.setSkippedVersion).not.toHaveBeenCalled()
    const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(saved.skipped_update_version).toBe('')
  })

  it('delegates download and install to the updater and updates the snapshot', async () => {
    writeConfig({ auto_check_updates: false })
    m.updater.view = availableUpdate()
    const ctrl = startController()

    const downloading = availableUpdate({
      status: 'downloading',
      downloadedBytes: 512,
      totalBytes: 1024
    })
    m.updater.download.mockResolvedValueOnce(downloading)
    const first = await ctrl.downloadUpdate()
    expect(first.status).toBe('downloading')
    expect(ctrl.getSnapshot().update).toMatchObject({
      status: 'downloading',
      downloadedBytes: 512
    })

    const ready = availableUpdate({ status: 'ready', downloadedBytes: 1024 })
    m.updater.download.mockResolvedValueOnce(ready)
    const second = await ctrl.downloadUpdate()
    expect(second.status).toBe('ready')
    expect(ctrl.getSnapshot().update.status).toBe('ready')

    await ctrl.installUpdate()
    expect(m.updater.install).toHaveBeenCalledTimes(1)
    expect(ctrl.getSnapshot().update.status).toBe('installing')
  })

  it('propagates updater errors without clobbering the snapshot', async () => {
    writeConfig({ auto_check_updates: false })
    m.updater.view = availableUpdate({ error: 'Нет связи' })
    const ctrl = startController()
    m.updater.check.mockRejectedValueOnce(new Error('сбой проверки'))
    m.updater.download.mockRejectedValueOnce(new Error('сбой загрузки'))
    m.updater.install.mockRejectedValueOnce(new Error('сбой установки'))
    await expect(ctrl.checkForUpdates()).rejects.toThrow('сбой проверки')
    await expect(ctrl.downloadUpdate()).rejects.toThrow('сбой загрузки')
    await expect(ctrl.installUpdate()).rejects.toThrow('сбой установки')
    expect(ctrl.getSnapshot().update.status).toBe('available')
    expect(ctrl.getSnapshot().update.error).toBe('Нет связи')
  })

  it('applies auto_check_updates in saveSettings and re-checks when enabled', async () => {
    writeConfig({ auto_check_updates: false })
    const ctrl = startController()
    const base = ctrl.getSnapshot().config
    expect(base.auto_check_updates).toBe(false)

    await ctrl.saveSettings({ ...base, game_root: '', auto_check_updates: true } as any)
    expect(m.updater.setAutoCheck).toHaveBeenCalledWith(true)
    expect(m.updater.check).toHaveBeenCalledWith({ silent: true })
    expect(ctrl.getSnapshot().config.auto_check_updates).toBe(true)
    expect(ctrl.getSnapshot().update.autoCheck).toBe(true)
    expect(JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).auto_check_updates).toBe(
      true
    )

    m.updater.setAutoCheck.mockClear()
    m.updater.check.mockClear()
    await ctrl.saveSettings({
      ...ctrl.getSnapshot().config,
      game_root: '',
      auto_check_updates: false
    } as any)
    expect(m.updater.setAutoCheck).toHaveBeenCalledWith(false)
    expect(m.updater.check).not.toHaveBeenCalled()
    expect(ctrl.getSnapshot().config.auto_check_updates).toBe(false)
    expect(ctrl.getSnapshot().update.autoCheck).toBe(false)

    // Saving an older payload without the field keeps the current setting.
    m.updater.setAutoCheck.mockClear()
    const before = { ...ctrl.getSnapshot().config } as any
    delete before.auto_check_updates
    before.game_root = ''
    await ctrl.saveSettings(before)
    expect(m.updater.setAutoCheck).not.toHaveBeenCalled()
    expect(ctrl.getSnapshot().config.auto_check_updates).toBe(false)
  })

  it('whitelists external links and rejects unknown kinds', () => {
    writeConfig({ auto_check_updates: false })
    const ctrl = startController()
    expect(ctrl.externalUrl('site')).toBe('https://exbo.kolaars.ru/')
    expect(ctrl.externalUrl('github')).toBe('https://github.com/Kolaars/exbo-switch')
    expect(ctrl.externalUrl('releases')).toBe('https://github.com/Kolaars/exbo-switch/releases')
    expect(ctrl.externalUrl('latest')).toBe('https://github.com/Kolaars/exbo-switch/releases/latest')
    expect(ctrl.externalUrl('issues')).toBe('https://github.com/Kolaars/exbo-switch/issues')
    expect(() => ctrl.externalUrl('evil' as any)).toThrow('Неизвестная ссылка')
    expect(() => ctrl.externalUrl('__proto__' as any)).toThrow('Неизвестная ссылка')
    expect(() => ctrl.externalUrl('' as any)).toThrow('Неизвестная ссылка')
  })

  it('disposes the updater with the controller', () => {
    writeConfig({ auto_check_updates: false })
    const ctrl = startController()
    ctrl.dispose()
    expect(m.updater.dispose).toHaveBeenCalledTimes(1)
  })
})

// ---------------------------------------------------------------------------
// STALZONE profile
// ---------------------------------------------------------------------------
describe('AppController STALZONE profile', () => {
  const PROFILE_UUID = '11111111-2222-4333-8444-555555555555'

  function sampleProfile(overrides: Record<string, any> = {}): any {
    return {
      region: 'ru',
      username: 'TestCharacter',
      uuid: PROFILE_UUID,
      status: 'online',
      alliance: 'stalker',
      lastLogin: '2026-12-26T10:00:00Z',
      displayedAchievements: ['ach-1'],
      clan: {
        id: 'clan-1',
        name: 'Old Clan',
        tag: 'OLD',
        level: 3,
        levelPoints: 100,
        registrationTime: '2024-01-01T00:00:00Z',
        alliance: 'stalker',
        description: 'Old desc',
        leader: 'Leader',
        memberCount: 2,
        memberRank: 'SERGEANT',
        memberJoinTime: '2025-02-03T00:00:00Z',
        members: [],
        membersLoaded: false,
        membersError: ''
      },
      stats: [],
      warnings: [],
      ...overrides
    }
  }

  it('requires a token for character list and profile lookup', async () => {
    writeConfig({ stalzone_token: '', emission_region: 'eu' })
    const ctrl = startController()
    await expect(ctrl.getStalzoneCharacters()).rejects.toMatchObject({ code: 'token' })
    await expect(ctrl.getStalzoneProfile('TestCharacter')).rejects.toMatchObject({ code: 'token' })
    expect(m.fetchCharacters).not.toHaveBeenCalled()
    expect(m.fetchCharacterProfile).not.toHaveBeenCalled()
  })

  it('loads the character list with the configured token and region', async () => {
    writeConfig({ stalzone_token: 'tok-list', emission_region: 'eu' })
    const list = [
      {
        id: 'id-1',
        uuid: PROFILE_UUID,
        name: 'TestCharacter',
        clanName: 'Clan',
        clanTag: 'CLN',
        createdTime: ''
      }
    ]
    m.fetchCharacters.mockResolvedValue(list)
    const ctrl = startController()
    await expect(ctrl.getStalzoneCharacters()).resolves.toEqual({ region: 'eu', characters: list })
    expect(m.fetchCharacters).toHaveBeenCalledWith('tok-list', 'eu')
  })

  it('loads a profile by UUID and enriches clan info with sorted members', async () => {
    writeConfig({ stalzone_token: 'tok-profile', emission_region: 'ru' })
    m.fetchCharacterProfile.mockResolvedValue(sampleProfile())
    m.fetchClanInfo.mockResolvedValue({
      id: 'clan-1',
      name: 'New Clan',
      tag: 'NEW',
      level: 5,
      levelPoints: 250,
      registrationTime: '',
      alliance: 'bandit',
      description: '',
      leader: 'NewLeader',
      memberCount: 3
    })
    m.fetchClanMembers.mockResolvedValue([
      { name: 'Zed', rank: 'RECRUIT', joinTime: '2025-01-01T00:00:00Z' },
      { name: 'Alpha', rank: 'LEADER', joinTime: '2024-01-01T00:00:00Z' },
      { name: 'Bob', rank: 'OFFICER', joinTime: '2024-06-01T00:00:00Z' }
    ])
    const ctrl = startController()
    const profile = await ctrl.getStalzoneProfile(PROFILE_UUID)

    expect(m.fetchCharacters).not.toHaveBeenCalled()
    expect(m.fetchCharacterProfile).toHaveBeenCalledWith('tok-profile', 'ru', { uuid: PROFILE_UUID })
    expect(m.fetchClanInfo).toHaveBeenCalledWith('tok-profile', 'ru', 'clan-1')
    expect(m.fetchClanMembers).toHaveBeenCalledWith('tok-profile', 'ru', 'clan-1')
    expect(profile.clan).toMatchObject({
      id: 'clan-1',
      name: 'New Clan',
      tag: 'NEW',
      level: 5,
      levelPoints: 250,
      registrationTime: '2024-01-01T00:00:00Z',
      alliance: 'bandit',
      description: 'Old desc',
      leader: 'NewLeader',
      memberCount: 3,
      memberRank: 'SERGEANT',
      memberJoinTime: '2025-02-03T00:00:00Z',
      membersLoaded: true,
      membersError: ''
    })
    expect(profile.clan?.members.map((member: any) => member.name)).toEqual(['Alpha', 'Bob', 'Zed'])
    expect(profile.warnings).toEqual([])

    const logged = ctrl
      .getSnapshot()
      .logs.map((entry) => entry.message)
      .join('\n')
    expect(logged).toContain('Профиль STALZONE загружен: TestCharacter (RU).')
    expect(logged).not.toContain('tok-profile')
  })

  it('resolves a character name to UUID via /characters before loading the profile', async () => {
    writeConfig({ stalzone_token: 'tok-name', emission_region: 'na' })
    m.fetchCharacters.mockResolvedValue([
      {
        id: 'id-1',
        uuid: PROFILE_UUID,
        name: 'TestCharacter',
        clanName: '',
        clanTag: '',
        createdTime: ''
      }
    ])
    m.fetchCharacterProfile.mockResolvedValue(sampleProfile({ region: 'na', clan: null }))
    const ctrl = startController()
    const profile = await ctrl.getStalzoneProfile('  testcharacter ')
    expect(m.fetchCharacters).toHaveBeenCalledWith('tok-name', 'na')
    expect(m.fetchCharacterProfile).toHaveBeenCalledWith('tok-name', 'na', { uuid: PROFILE_UUID })
    expect(profile.username).toBe('TestCharacter')
    expect(profile.clan).toBeNull()
  })

  it('falls back to by-name lookup when /characters is unavailable', async () => {
    writeConfig({ stalzone_token: 'tok-a', emission_region: 'ru' })
    m.fetchCharacters.mockRejectedValue(
      new StalzoneError('Недостаточно прав токена', { status: 403, code: 'forbidden' })
    )
    m.fetchCharacterProfile.mockResolvedValue(sampleProfile({ clan: null }))
    const ctrl = startController()
    await ctrl.getStalzoneProfile('TestCharacter')
    expect(m.fetchCharacterProfile).toHaveBeenCalledWith('tok-a', 'ru', {
      name: 'TestCharacter'
    })
  })

  it('falls back to by-name when the resolved UUID profile is missing', async () => {
    writeConfig({ stalzone_token: 'tok-b', emission_region: 'ru' })
    m.fetchCharacters.mockResolvedValue([
      {
        id: 'id-1',
        uuid: PROFILE_UUID,
        name: 'TestCharacter',
        clanName: '',
        clanTag: '',
        createdTime: ''
      }
    ])
    m.fetchCharacterProfile
      .mockRejectedValueOnce(
        new StalzoneError('Персонаж не найден', { status: 404, code: 'not-found' })
      )
      .mockResolvedValueOnce(sampleProfile({ clan: null }))
    const ctrl = startController()
    await ctrl.getStalzoneProfile('TestCharacter')
    expect(m.fetchCharacterProfile).toHaveBeenNthCalledWith(1, 'tok-b', 'ru', {
      uuid: PROFILE_UUID
    })
    expect(m.fetchCharacterProfile).toHaveBeenNthCalledWith(2, 'tok-b', 'ru', {
      name: 'TestCharacter'
    })
  })

  it('keeps the embedded clan and reports warnings when clan requests fail', async () => {
    writeConfig({ stalzone_token: 'tok-w', emission_region: 'ru' })
    m.fetchCharacterProfile.mockResolvedValue(sampleProfile())
    m.fetchClanInfo.mockRejectedValue(
      new StalzoneError('clan info down', { status: 403, code: 'forbidden' })
    )
    m.fetchClanMembers.mockRejectedValue(
      new StalzoneError('members down', { status: 401, code: 'auth' })
    )
    const ctrl = startController()
    const profile = await ctrl.getStalzoneProfile(PROFILE_UUID)
    expect(profile.clan).toMatchObject({
      name: 'Old Clan',
      tag: 'OLD',
      membersLoaded: false,
      membersError: 'members down'
    })
    expect(profile.warnings).toEqual([
      'Не удалось обновить данные клана: clan info down',
      'Список участников клана недоступен: members down'
    ])
  })

  it('rejects an empty query and logs failures without the token', async () => {
    writeConfig({ stalzone_token: 'secret-tok-123', emission_region: 'ru' })
    m.fetchCharacterProfile.mockRejectedValue(
      new StalzoneError('Персонаж не найден', { status: 404, code: 'not-found' })
    )
    const ctrl = startController()
    await expect(ctrl.getStalzoneProfile('   ')).rejects.toMatchObject({ code: 'bad-request' })
    expect(m.fetchCharacters).not.toHaveBeenCalled()
    await expect(ctrl.getStalzoneProfile(PROFILE_UUID)).rejects.toThrow('Персонаж не найден')
    const logged = ctrl
      .getSnapshot()
      .logs.map((entry) => entry.message)
      .join('\n')
    expect(logged).toContain('Не удалось загрузить профиль STALZONE: Персонаж не найден')
    expect(logged).not.toContain('secret-tok-123')
  })
})

// ---------------------------------------------------------------------------
// Rewards calendar
// ---------------------------------------------------------------------------
function rewardsCalendarPayload(
  nowMs: number,
  claimed: number[] = [],
  steam: { linked: boolean; steam_id: string | null } = { linked: false, steam_id: null }
): any {
  const pad = (value: number): string => String(value).padStart(2, '0')
  const msk = new Date(nowMs + 3 * 60 * 60 * 1000)
  const start = Date.UTC(2027, 0, 1) - 3 * 60 * 60 * 1000
  const end = Date.UTC(2027, 1, 1) - 3 * 60 * 60 * 1000
  const phase = nowMs < start ? 'before' : nowMs >= end ? 'ended' : 'active'
  const claimedSet = new Set(claimed)
  return {
    event_year: 2027,
    phase,
    now: {
      iso: new Date(nowMs).toISOString(),
      unix_ms: nowMs,
      date_msk: `${msk.getUTCFullYear()}-${pad(msk.getUTCMonth() + 1)}-${pad(msk.getUTCDate())}`,
      time_msk: `${pad(msk.getUTCHours())}:${pad(msk.getUTCMinutes())}:${pad(msk.getUTCSeconds())}`
    },
    progress: { claimed: claimed.length, total: 31 },
    days: DAY_REWARDS.map((reward) => {
      const day = reward.day as number
      const isClaimed = claimedSet.has(day)
      const dayStart = start + (day - 1) * 86400000
      return {
        day,
        reward_id: reward.id,
        kind: reward.kind,
        title: reward.name,
        status: isClaimed ? 'claimed' : phase === 'active' && nowMs >= dayStart ? 'available' : 'locked',
        claimed_at: isClaimed ? new Date(nowMs).toISOString() : null
      }
    }),
    milestones: MILESTONE_REWARDS.map((reward) => ({
      threshold: reward.milestone,
      reward_id: reward.id,
      kind: reward.kind,
      title: reward.name,
      achieved: claimed.length >= (reward.milestone as number),
      achieved_at:
        claimed.length >= (reward.milestone as number) ? new Date(nowMs).toISOString() : null
    })),
    steam,
    unlocked: [
      ...DAY_REWARDS.filter((reward) => claimedSet.has(reward.day as number)).map((r) => r.id),
      ...MILESTONE_REWARDS.filter((r) => claimed.length >= (r.milestone as number)).map((r) => r.id)
    ]
  }
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  })
}

function httpGetText(
  url: string
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => {
        body += chunk
      })
      res.on('end', () => resolve({ status: res.statusCode || 0, body }))
    })
    req.on('error', reject)
  })
}

describe('AppController rewards calendar', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  let claimedDays: number[]

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-10T09:00:00.000Z'))
    claimedDays = []
    fetchMock = vi.fn(async (input: any, init?: any) => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/register') {
        return jsonResponse({ user_id: 'u', token: 'a'.repeat(64), created: true })
      }
      if (url.pathname === '/v1/calendar') {
        return jsonResponse(rewardsCalendarPayload(Date.now(), claimedDays))
      }
      if (url.pathname === '/v1/claim') {
        const body = JSON.parse(String(init?.body))
        const already = claimedDays.includes(body.day)
        if (!already) claimedDays.push(body.day)
        return jsonResponse({
          already_claimed: already,
          day: body.day,
          reward_id: DAY_REWARDS[body.day - 1].id,
          claimed_at: new Date(Date.now()).toISOString(),
          calendar: rewardsCalendarPayload(Date.now(), claimedDays)
        })
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('syncs the calendar, exposes state and caches unlocks', async () => {
    writeConfig()
    const ctrl = startController()
    const initial = ctrl.getSnapshot().rewards
    expect(initial).toMatchObject({
      calendar: null,
      stale: true,
      offline: false,
      syncing: false,
      claimingDay: null,
      applyingId: '',
      linkingSteam: false,
      error: '',
      availableDay: null
    })

    const synced = await ctrl.rewardsSync()
    expect(synced.calendar?.phase).toBe('active')
    expect(synced.calendar?.progress).toEqual({ claimed: 0, total: 31 })
    expect(synced.availableDay).toBe(1)
    expect(synced.stale).toBe(false)
    expect(synced.syncing).toBe(false)
    expect(synced.syncedAt).toBe(Date.now())
    expect(ctrl.getSnapshot().rewards.calendar?.days[0].status).toBe('available')

    expect(String(fetchMock.mock.calls[0][0])).toBe('https://rewards.kolaars.ru/v1/register')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).device_id).toMatch(/^[a-f0-9]{64}$/)
    expect(String(fetchMock.mock.calls[1][0])).toBe('https://rewards.kolaars.ru/v1/calendar')
    const auth = (fetchMock.mock.calls[1][1].headers as Record<string, string>).Authorization
    expect(auth).toBe('Bearer ' + 'a'.repeat(64))

    const store = new RewardsStore()
    expect(store.getToken()).toBe('a'.repeat(64))
    expect(store.getCalendarSyncedAt()).toBe(Date.now())
  })

  it('claims a day, updates the cache and rejects invalid/future days', async () => {
    writeConfig()
    const ctrl = startController()
    await expect(ctrl.rewardsClaim(1.5)).rejects.toThrow('день вахты от 1 до 31')
    await expect(ctrl.rewardsClaim(32)).rejects.toThrow('день вахты от 1 до 31')

    await ctrl.rewardsSync()
    const state = await ctrl.rewardsClaim(1)
    expect(state.calendar?.days[0].status).toBe('claimed')
    expect(state.calendar?.days[0].claimed_at).not.toBeNull()
    expect(state.availableDay).toBe(2)
    expect(state.error).toBe('')
    expect(new RewardsStore().getUnlocked()).toContain('new-year-night')
    expect(
      ctrl.getSnapshot().logs.some((entry) => entry.message.includes('Получена награда за 1 января'))
    ).toBe(true)

    const claimCalls = fetchMock.mock.calls.filter((call) => String(call[0]).endsWith('/v1/claim'))
    expect(claimCalls).toHaveLength(1)
    expect(JSON.parse(claimCalls[0][1].body)).toEqual({ day: 1 })

    fetchMock.mockImplementationOnce(async () =>
      jsonResponse(
        { error: { code: 'DAY_LOCKED', message: 'Награда за 5 января ещё закрыта.' } },
        409
      )
    )
    await expect(ctrl.rewardsClaim(5)).rejects.toThrow('Награда за 5 января ещё закрыта.')
    const failed = ctrl.getSnapshot().rewards
    expect(failed.error).toBe('Награда за 5 января ещё закрыта.')
    expect(failed.claimingDay).toBeNull()
    expect(failed.calendar?.days[0].status).toBe('claimed')
  })

  it('keeps cached data offline and reports network errors', async () => {
    writeConfig()
    const ctrl = startController()
    await ctrl.rewardsSync()
    const cached = ctrl.getSnapshot().rewards.calendar

    vi.setSystemTime(new Date('2027-01-10T20:00:00.000Z'))
    fetchMock.mockImplementation(async () => {
      throw new TypeError('fetch failed')
    })
    const offline = await ctrl.rewardsSync()
    expect(offline.calendar).toEqual(cached)
    expect(offline.offline).toBe(true)
    expect(offline.error).toContain('Нет связи с сервером наград')
    expect(offline.stale).toBe(true)

    await expect(
      (async () => {
        fetchMock.mockImplementation(async () =>
          jsonResponse({ error: { code: 'RATE_LIMITED', message: 'slow' } }, 429, {
            'retry-after': '15'
          })
        )
        return ctrl.rewardsClaim(1)
      })()
    ).rejects.toThrow(/через 15 с/)
    expect(ctrl.getSnapshot().rewards.error).toContain('через 15 с')
    expect(ctrl.getSnapshot().rewards.offline).toBe(false)
  })

  it('applies unlocked cosmetics and rejects locked ones', async () => {
    writeConfig()
    const ctrl = startController()
    await ctrl.rewardsSync()
    await expect(ctrl.rewardsApply('new-year-night')).rejects.toThrow(
      'Эта награда ещё не получена'
    )
    await expect(ctrl.rewardsApply('missing')).rejects.toThrow('Неизвестная награда')
    await expect(ctrl.rewardsApply('frame-snowflake')).rejects.toThrow('ещё не получена')

    vi.setSystemTime(new Date('2027-01-31T17:00:00.000Z'))
    for (const day of [1, 18, 5, 2, 4]) {
      await ctrl.rewardsClaim(day)
    }

    await ctrl.rewardsApply('new-year-night')
    expect(ctrl.getSnapshot().config).toMatchObject({ theme: 'new-year-night', background: 'theme' })
    await ctrl.rewardsApply('aurora')
    expect(ctrl.getSnapshot().config.background).toBe('aurora')
    await ctrl.rewardsApply('snow-first')
    expect(ctrl.getSnapshot().config.snow_effect).toBe('snow-first')
    await ctrl.rewardsApply('frame-snowflake')
    expect(ctrl.getSnapshot().cosmetics.frame).toBe('frame-snowflake')
    await ctrl.rewardsApply('title-polar-explorer')
    expect(ctrl.getSnapshot().cosmetics.title).toBe('title-polar-explorer')
    expect(ctrl.getSnapshot().rewards.applyingId).toBe('')

    const savedConfig = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(savedConfig).toMatchObject({
      theme: 'new-year-night',
      background: 'aurora',
      snow_effect: 'snow-first'
    })
    const savedRewards = new RewardsStore().getSelection()
    expect(savedRewards).toEqual({ frame: 'frame-snowflake', title: 'title-polar-explorer' })
  })

  it('links Steam through loopback, rotates token and transfers progress state', async () => {
    writeConfig()
    const steamId = '76561190000000001'
    const code = 'c'.repeat(64)
    let currentToken = 'a'.repeat(64)
    let linked = false
    let callbackUrl = ''
    let linkState = ''
    let dirty = true

    fetchMock.mockImplementation(async (input: any, init?: any) => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/register') {
        return jsonResponse({ user_id: 'u', token: currentToken, created: !dirty })
      }
      if (url.pathname === '/v1/calendar') {
        return jsonResponse(
          rewardsCalendarPayload(
            Date.now(),
            claimedDays,
            linked ? { linked: true, steam_id: steamId } : { linked: false, steam_id: null }
          )
        )
      }
      if (url.pathname === '/v1/steam/start') {
        const body = JSON.parse(String(init?.body))
        callbackUrl = String(body.callback_url)
        linkState = 'd'.repeat(64)
        const params = new URLSearchParams({
          'openid.ns': 'http://specs.openid.net/auth/2.0',
          'openid.mode': 'checkid_setup',
          'openid.return_to': `https://rewards.kolaars.ru/v1/steam/callback?state=${linkState}`,
          'openid.realm': 'https://rewards.kolaars.ru',
          'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
          'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select'
        })
        return jsonResponse({
          auth_url: `https://steamcommunity.com/openid/login?${params.toString()}`,
          expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
        })
      }
      if (url.pathname === '/v1/steam/exchange') {
        const body = JSON.parse(String(init?.body))
        if (body.code !== code) {
          return jsonResponse(
            { error: { code: 'INVALID_CODE', message: 'Код привязки недействителен.' } },
            400
          )
        }
        linked = true
        currentToken = 'e'.repeat(64)
        return jsonResponse({
          user_id: 'u',
          steam_id: steamId,
          merged: true,
          token: currentToken,
          expires_at: new Date(Date.now() + 180 * 86400000).toISOString(),
          calendar: rewardsCalendarPayload(Date.now(), claimedDays, {
            linked: true,
            steam_id: steamId
          })
        })
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
    })

    const opened: string[] = []
    let callbackStatus = 0
    const openExternal = vi.fn(async (url: string) => {
      opened.push(url)
      expect(callbackUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/steam\/callback$/)
      const response = await httpGetText(`${callbackUrl}?code=${code}&state=${linkState}`)
      callbackStatus = response.status
    })
    const ctrl = startController({}, { openExternal })
    await ctrl.rewardsSync()
    const synced = ctrl.getSnapshot().rewards
    expect(synced.calendar?.steam).toEqual({ linked: false, steam_id: null })
    expect(synced.linkingSteam).toBe(false)
    dirty = false

    const pending = ctrl.rewardsLinkSteam()
    expect(ctrl.getSnapshot().rewards.linkingSteam).toBe(true)
    const linkedState = await pending
    expect(callbackStatus).toBe(200)
    expect(openExternal).toHaveBeenCalledTimes(1)
    expect(opened[0]).toMatch(/^https:\/\/steamcommunity\.com\/openid\/login\?/)
    expect(opened[0]).toContain('openid.mode=checkid_setup')
    expect(linkedState.linkingSteam).toBe(false)
    expect(linkedState.calendar?.steam).toEqual({ linked: true, steam_id: steamId })
    expect(new RewardsStore().getToken()).toBe('e'.repeat(64))
    expect(
      ctrl.getSnapshot().logs.some((entry) => entry.message.includes('Steam привязан'))
    ).toBe(true)
    const allLogs = ctrl.getSnapshot().logs.map((entry) => entry.message).join('\n')
    expect(allLogs).not.toContain(code)
    expect(allLogs).not.toContain('e'.repeat(64))
    expect(allLogs).not.toContain('a'.repeat(64))
  })

  it('reports Steam link cancellation and unsafe auth URLs', async () => {
    writeConfig()
    let callbackUrl = ''
    fetchMock.mockImplementation(async (input: any, init?: any) => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/register') {
        return jsonResponse({ user_id: 'u', token: 'a'.repeat(64), created: true })
      }
      if (url.pathname === '/v1/calendar') {
        return jsonResponse(rewardsCalendarPayload(Date.now(), []))
      }
      if (url.pathname === '/v1/steam/start') {
        callbackUrl = String(JSON.parse(String(init?.body)).callback_url)
        const params = new URLSearchParams({
          'openid.mode': 'checkid_setup',
          'openid.return_to': 'https://rewards.kolaars.ru/v1/steam/callback?state=abc',
          'openid.realm': 'https://rewards.kolaars.ru'
        })
        return jsonResponse({
          auth_url: `https://steamcommunity.com/openid/login?${params.toString()}`,
          expires_at: new Date(Date.now() + 600000).toISOString()
        })
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
    })

    const openExternal = vi.fn(async () => {
      const response = await httpGetText(`${callbackUrl}?error=cancelled`)
      expect(response.status).toBe(200)
      expect(response.body).toContain('Вход в Steam отменён')
    })
    const ctrl = startController({}, { openExternal })
    await ctrl.rewardsSync()
    await expect(ctrl.rewardsLinkSteam()).rejects.toThrow('Вход в Steam отменён')
    expect(ctrl.getSnapshot().rewards.linkingSteam).toBe(false)
    expect(
      ctrl.getSnapshot().logs.some(
        (entry) =>
          entry.level === 'warn' && entry.message.includes('Не удалось привязать Steam')
      )
    ).toBe(true)

    fetchMock.mockImplementation(async (input: any) => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/steam/start') {
        return jsonResponse({
          auth_url: 'https://evil.example/openid/login?openid.mode=checkid_setup',
          expires_at: new Date(Date.now() + 600000).toISOString()
        })
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
    })
    const unsafeOpen = vi.fn(async () => undefined)
    const ctrl2 = startController({}, { openExternal: unsafeOpen })
    await expect(ctrl2.rewardsLinkSteam()).rejects.toThrow(/некорректн/)
    expect(unsafeOpen).not.toHaveBeenCalled()
    expect(ctrl2.getSnapshot().rewards.linkingSteam).toBe(false)
  })
})

// Small sanity check: ensure `newProfile` still matches expectations under mocks.
describe('test harness sanity', () => {
  it('creates profiles with defaults', () => {
    expect(newProfile({ login: 'x' })).toMatchObject({
      login: 'x',
      license_accepted: true,
      remember_password: false
    })
  })
})

// ---------------------------------------------------------------------------
// STALZONE token security (Phase 4.5)
// ---------------------------------------------------------------------------
describe('AppController STALZONE token security', () => {
  it('migrates a legacy plaintext token to DPAPI and removes it from config.json', async () => {
    writeConfig({ stalzone_token: 'legacy-token-123', emission_enabled: true })
    const ctrl = startController()
    const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(saved.stalzone_token).toBeUndefined()
    const raw = fs.readFileSync(path.join(home, 'stalzone.dat')).toString('utf8')
    expect(raw).not.toContain('legacy-token-123')
    const snapshot = ctrl.getSnapshot()
    expect(snapshot.config.has_stalzone_token).toBe(true)
    expect('stalzone_token' in (snapshot.config as any)).toBe(false)
    expect(JSON.stringify(snapshot)).not.toContain('legacy-token-123')
    await vi.waitFor(() => expect(m.fetchEmission).toHaveBeenCalledWith('legacy-token-123', 'ru'))
  })

  it('replaces and clears the token through saveSettings only', async () => {
    writeConfig({ game_root: '' })
    const ctrl = startController()
    expect(ctrl.getSnapshot().config.has_stalzone_token).toBe(false)
    await ctrl.saveSettings({ ...ctrl.getSnapshot().config, stalzone_token: 'first-token' } as any)
    expect(ctrl.getSnapshot().config.has_stalzone_token).toBe(true)
    await ctrl.saveSettings({
      ...ctrl.getSnapshot().config,
      stalzone_token: 'second-token'
    } as any)
    expect((ctrl as any).stalzoneToken()).toBe('second-token')
    await ctrl.saveSettings({
      ...ctrl.getSnapshot().config,
      clear_stalzone_token: true
    } as any)
    expect(ctrl.getSnapshot().config.has_stalzone_token).toBe(false)
    expect(fs.existsSync(path.join(home, 'stalzone.dat'))).toBe(false)
    const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(saved.stalzone_token).toBeUndefined()
  })

  it('keeps the legacy token on disk when DPAPI migration fails and reports it', () => {
    writeConfig({ stalzone_token: '' })
    const ctrl = startController()
    ;(ctrl as any).tokenStore.set = () => {
      throw new Error('DPAPI недоступен')
    }
    ;(ctrl as any).cfgStore.legacyToken = 'keep-me-token'
    ;(ctrl as any).migrateLegacyToken()
    expect((ctrl as any).cfgStore.legacyToken).toBe('keep-me-token')
    ;(ctrl as any).cfgStore.save()
    const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))
    expect(saved.stalzone_token).toBe('keep-me-token')
    const logs = ctrl.getSnapshot().logs
    expect(
      logs.some(
        (entry: any) =>
          entry.level === 'warn' && entry.message.includes('Не удалось перенести токен')
      )
    ).toBe(true)
    expect(logs.map((entry: any) => entry.message).join('\n')).not.toContain('keep-me-token')
    expect((ctrl as any).stalzoneToken()).toBe('keep-me-token')
  })

  it('rejects malformed token input from IPC', async () => {
    writeConfig({ game_root: '' })
    const ctrl = startController()
    await expect(
      ctrl.saveSettings({ ...ctrl.getSnapshot().config, stalzone_token: 123 } as any)
    ).rejects.toThrow('Некорректный токен')
    await expect(
      ctrl.saveSettings({
        ...ctrl.getSnapshot().config,
        stalzone_token: 'a'.repeat(5000)
      } as any)
    ).rejects.toThrow('слишком длинный')
  })

  it('redacts tokens and sessions from log messages and the log file', () => {
    writeConfig({ stalzone_token: 'secret-token-xyz' })
    const ctrl = startController()
    ;(ctrl as any).log(
      'token secret-token-xyz and ?session=abcdef&pass=pass-value&passhash=passhash-value&secret=secret-value&code=code-value',
      'warn'
    )
    const messages = ctrl
      .getSnapshot()
      .logs.map((entry: any) => entry.message)
      .join('\n')
    expect(messages).not.toContain('secret-token-xyz')
    expect(messages).not.toContain('session=abcdef')
    expect(messages).not.toContain('pass-value')
    expect(messages).not.toContain('passhash-value')
    expect(messages).not.toContain('secret-value')
    expect(messages).not.toContain('code-value')
    expect(messages).toContain('<redacted>')
    const logFile = fs.readFileSync(path.join(home, 'launcher.log'), 'utf8')
    expect(logFile).not.toContain('secret-token-xyz')
    expect(logFile).not.toContain('session=abcdef')
    expect(logFile).not.toContain('pass-value')
    expect(logFile).not.toContain('passhash-value')
    expect(logFile).not.toContain('secret-value')
    expect(logFile).not.toContain('code-value')
  })

  it('rejects non-official or non-HTTPS auth endpoints in saveSettings', async () => {
    writeConfig({ game_root: '' })
    const ctrl = startController()
    const base = ctrl.getSnapshot().config
    for (const endpoint of [
      'http://launcher.stalcraft.net',
      'https://evil.example',
      'https://launcher.stalcraft.net.evil.example',
      'https://launcher.stalcraft.net/api',
      'https://user:pass@launcher.stalcraft.net',
      'https://launcher.stalcraft.net:8443',
      'javascript:alert(1)',
      ''
    ]) {
      await expect(
        ctrl.saveSettings({ ...base, endpoint } as any)
      ).rejects.toThrow('Недопустимый сервер авторизации')
    }
    expect(JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).endpoint).toBe(
      'https://launcher.stalcraft.net'
    )
    await ctrl.saveSettings({ ...base, endpoint: ' https://launcher.stalcraftx.ru/ ' } as any)
    expect(ctrl.getSnapshot().config.endpoint).toBe('https://launcher.stalcraftx.ru')
  })

  it('logs a warning and keeps a .bad backup when config.json is corrupt', () => {
    writeFile(path.join(home, 'config.json'), '{broken json')
    const ctrl = startController()
    expect(fs.existsSync(path.join(home, 'config.json.bad'))).toBe(true)
    expect(fs.readFileSync(path.join(home, 'config.json.bad'), 'utf8')).toBe('{broken json')
    const logs = ctrl.getSnapshot().logs
    expect(
      logs.some(
        (entry: any) => entry.level === 'warn' && entry.message.includes('config.json повреждён')
      )
    ).toBe(true)
    expect(ctrl.getSnapshot().config.endpoint).toBe('https://launcher.stalcraft.net')
  })
})
