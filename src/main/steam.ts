/** Steam account discovery and switching via loginusers.vdf + AutoLoginUser. */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { SteamAccount } from '../shared/types'
import { SteamError } from './errors'
import { isProcessRunning } from './procs'
import { withCleanDllSearch } from './spawn'
import {
  deleteRegistryValue,
  readRegistryDword,
  readRegistryString,
  writeRegistryDword,
  writeRegistryString
} from './winreg'

export { SteamError }

export const STEAM_KEY = 'Software\\Valve\\Steam'
export const STALZONE_STEAM_APP_ID = 1818450

type VdfObject = { [key: string]: VdfValue }
type VdfValue = string | VdfObject

type Token = { kind: 'str'; value: string } | { kind: 'brace'; value: '{' | '}' }

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

/** Isolated previews/tests can point Steam discovery at a fake root. */
function steamHomeOverride(): string | null {
  const value = (process.env.EXBOSWITCH_STEAM_HOME || '').trim()
  return value ? path.resolve(value) : null
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function steamAccountDisplayName(account: SteamAccount): string {
  return account.persona_name || account.account_name
}

export function steamAccountLabel(account: SteamAccount): string {
  if (
    account.persona_name &&
    account.persona_name.toLowerCase() !== account.account_name.toLowerCase()
  ) {
    return `${account.persona_name} (${account.account_name})`
  }
  return account.account_name
}

export function steamAccountInitials(account: SteamAccount): string {
  const text = (steamAccountDisplayName(account) || '?').trim()
  const parts = text.split(/[\s_-]+/).filter(Boolean)
  if (parts.length >= 2) {
    return (Array.from(parts[0])[0] + Array.from(parts[1])[0]).toUpperCase()
  }
  return Array.from(text).slice(0, 2).join('').toUpperCase()
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

function registryString(name: string, key = STEAM_KEY): string | null {
  const override = steamHomeOverride()
  if (override && key === STEAM_KEY) {
    if (name !== 'AutoLoginUser') return null
    try {
      return (
        fs.readFileSync(path.join(override, 'config', 'AutoLoginUser.txt'), 'utf8').trim() || null
      )
    } catch {
      return null
    }
  }
  try {
    return readRegistryString(key, name, 'HKCU')
  } catch {
    return null
  }
}

export function steamExe(): string | null {
  const override = steamHomeOverride()
  if (override) {
    const fake = path.join(override, 'steam.exe')
    return isFile(fake) ? fake : null
  }
  const candidates: string[] = []
  const rawExe = registryString('SteamExe')
  if (rawExe && rawExe.trim()) candidates.push(rawExe.trim().replace(/\//g, '\\'))
  const rawPath = registryString('SteamPath')
  if (rawPath && rawPath.trim()) {
    candidates.push(path.join(rawPath.trim().replace(/\//g, '\\'), 'steam.exe'))
  }
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const pf = process.env.ProgramFiles || 'C:\\Program Files'
  for (const base of [
    path.join(pf86, 'Steam'),
    path.join(pf, 'Steam'),
    'D:\\Steam',
    'E:\\Steam',
    'F:\\Steam'
  ]) {
    candidates.push(path.join(base, 'steam.exe'))
  }
  for (const candidate of candidates) {
    if (isFile(candidate)) return candidate
  }
  return null
}

export function available(): boolean {
  return steamExe() !== null
}

export function loginusersFile(): string | null {
  const exe = steamExe()
  if (!exe) return null
  return path.join(path.dirname(exe), 'config', 'loginusers.vdf')
}

export function isRunning(): boolean {
  if (steamHomeOverride()) return steamExe() !== null
  try {
    return isProcessRunning('steam.exe')
  } catch {
    return false
  }
}

export function runningAppId(): number {
  if (steamHomeOverride()) return 0
  try {
    const dword = readRegistryDword(STEAM_KEY, 'RunningAppID', 'HKCU')
    if (dword !== null) return dword
    const raw = registryString('RunningAppID')
    return raw ? Number.parseInt(raw, 10) || 0 : 0
  } catch {
    return 0
  }
}

async function waitUntil(predicate: () => boolean, timeoutSeconds: number, intervalMs = 500): Promise<boolean> {
  const deadline = Date.now() + timeoutSeconds * 1000
  while (Date.now() < deadline) {
    if (predicate()) return true
    await sleep(intervalMs)
  }
  return predicate()
}

// ---------------------------------------------------------------------------
// VDF parsing / writing
// ---------------------------------------------------------------------------

function* tokenize(text: string): Generator<Token> {
  let index = 0
  const length = text.length
  while (index < length) {
    const char = text[index]
    if (char === ' ' || char === '\t' || char === '\r' || char === '\n' || char === '\uFEFF') {
      index++
      continue
    }
    if (text.startsWith('//', index)) {
      const end = text.indexOf('\n', index)
      index = end < 0 ? length : end + 1
      continue
    }
    if (char === '{' || char === '}') {
      yield { kind: 'brace', value: char }
      index++
      continue
    }
    if (char === '"') {
      index++
      let buffer = ''
      while (index < length) {
        const current = text[index]
        if (current === '\\' && index + 1 < length) {
          const nxt = text[index + 1]
          const escapes: Record<string, string> = { n: '\n', t: '\t', '\\': '\\', '"': '"' }
          buffer += escapes[nxt] ?? nxt
          index += 2
          continue
        }
        if (current === '"') {
          index++
          break
        }
        buffer += current
        index++
      }
      yield { kind: 'str', value: buffer }
      continue
    }
    const start = index
    while (index < length && !' \t\r\n{}"'.includes(text[index])) index++
    yield { kind: 'str', value: text.slice(start, index) }
  }
}

export function parseVdf(text: string): VdfObject {
  const tokens = Array.from(tokenize(text))
  let position = 0

  const parseObject = (): VdfObject => {
    const result: VdfObject = {}
    while (position < tokens.length) {
      const token = tokens[position]
      if (token.kind === 'brace' && token.value === '}') {
        position++
        return result
      }
      if (token.kind === 'brace') {
        position++
        continue
      }
      const key = token.value
      position++
      if (position >= tokens.length) {
        result[key] = ''
        return result
      }
      const following = tokens[position]
      if (following.kind === 'brace' && following.value === '{') {
        position++
        result[key] = parseObject()
      } else if (following.kind === 'brace' && following.value === '}') {
        result[key] = ''
      } else {
        result[key] = following.kind === 'str' ? following.value : ''
        position++
      }
    }
    return result
  }

  const root: VdfObject = {}
  while (position < tokens.length) {
    const token = tokens[position]
    if (token.kind === 'brace') {
      position++
      continue
    }
    const key = token.value
    position++
    if (position < tokens.length) {
      const next = tokens[position]
      if (next.kind === 'brace' && next.value === '{') {
        position++
        root[key] = parseObject()
      } else if (next.kind === 'str') {
        root[key] = next.value
        position++
      } else {
        root[key] = ''
      }
    } else {
      root[key] = ''
    }
  }
  return root
}

export function escapeVdf(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
}

export function dumpVdf(value: VdfObject, level = 0): string {
  const lines: string[] = []
  const pad = '\t'.repeat(level)
  for (const [key, item] of Object.entries(value)) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      lines.push(`${pad}"${escapeVdf(key)}"`)
      lines.push(`${pad}{`)
      lines.push(dumpVdf(item, level + 1))
      lines.push(`${pad}}`)
    } else {
      lines.push(`${pad}"${escapeVdf(key)}"\t\t"${escapeVdf(String(item))}"`)
    }
  }
  return lines.filter((line) => line !== '').join('\n')
}

function asBool(value: unknown): boolean {
  return ['1', 'true', 'yes'].includes(String(value ?? '').trim().toLowerCase())
}

function isObject(value: unknown): value is VdfObject {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function makeAccount(
  steamid: string,
  entry: Record<string, unknown>
): SteamAccount | null {
  const accountName = String(entry.AccountName ?? '').trim()
  if (!accountName) return null
  let timestamp = 0
  // Steam writes "Timestamp"; launchers built on the old Python version wrote
  // lowercase "timestamp". Accept both so existing files keep their ordering.
  const rawTimestamp = entry.Timestamp ?? entry.timestamp ?? '0'
  const parsed = Number.parseInt(String(rawTimestamp), 10)
  if (Number.isFinite(parsed)) timestamp = parsed
  return {
    steamid,
    account_name: accountName,
    persona_name: String(entry.PersonaName ?? ''),
    auto_login: asBool(entry.AutoLogin),
    most_recent: asBool(entry.MostRecent),
    timestamp,
    remember_password: asBool(entry.RememberPassword)
  }
}

export async function readAccounts(retries = 3): Promise<SteamAccount[]> {
  const file = loginusersFile()
  if (file === null || !fs.existsSync(file)) return []
  let lastError: unknown = null
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
      if (!text.trim()) throw new SteamError('Файл loginusers.vdf пуст')
      const data = parseVdf(text)
      const users = data.users
      if (!isObject(users)) throw new SteamError('В loginusers.vdf нет раздела users')
      const accounts: SteamAccount[] = []
      for (const [steamid, entry] of Object.entries(users)) {
        if (!isObject(entry)) continue
        const account = makeAccount(steamid, entry)
        if (account) accounts.push(account)
      }
      return accounts
    } catch (exc) {
      lastError = exc
      await sleep(250 * (attempt + 1))
    }
  }
  throw new SteamError(`Не удалось прочитать аккаунты Steam: ${lastError}`)
}

export function accountById(
  steamid: string,
  accounts: SteamAccount[]
): SteamAccount | undefined {
  return accounts.find((account) => account.steamid === String(steamid))
}

export async function activeAccount(
  accounts?: SteamAccount[]
): Promise<SteamAccount | null> {
  const items = accounts ?? (await readAccounts())
  if (!items.length) return null
  const auto = registryString('AutoLoginUser')
  if (auto && auto.trim()) {
    const wanted = auto.trim().toLowerCase()
    return items.find((account) => account.account_name.toLowerCase() === wanted) ?? null
  }
  // AutoLoginUser is cleared when Steam sits on its account picker. Only fall
  // back to the most recent account while Steam is starting up and may not
  // have written the registry value yet.
  if (!isRunning()) return null
  const recent = items.find((account) => account.most_recent)
  if (recent) return recent
  return items.reduce((best, account) => (account.timestamp > best.timestamp ? account : best), items[0])
}

export function sortedAccounts(accounts: SteamAccount[]): SteamAccount[] {
  return [...accounts].sort((a, b) => {
    const ka = [Number(a.most_recent), Number(a.auto_login), a.timestamp]
    const kb = [Number(b.most_recent), Number(b.auto_login), b.timestamp]
    for (let i = 0; i < 3; i++) {
      if (ka[i] !== kb[i]) return kb[i] - ka[i]
    }
    return 0
  })
}

// ---------------------------------------------------------------------------
// Switching
// ---------------------------------------------------------------------------

function setAutoLogin(accountName: string): void {
  const okName = writeRegistryString(STEAM_KEY, 'AutoLoginUser', accountName, 'HKCU')
  // Makes future switches silent for accounts with a valid cached token.
  const okRemember = writeRegistryDword(STEAM_KEY, 'RememberPassword', 1, 'HKCU')
  if (!okName || !okRemember) {
    throw new SteamError('Не удалось записать настройки автовхода Steam в реестр.')
  }
}

function clearAutoLogin(): void {
  deleteRegistryValue(STEAM_KEY, 'AutoLoginUser', 'HKCU')
}

function backup(file: string): string {
  const backupPath = `${file}.exboswitch.bak`
  try {
    fs.copyFileSync(file, backupPath)
  } catch {
    // ignore backup errors
  }
  return backupPath
}

function writeLoginusers(file: string, data: VdfObject): void {
  backup(file)
  const text = `${dumpVdf(data)}\n`
  // Validate our own output before replacing the real file.
  const parsed = parseVdf(text)
  if (!isObject(parsed.users)) {
    throw new SteamError('Отказываюсь записывать некорректный loginusers.vdf')
  }
  const temporary = `${file}.exboswitch.tmp`
  fs.writeFileSync(temporary, text, { encoding: 'utf8' })
  fs.renameSync(temporary, file)
}

async function stopSteam(exe: string, log: (message: string) => void, timeoutSeconds = 40): Promise<void> {
  if (!isRunning()) return
  log('Закрываю Steam…')
  try {
    withCleanDllSearch(() =>
      spawnSync(exe, ['-shutdown'], {
        stdio: 'ignore',
        timeout: 20000,
        windowsHide: true
      })
    )
  } catch {
    // ignore shutdown launch failures
  }
  if (!(await waitUntil(() => !isRunning(), timeoutSeconds))) {
    throw new SteamError(
      'Steam не закрылся. Закройте его вручную (в том числе из трея) и повторите.'
    )
  }
}

async function startSteam(exe: string): Promise<void> {
  if (!fs.existsSync(exe)) throw new SteamError(`Не удалось запустить Steam: файл не найден (${exe})`)
  try {
    const child = withCleanDllSearch(() =>
      spawn(exe, [], {
        cwd: path.dirname(exe),
        stdio: 'ignore',
        windowsHide: false,
        detached: false
      })
    )
    child.on('error', () => undefined)
    child.unref()
  } catch (exc) {
    const message = exc instanceof Error ? exc.message : String(exc)
    throw new SteamError(`Не удалось запустить Steam: ${message}`)
  }
  if (!(await waitUntil(isRunning, 60))) {
    throw new SteamError('Steam не запустился за отведённое время.')
  }
}

/** Make `steamid` the account Steam logs into, restarting Steam. */
export async function switchAccount(
  steamid: string,
  log: (message: string) => void = () => undefined
): Promise<SteamAccount> {
  const exe = steamExe()
  const file = loginusersFile()
  if (exe === null || file === null || !fs.existsSync(file)) {
    throw new SteamError('Steam не найден на этом компьютере.')
  }

  const accounts = await readAccounts()
  const target = accountById(steamid, accounts)
  if (!target) throw new SteamError('Этот Steam-аккаунт больше не сохранён в Steam.')

  const running = isRunning()
  const current = await activeAccount(accounts)
  if (running && current !== null && current.steamid === target.steamid) {
    log(`Steam уже использует ${steamAccountLabel(target)}.`)
    return target
  }

  await stopSteam(exe, log)

  // Steam may have rewritten the file while shutting down; read it again.
  const data = parseVdf(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  const users = data.users
  if (!isObject(users)) throw new SteamError('Файл loginusers.vdf имеет неожиданный формат.')

  const now = String(Math.floor(Date.now() / 1000))
  let found = false
  for (const [entryId, entry] of Object.entries(users)) {
    if (!isObject(entry)) continue
    const isTarget = String(entryId) === target.steamid
    if (isTarget) {
      found = true
      // Normalize to Steam's canonical key and drop the legacy lowercase one.
      delete entry.timestamp
      entry.Timestamp = now
      entry.RememberPassword = '1'
    }
    entry.AutoLogin = isTarget ? '1' : '0'
    entry.MostRecent = isTarget ? '1' : '0'
    entry.WantsOfflineMode = '0'
  }
  if (!found) throw new SteamError('Целевой аккаунт исчез из loginusers.vdf.')

  writeLoginusers(file, data)
  setAutoLogin(target.account_name)
  log(`Запускаю Steam под аккаунтом ${steamAccountLabel(target)}…`)
  await startSteam(exe)
  log('Steam запущен. Если появится вход или Steam Guard, войдите один раз.')
  return target
}

/** Sign Steam out to its account picker so a new account can be added. */
export async function prepareLogin(
  log: (message: string) => void = () => undefined
): Promise<void> {
  const exe = steamExe()
  const file = loginusersFile()
  if (exe === null || file === null || !fs.existsSync(file)) {
    throw new SteamError('Steam не найден на этом компьютере.')
  }

  await stopSteam(exe, log)

  const data = parseVdf(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  const users = data.users
  if (!isObject(users)) throw new SteamError('Файл loginusers.vdf имеет неожиданный формат.')
  for (const entry of Object.values(users)) {
    if (isObject(entry)) {
      entry.AutoLogin = '0'
      entry.MostRecent = '0'
    }
  }
  writeLoginusers(file, data)
  clearAutoLogin()
  log('Открываю Steam на экране входа…')
  await startSteam(exe)
}

/** Ask Steam to launch STALZONE under the account Steam is signed in with. */
export async function launchViaSteam(
  appId: number = STALZONE_STEAM_APP_ID,
  log: (message: string) => void = () => undefined
): Promise<void> {
  const exe = steamExe()
  if (exe === null) throw new SteamError('Steam не найден на этом компьютере.')
  if (!isRunning()) {
    log('Запускаю Steam…')
    await startSteam(exe)
  }
  try {
    const child = withCleanDllSearch(() =>
      spawn(exe, ['-applaunch', String(appId)], {
        cwd: path.dirname(exe),
        stdio: 'ignore',
        windowsHide: false,
        detached: false
      })
    )
    child.on('error', () => undefined)
    child.unref()
  } catch (exc) {
    const message = exc instanceof Error ? exc.message : String(exc)
    throw new SteamError(`Не удалось запустить игру через Steam: ${message}`)
  }
  log(`Передаю Steam команду запуска STALZONE (appid ${appId})…`)
}

/** Start Steam or bring its main window up. */
export async function openSteam(
  log: (message: string) => void = () => undefined
): Promise<void> {
  const exe = steamExe()
  if (exe === null) throw new SteamError('Steam не найден на этом компьютере.')
  if (isRunning()) {
    try {
      const child = withCleanDllSearch(() =>
        spawn(exe, ['steam://open/main'], {
          cwd: path.dirname(exe),
          stdio: 'ignore',
          windowsHide: false,
          detached: false
        })
      )
      child.on('error', () => undefined)
      child.unref()
    } catch {
      // ignore
    }
    log('Окно Steam открыто.')
    return
  }
  await startSteam(exe)
  log('Steam запущен.')
}
