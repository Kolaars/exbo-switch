import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/winreg', () => ({
  readRegistryString: vi.fn(),
  readRegistryDword: vi.fn(),
  writeRegistryString: vi.fn(),
  writeRegistryDword: vi.fn(),
  deleteRegistryValue: vi.fn()
}))

vi.mock('../src/main/procs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/procs')>()
  return { ...actual, isProcessRunning: vi.fn() }
})

import { isProcessRunning } from '../src/main/procs'
import * as winreg from '../src/main/winreg'
import { SteamError } from '../src/main/errors'
import {
  STEAM_KEY,
  STALZONE_STEAM_APP_ID,
  accountById,
  activeAccount,
  escapeVdf,
  dumpVdf,
  isRunning,
  launchViaSteam,
  loginusersFile,
  openSteam,
  parseVdf,
  prepareLogin,
  readAccounts,
  runningAppId,
  sortedAccounts,
  steamAccountDisplayName,
  steamAccountInitials,
  steamAccountLabel,
  steamExe,
  switchAccount
} from '../src/main/steam'
import type { SteamAccount } from '../src/shared/types'
import { makeTempDir, removeDir, writeFile } from './helpers'

const dirs: string[] = []
const mockReadString = vi.mocked(winreg.readRegistryString)
const mockReadDword = vi.mocked(winreg.readRegistryDword)
const mockWriteString = vi.mocked(winreg.writeRegistryString)
const mockWriteDword = vi.mocked(winreg.writeRegistryDword)
const mockDeleteValue = vi.mocked(winreg.deleteRegistryValue)
const mockRunning = vi.mocked(isProcessRunning)

const WHERE_EXE = 'C:\\Windows\\System32\\where.exe'

interface SteamFixture {
  dir: string
  exe: string
  vdf: string
}

const SAMPLE_VDF = `// Steam login users
"users"
{
\t"76561198000000001"
\t{
\t\t"AccountName"\t\t"demo_steam"
\t\t"PersonaName"\t\t"Demo Persona"
\t\t"RememberPassword"\t\t"1"
\t\t"MostRecent"\t\t"1"
\t\t"Timestamp"\t\t"1700000000"
\t\t"AutoLogin"\t\t"0"
\t}
\t"76561198000000002"
\t{
\t\t"AccountName"\t\t"bob"
\t\t"PersonaName"\t\t"Bob"
\t\t"RememberPassword"\t\t"0"
\t\t"MostRecent"\t\t"0"
\t\t"Timestamp"\t\t"1600000000"
\t\t"AutoLogin"\t\t"1"
\t}
}
`

function makeFixture(vdfContent = SAMPLE_VDF): SteamFixture {
  const dir = makeTempDir('exboswitch-steam-')
  dirs.push(dir)
  const exe = path.join(dir, 'steam.exe')
  fs.copyFileSync(WHERE_EXE, exe)
  const vdf = path.join(dir, 'config', 'loginusers.vdf')
  if (vdfContent !== '') writeFile(vdf, vdfContent)
  return { dir, exe, vdf }
}

function useFixture(fixture: SteamFixture, autoLoginUser: string | null = null): void {
  mockReadString.mockImplementation((_key, valueName) => {
    if (valueName === 'SteamExe') return fixture.exe
    if (valueName === 'AutoLoginUser') return autoLoginUser
    return null
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  mockReadString.mockReturnValue(null)
  mockReadDword.mockReturnValue(null)
  mockWriteString.mockReturnValue(true)
  mockWriteDword.mockReturnValue(true)
  mockDeleteValue.mockReturnValue(true)
  mockRunning.mockReturnValue(false)
})

afterEach(() => {
  for (const dir of dirs.splice(0)) removeDir(dir)
})

describe('VDF parsing and writing', () => {
  it('parses nested objects, comments, escapes and empty values', () => {
    const text = `\uFEFF// header comment
"root"
{
\t"quoted key" "value with \\"quotes\\" and \\\\ slash"
\t"escaped" "line1\\nline2\\tend"
\t"nested"
\t{
\t\t"empty" ""
\t\t"unquoted" bare_token
\t\t"number" "42"
\t}
}
`
    const parsed = parseVdf(text)
    expect(parsed).toEqual({
      root: {
        'quoted key': 'value with "quotes" and \\ slash',
        escaped: 'line1\nline2\tend',
        nested: { empty: '', unquoted: 'bare_token', number: '42' }
      }
    })
  })

  it('handles top-level scalars, stray braces and missing values', () => {
    expect(parseVdf('"a" "1"\n"b" "2"')).toEqual({ a: '1', b: '2' })
    expect(parseVdf('{} "k" "v"')).toEqual({ k: 'v' })
    expect(parseVdf('"k"')).toEqual({ k: '' })
    expect(parseVdf('"k" }')).toEqual({ k: '' })
    expect(parseVdf('')).toEqual({})
    expect(parseVdf('"outer" { "a" "1" }')).toEqual({ outer: { a: '1' } })
  })

  it('escapes and round-trips through dumpVdf', () => {
    expect(escapeVdf('a\\b"c\nd\te')).toBe('a\\\\b\\"c\\nd\\te')
    const data = {
      users: {
        '76561198000000001': {
          AccountName: 'demo_steam',
          PersonaName: 'Demo "The" Persona\\',
          RememberPassword: '1',
          path: 'C:\\Games'
        }
      },
      scalar: 'value'
    }
    const text = `${dumpVdf(data)}\n`
    expect(parseVdf(text)).toEqual(data)
    expect(text).toContain('\t"AccountName"\t\t"demo_steam"')
    expect(text).toContain('"users"\n{')
  })
})

describe('Steam account presentation helpers', () => {
  it('formats display names, labels and initials', () => {
    const account: SteamAccount = {
      steamid: '1',
      account_name: 'demo_steam',
      persona_name: 'Demo Persona',
      auto_login: true,
      most_recent: true,
      timestamp: 100,
      remember_password: true
    }
    expect(steamAccountDisplayName(account)).toBe('Demo Persona')
    expect(steamAccountLabel(account)).toBe('Demo Persona (demo_steam)')
    expect(steamAccountInitials(account)).toBe('DP')
    expect(steamAccountLabel({ ...account, persona_name: 'DEMO_STEAM' })).toBe('demo_steam')
    expect(steamAccountLabel({ ...account, persona_name: '' })).toBe('demo_steam')
    expect(steamAccountDisplayName({ ...account, persona_name: '' })).toBe('demo_steam')
    expect(steamAccountInitials({ ...account, persona_name: 'Demo' })).toBe('DE')
    expect(steamAccountInitials({ ...account, persona_name: 'demo_204' })).toBe('D2')
    expect(steamAccountInitials({ ...account, persona_name: '' })).toBe('DS')
  })

  it('sorts by most_recent, auto_login, then timestamp', () => {
    const base: SteamAccount = {
      steamid: '0',
      account_name: 'a',
      persona_name: '',
      auto_login: false,
      most_recent: false,
      timestamp: 0,
      remember_password: false
    }
    const accounts: SteamAccount[] = [
      { ...base, steamid: 'old', timestamp: 100, auto_login: true },
      { ...base, steamid: 'recent', timestamp: 10, most_recent: true },
      { ...base, steamid: 'newest', timestamp: 300, auto_login: true },
      { ...base, steamid: 'oldest', timestamp: 50 }
    ]
    expect(sortedAccounts(accounts).map((a) => a.steamid)).toEqual([
      'recent',
      'newest',
      'old',
      'oldest'
    ])
    expect(sortedAccounts(accounts)).not.toBe(accounts)
  })

  it('finds accounts by steamid', () => {
    const account = { steamid: '765' } as SteamAccount
    expect(accountById('765', [account])).toBe(account)
    expect(accountById('766', [account])).toBeUndefined()
  })
})

describe('Steam discovery and readAccounts', () => {
  it('resolves steamExe and loginusersFile from the registry SteamExe value', () => {
    const fixture = makeFixture()
    useFixture(fixture)
    expect(steamExe()).toBe(fixture.exe)
    expect(loginusersFile()).toBe(fixture.vdf)
  })

  it('reads and normalizes accounts from loginusers.vdf', async () => {
    useFixture(makeFixture())
    const accounts = await readAccounts(1)
    expect(accounts).toEqual([
      {
        steamid: '76561198000000001',
        account_name: 'demo_steam',
        persona_name: 'Demo Persona',
        auto_login: false,
        most_recent: true,
        timestamp: 1700000000,
        remember_password: true
      },
      {
        steamid: '76561198000000002',
        account_name: 'bob',
        persona_name: 'Bob',
        auto_login: true,
        most_recent: false,
        timestamp: 1600000000,
        remember_password: false
      }
    ])
  })

  it('returns an empty list when loginusers.vdf does not exist', async () => {
    const fixture = makeFixture('')
    useFixture(fixture)
    expect(fs.existsSync(fixture.vdf)).toBe(false)
    expect(await readAccounts(1)).toEqual([])
  })

  it('skips entries without AccountName and understands yes/true booleans', async () => {
    const fixture = makeFixture(`"users"
{
  "1" { "AccountName" "  " "PersonaName" "Ghost" }
  "2" { "AccountName" "alice" "PersonaName" "Alice" "AutoLogin" "true" "MostRecent" "yes" "RememberPassword" "TRUE" "Timestamp" "not-a-number" }
  "3" { "PersonaName" "No name" }
  "4" "not-an-object"
}`)
    useFixture(fixture)
    const accounts = await readAccounts(1)
    expect(accounts).toEqual([
      {
        steamid: '2',
        account_name: 'alice',
        persona_name: 'Alice',
        auto_login: true,
        most_recent: true,
        timestamp: 0,
        remember_password: true
      }
    ])
  })

  it('fails with SteamError for empty or malformed loginusers.vdf', async () => {
    const empty = makeFixture('   \n')
    useFixture(empty)
    await expect(readAccounts(1)).rejects.toThrow(SteamError)

    const missingUsers = makeFixture('"Other" { "x" "1" }')
    useFixture(missingUsers)
    await expect(readAccounts(1)).rejects.toThrow(/Не удалось прочитать аккаунты Steam/)
  })

  it('uses an isolated EXBOSWITCH_STEAM_HOME fixture instead of the host Steam', async () => {
    const fixture = makeFixture()
    writeFile(path.join(fixture.dir, 'config', 'AutoLoginUser.txt'), 'demo_steam\n')
    const previous = process.env.EXBOSWITCH_STEAM_HOME
    process.env.EXBOSWITCH_STEAM_HOME = fixture.dir
    try {
      expect(steamExe()).toBe(fixture.exe)
      expect(loginusersFile()).toBe(fixture.vdf)
      expect(isRunning()).toBe(true)
      expect(runningAppId()).toBe(0)
      expect((await activeAccount(await readAccounts(1)))?.steamid).toBe('76561198000000001')
      expect(mockReadString).not.toHaveBeenCalled()
    } finally {
      if (previous === undefined) delete process.env.EXBOSWITCH_STEAM_HOME
      else process.env.EXBOSWITCH_STEAM_HOME = previous
    }
  })

  it('reports no Steam when the EXBOSWITCH_STEAM_HOME fixture has no executable', () => {
    const dir = makeTempDir('exboswitch-steam-missing-')
    dirs.push(dir)
    const previous = process.env.EXBOSWITCH_STEAM_HOME
    process.env.EXBOSWITCH_STEAM_HOME = path.join(dir, 'missing')
    try {
      expect(steamExe()).toBeNull()
      expect(loginusersFile()).toBeNull()
      expect(isRunning()).toBe(false)
      expect(runningAppId()).toBe(0)
    } finally {
      if (previous === undefined) delete process.env.EXBOSWITCH_STEAM_HOME
      else process.env.EXBOSWITCH_STEAM_HOME = previous
    }
  })
})

describe('active account selection', () => {
  const accounts: SteamAccount[] = [
    {
      steamid: '1',
      account_name: 'demo_steam',
      persona_name: 'Demo Persona',
      auto_login: false,
      most_recent: true,
      timestamp: 1700000000,
      remember_password: true
    },
    {
      steamid: '2',
      account_name: 'bob',
      persona_name: 'Bob',
      auto_login: true,
      most_recent: false,
      timestamp: 1600000000,
      remember_password: false
    }
  ]

  it('uses AutoLoginUser case-insensitively when set', async () => {
    mockReadString.mockImplementation((_key, valueName) =>
      valueName === 'AutoLoginUser' ? '  DEMO_STEAM ' : null
    )
    expect((await activeAccount(accounts))?.steamid).toBe('1')
    expect(mockRunning).not.toHaveBeenCalled()
  })

  it('returns null when AutoLoginUser points at an unknown account', async () => {
    mockReadString.mockImplementation((_key, valueName) =>
      valueName === 'AutoLoginUser' ? 'ghost' : null
    )
    expect(await activeAccount(accounts)).toBeNull()
  })

  it('returns null on the account picker when Steam is not running', async () => {
    mockReadString.mockReturnValue(null)
    mockRunning.mockReturnValue(false)
    expect(await activeAccount(accounts)).toBeNull()
  })

  it('falls back to most_recent or the newest timestamp while Steam is starting', async () => {
    mockReadString.mockReturnValue(null)
    mockRunning.mockReturnValue(true)
    expect((await activeAccount(accounts))?.steamid).toBe('1')
    const noRecent = accounts.map((account) => ({ ...account, most_recent: false }))
    expect((await activeAccount(noRecent))?.steamid).toBe('1')
  })

  it('returns null without accounts', async () => {
    expect(await activeAccount([])).toBeNull()
  })

  it('reads the running app id from the registry', () => {
    mockReadDword.mockReturnValue(1234)
    expect(runningAppId()).toBe(1234)
    expect(mockReadDword).toHaveBeenCalledWith(STEAM_KEY, 'RunningAppID', 'HKCU')

    mockReadDword.mockReturnValue(null)
    mockReadString.mockImplementation((_key, valueName) =>
      valueName === 'RunningAppID' ? '4321' : null
    )
    expect(runningAppId()).toBe(4321)

    mockReadString.mockReturnValue(null)
    expect(runningAppId()).toBe(0)
  })
})

describe('switchAccount / prepareLogin / openSteam', () => {
  it('errors when loginusers.vdf is missing even if steam.exe exists', async () => {
    const fixture = makeFixture('')
    useFixture(fixture)
    await expect(switchAccount('76561198000000001')).rejects.toThrow(
      'Steam не найден на этом компьютере.'
    )
    await expect(prepareLogin()).rejects.toThrow('Steam не найден на этом компьютере.')
  })

  it('rejects a steamid that is not present in loginusers.vdf', async () => {
    useFixture(makeFixture())
    await expect(switchAccount('999')).rejects.toThrow(
      'Этот Steam-аккаунт больше не сохранён в Steam.'
    )
  })

  it('is a no-op when Steam is already running under the target account', async () => {
    const fixture = makeFixture()
    useFixture(fixture, 'demo_steam')
    mockRunning.mockReturnValue(true)
    const logs: string[] = []
    const account = await switchAccount('76561198000000001', (m) => logs.push(m))
    expect(account.account_name).toBe('demo_steam')
    expect(logs).toEqual(['Steam уже использует Demo Persona (demo_steam).'])
    expect(mockWriteString).not.toHaveBeenCalled()
    expect(fs.readFileSync(fixture.vdf, 'utf8')).toBe(SAMPLE_VDF)
    expect(fs.existsSync(`${fixture.vdf}.exboswitch.bak`)).toBe(false)
  })

  it('rewrites loginusers.vdf, updates AutoLoginUser and starts Steam', async () => {
    const fixture = makeFixture()
    useFixture(fixture, 'demo_steam')
    mockRunning
      .mockReturnValueOnce(false) // initial isRunning() in switchAccount
      .mockReturnValueOnce(false) // stopSteam() sees Steam is already closed
      .mockReturnValue(true) // startSteam() wait loop sees it running
    const logs: string[] = []
    const before = Math.floor(Date.now() / 1000)
    const target = await switchAccount('76561198000000002', (m) => logs.push(m))
    const after = Math.floor(Date.now() / 1000)

    expect(target.account_name).toBe('bob')
    expect(fs.readFileSync(`${fixture.vdf}.exboswitch.bak`, 'utf8')).toBe(SAMPLE_VDF)
    expect(fs.existsSync(`${fixture.vdf}.exboswitch.tmp`)).toBe(false)

    const data = parseVdf(fs.readFileSync(fixture.vdf, 'utf8')) as any
    const bob = data.users['76561198000000002']
    const demo = data.users['76561198000000001']
    expect(bob.AutoLogin).toBe('1')
    expect(bob.MostRecent).toBe('1')
    expect(bob.RememberPassword).toBe('1')
    expect(bob.WantsOfflineMode).toBe('0')
    const ts = Number(bob.Timestamp)
    expect(ts).toBeGreaterThanOrEqual(before)
    expect(ts).toBeLessThanOrEqual(after)
    expect(bob.timestamp).toBeUndefined()
    expect(demo.AutoLogin).toBe('0')
    expect(demo.MostRecent).toBe('0')
    expect(demo.WantsOfflineMode).toBe('0')
    expect(demo.RememberPassword).toBe('1')
    expect(demo.Timestamp).toBe('1700000000')

    expect(mockWriteString).toHaveBeenCalledWith(STEAM_KEY, 'AutoLoginUser', 'bob', 'HKCU')
    expect(mockWriteDword).toHaveBeenCalledWith(STEAM_KEY, 'RememberPassword', 1, 'HKCU')
    expect(logs.some((line) => line.includes('Запускаю Steam под аккаунтом bob…'))).toBe(
      true
    )
    expect(logs.some((line) => line.includes('Steam запущен.'))).toBe(true)
  })

  it('stops a running Steam before switching', async () => {
    const fixture = makeFixture()
    useFixture(fixture, 'demo_steam')
    mockRunning
      .mockReturnValueOnce(true) // initial running check
      .mockReturnValueOnce(true) // stopSteam: still running
      .mockReturnValueOnce(false) // stopSteam wait loop: closed
      .mockReturnValue(true) // startSteam wait loop: running again
    const logs: string[] = []
    await switchAccount('76561198000000002', (m) => logs.push(m))
    expect(logs[0]).toBe('Закрываю Steam…')
    expect(logs[1]).toContain('Запускаю Steam под аккаунтом bob…')
  })

  it('signs Steam out to its account picker in prepareLogin', async () => {
    const fixture = makeFixture()
    useFixture(fixture)
    mockRunning.mockReturnValueOnce(false).mockReturnValue(true)
    const logs: string[] = []
    await prepareLogin((m) => logs.push(m))

    const data = parseVdf(fs.readFileSync(fixture.vdf, 'utf8')) as any
    for (const entry of Object.values(data.users) as any[]) {
      expect(entry.AutoLogin).toBe('0')
      expect(entry.MostRecent).toBe('0')
    }
    expect(mockDeleteValue).toHaveBeenCalledWith(STEAM_KEY, 'AutoLoginUser', 'HKCU')
    expect(mockWriteString).not.toHaveBeenCalled()
    expect(logs).toContain('Открываю Steam на экране входа…')
    expect(fs.existsSync(`${fixture.vdf}.exboswitch.bak`)).toBe(true)
  })

  it('opens the Steam main window when Steam is already running', async () => {
    useFixture(makeFixture())
    mockRunning.mockReturnValue(true)
    const logs: string[] = []
    await openSteam((m) => logs.push(m))
    expect(logs).toEqual(['Окно Steam открыто.'])
    expect(mockRunning).toHaveBeenCalledTimes(1)
  })

  it('starts Steam when it is not running', async () => {
    useFixture(makeFixture())
    mockRunning.mockReturnValueOnce(false).mockReturnValue(true)
    const logs: string[] = []
    await openSteam((m) => logs.push(m))
    expect(logs).toEqual(['Steam запущен.'])
    expect(mockRunning).toHaveBeenCalledTimes(2)
  })
})

describe('launchViaSteam', () => {
  it('errors when Steam is not installed', async () => {
    const spy = vi.spyOn(fs, 'statSync').mockImplementation(() => {
      throw new Error('ENOENT')
    })
    try {
      await expect(launchViaSteam()).rejects.toThrow('Steam не найден на этом компьютере.')
    } finally {
      spy.mockRestore()
    }
  })

  it('starts Steam when needed and asks it to launch STALZONE', async () => {
    const fixture = makeFixture()
    useFixture(fixture)
    mockRunning.mockReturnValueOnce(false).mockReturnValue(true)
    const logs: string[] = []
    await launchViaSteam(STALZONE_STEAM_APP_ID, (m) => logs.push(m))
    expect(STALZONE_STEAM_APP_ID).toBe(1818450)
    expect(mockRunning).toHaveBeenCalledTimes(2)
    expect(logs).toEqual([
      'Запускаю Steam…',
      'Передаю Steam команду запуска STALZONE (appid 1818450)…'
    ])
  })

  it('uses a running Steam without restarting it', async () => {
    const fixture = makeFixture()
    useFixture(fixture)
    mockRunning.mockReturnValue(true)
    const logs: string[] = []
    await launchViaSteam(1234, (m) => logs.push(m))
    expect(mockRunning).toHaveBeenCalledTimes(1)
    expect(logs).toEqual(['Передаю Steam команду запуска STALZONE (appid 1234)…'])
  })
})
