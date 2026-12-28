/** Game discovery, launch command construction, process management and log tailing. */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { GameError } from './errors'
import { appDir, resourcePath } from './paths'
import { listProcesses } from './procs'
import { withCleanDllSearch } from './spawn'
import { readRegistryString } from './winreg'

export { GameError }

export const GAME_DIR_NAME = 'STALZONE'
export const GAME_EXE_NAMES = new Set([
  'stalzone.exe',
  'stalzonew.exe',
  'exenslauncher.exe',
  'stalzoner.exe',
  'start_protected_game.exe'
])

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

function norm(p: string): string {
  // Windows os.path.normcase equivalent for path comparisons.
  return path.resolve(p).replace(/\//g, '\\').toLowerCase()
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class GameInstall {
  readonly root: string

  constructor(root: string) {
    this.root = root
  }

  get archDir(): string {
    for (const rel of ['bin_ru\\win64', 'bin_global\\win64']) {
      const candidate = path.join(this.root, rel)
      if (isFile(path.join(candidate, 'java', 'bin', 'ExensLauncher.exe'))) return candidate
    }
    // Fall back to the RU layout so the error message is useful.
    return path.join(this.root, 'bin_ru', 'win64')
  }

  /** Folder holding classes.jar / libs.jar (bin_ru or bin_global). */
  get clientBaseDir(): string {
    return path.dirname(this.archDir)
  }

  get exensExe(): string {
    return path.join(this.archDir, 'java', 'bin', 'ExensLauncher.exe')
  }

  get gameExe(): string {
    const windowed = path.join(this.archDir, 'java', 'bin', 'stalzonew.exe')
    if (fs.existsSync(windowed)) return windowed
    return this.consoleExe
  }

  get consoleExe(): string {
    return path.join(this.archDir, 'java', 'bin', 'stalzone.exe')
  }

  get assetsDir(): string {
    return path.join(this.root, 'assets')
  }

  isValid(): boolean {
    return (
      fs.existsSync(this.exensExe) &&
      fs.existsSync(path.join(this.clientBaseDir, 'classes.jar')) &&
      fs.existsSync(this.assetsDir)
    )
  }
}

export function steamRoots(): string[] {
  const found: string[] = []
  const registryCandidates: Array<[string, 'HKCU' | 'HKLM', string]> = [
    ['Software\\Valve\\Steam', 'HKCU', 'SteamPath'],
    ['SOFTWARE\\WOW6432Node\\Valve\\Steam', 'HKLM', 'InstallPath'],
    ['SOFTWARE\\Valve\\Steam', 'HKLM', 'InstallPath']
  ]
  for (const [key, hive, valueName] of registryCandidates) {
    const value = readRegistryString(key, valueName, hive)
    if (value && value.trim()) found.push(value)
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
    found.push(base)
  }

  const extra: string[] = []
  for (const steam of found) {
    const vdf = path.join(steam, 'steamapps', 'libraryfolders.vdf')
    if (!fs.existsSync(vdf)) continue
    try {
      const text = fs.readFileSync(vdf, 'utf8')
      for (const match of text.matchAll(/"path"\s+"([^"]+)"/g)) {
        extra.push(match[1].replace(/\\\\/g, '\\'))
      }
    } catch {
      // ignore unreadable libraryfolders.vdf
    }
  }
  found.push(...extra)

  const seen = new Set<string>()
  const result: string[] = []
  for (const candidate of found) {
    const key = norm(candidate)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(candidate)
  }
  return result
}

export function detectGame(config?: { game_root?: string; launcher_root?: string } | null): GameInstall | null {
  const candidates: string[] = []
  if (config?.game_root) candidates.push(config.game_root)
  if (config?.launcher_root) candidates.push(path.join(config.launcher_root, GAME_DIR_NAME))
  for (const steam of steamRoots()) {
    candidates.push(path.join(steam, 'steamapps', 'common', GAME_DIR_NAME))
  }

  const seen = new Set<string>()
  for (const root of candidates) {
    if (!root) continue
    const key = norm(root)
    if (seen.has(key)) continue
    seen.add(key)
    const install = new GameInstall(root)
    if (install.isValid()) return install
  }
  return null
}

export function bootstrapCandidates(config?: { launcher_root?: string } | null): string[] {
  const candidates: string[] = []
  if (config?.launcher_root) candidates.push(path.join(config.launcher_root, 'bootstrap.jar'))
  const dir = appDir()
  candidates.push(path.join(path.dirname(dir), 'bootstrap.jar'))
  candidates.push(path.join(dir, 'bootstrap.jar'))
  candidates.push('E:\\games\\EXBO\\bootstrap.jar')
  candidates.push(resourcePath(path.join('bin', 'bootstrap.jar')))
  return candidates
}

export function bootstrapSha1(config?: { launcher_root?: string } | null): string {
  for (const file of bootstrapCandidates(config)) {
    if (!fs.existsSync(file)) continue
    try {
      return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex')
    } catch {
      continue
    }
  }
  throw new GameError('bootstrap.jar не найден (нужен для входа в аккаунт)')
}

/** Split a Windows command line, honoring double quotes. */
export function splitWindowsArgs(command: string): string[] {
  const args: string[] = []
  let current = ''
  let inQuotes = false
  for (const ch of command) {
    if (ch === '"') {
      inQuotes = !inQuotes
    } else if (/\s/.test(ch) && !inQuotes) {
      if (current) {
        args.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current) args.push(current)
  return args
}

/**
 * Resolve a run-command classpath entry against the local install.
 * The server template uses bare names such as `classes.jar`; the Steam build stores
 * them in bin_ru (or bin_global), so resolve each entry to wherever it actually exists.
 */
function resolveClasspath(entry: string, root: string, baseDir: string): string {
  if (path.isAbsolute(entry) || (/^[A-Za-z]:/.test(entry) && entry.length > 1)) return entry
  for (const base of [root, baseDir]) {
    const candidate = path.join(base, entry)
    if (fs.existsSync(candidate)) return candidate
  }
  return entry
}

function fixClasspath(args: string[], root: string, baseDir: string): void {
  for (let index = 0; index < args.length; index++) {
    const low = args[index].toLowerCase()
    if (['-classpath', '-cp', '--class-path'].includes(low) && index + 1 < args.length) {
      const entries = args[index + 1]
        .split(';')
        .filter((part) => part.trim())
        .map((part) => resolveClasspath(part, root, baseDir))
      const patchAssets = path.join(baseDir, 'patchassets')
      if (
        fs.existsSync(patchAssets) &&
        !entries.some((part) => path.isAbsolute(part) && norm(part) === norm(patchAssets))
      ) {
        entries.push(patchAssets)
      }
      args[index + 1] = entries.join(';')
      return
    }
  }
}

/**
 * Point the client at the actual `patchassets` folder. The server template assumes
 * it sits next to the game root, but the Steam build keeps it inside bin_ru/bin_global.
 */
function fixPatchAssets(args: string[], install: GameInstall): void {
  const patchDir = path.join(install.clientBaseDir, 'patchassets')
  if (!isDir(patchDir)) return
  const value = `-Dpatch_assets_dir=${patchDir}`
  for (let index = 0; index < args.length; index++) {
    if (args[index].toLowerCase().startsWith('-dpatch_assets_dir=')) {
      args[index] = value
      return
    }
  }
  const mainIndex = args.indexOf('exbo.stalcraft.engine.clientcore.Main')
  if (mainIndex >= 0) {
    args.splice(mainIndex, 0, value)
  }
}

/** Apply the official launcher's placeholder substitution rules. */
export function buildLaunchArgs(
  runCommand: string,
  root: string,
  login: string,
  session: string,
  displayLogin: string,
  memoryMb = 3072
): string[] {
  const install = new GameInstall(root)
  const arch = install.archDir
  const cd = root
  const dlogin = Buffer.from(displayLogin || login, 'utf16le').toString('base64')

  let text = runCommand
  text = text.replaceAll('<java>', arch)
  text = text.replaceAll('<cd>', cd)
  text = text.replaceAll('<usr>', login)
  text = text.replaceAll('<sess>', session)
  text = text.replaceAll('<mem>', String(Math.trunc(memoryMb)))
  text = text.replaceAll('/', '\\')
  text = text.replaceAll('<dlogin>', dlogin)

  const args = splitWindowsArgs(text)
  fixClasspath(args, root, install.clientBaseDir)
  fixPatchAssets(args, install)

  // The server template uses stalzone.exe (console build); prefer the windowed build.
  const windowed = path.join(install.archDir, 'java', 'bin', 'stalzonew.exe')
  if (fs.existsSync(windowed)) {
    for (let index = 0; index < args.length; index++) {
      const low = args[index].toLowerCase()
      if (low.endsWith('\\stalzone.exe') || low.endsWith('/stalzone.exe')) {
        args[index] = args[index].slice(0, -'stalzone.exe'.length) + 'stalzonew.exe'
        break
      }
    }
  }
  return args
}

/** Printable command line with the game session masked. */
export function displayCommand(args: string[]): string {
  const out: string[] = []
  let maskNext = false
  for (const arg of args) {
    if (maskNext) {
      out.push('<session-hidden>')
      maskNext = false
      continue
    }
    if (arg.toLowerCase() === '--session') {
      out.push(arg)
      maskNext = true
      continue
    }
    if (arg.toLowerCase().startsWith('--session=')) {
      out.push('--session=<session-hidden>')
      continue
    }
    out.push(arg.includes(' ') ? `"${arg}"` : arg)
  }
  return out.join(' ')
}

export interface LaunchedGame {
  pid: number
  child: ChildProcess
}

export function launchGame(game: GameInstall, args: string[]): LaunchedGame {
  if (!args.length) throw new GameError('Пустая команда запуска')
  if (!fs.existsSync(args[0])) {
    throw new GameError(`Не удалось запустить игру: файл не найден (${args[0]})`)
  }
  try {
    const child = withCleanDllSearch(() =>
      spawn(args[0], args.slice(1), {
        cwd: game.root,
        stdio: 'ignore',
        windowsHide: true,
        detached: false
      })
    )
    child.on('error', () => {
      // Asynchronous spawn errors are surfaced by the process poll instead.
    })
    if (!child.pid) {
      throw new GameError('Не удалось запустить игру: процесс не создан')
    }
    child.unref()
    return { pid: child.pid, child }
  } catch (exc) {
    if (exc instanceof GameError) throw exc
    const message = exc instanceof Error ? exc.message : String(exc)
    throw new GameError(`Не удалось запустить игру: ${message}`)
  }
}

// ---------------------------------------------------------------------------
// Process discovery
// ---------------------------------------------------------------------------

export function findGamePids(root: string): number[] {
  if (!root) return []
  const rootNorm = `${norm(root)}\\`
  const result: number[] = []
  for (const proc of listProcesses()) {
    const name = (proc.path.split(/[\\/]/).pop() || '').toLowerCase()
    if (!GAME_EXE_NAMES.has(name)) continue
    if (norm(proc.path).startsWith(rootNorm)) result.push(proc.pid)
  }
  return result
}

export async function killGameProcesses(root: string): Promise<number[]> {
  const pids = findGamePids(root)
  if (!pids.length) return []
  for (const pid of pids) {
    try {
      withCleanDllSearch(() =>
        spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
          stdio: 'ignore',
          timeout: 10000,
          windowsHide: true
        })
      )
    } catch {
      // ignore; the wait loop below decides whether the process is gone
    }
  }
  // Give Windows a moment to reap the process tree.
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    if (!findGamePids(root).length) break
    await sleep(250)
  }
  return pids
}

// ---------------------------------------------------------------------------
// Client log monitoring
// ---------------------------------------------------------------------------

export const INTERESTING_LOG =
  /Distributor|Configured user|Starting game|BACKEND_LOGIN|GAME_SERVER|session state|Initializing session|Exception|ERROR|FATAL/i

function decodeLine(raw: Buffer): string {
  return raw.toString('utf8').replace(/^\uFEFF/, '').replace(/\r$/, '')
}

/**
 * Tail logs/client.log, tolerating the game's log rotation. Resolves when the
 * timeout elapses or `signal` is aborted.
 */
export async function monitorClientLog(
  root: string,
  onLine: (line: string) => void,
  signal: AbortSignal,
  timeoutSeconds = 120
): Promise<void> {
  const logPath = path.join(root, 'logs', 'client.log')
  let beforeMtime: number | null = null
  let beforeSize = 0
  try {
    const stat = fs.statSync(logPath)
    beforeMtime = stat.mtimeMs
    beforeSize = stat.size
  } catch {
    // log file does not exist yet
  }

  const deadline = Date.now() + timeoutSeconds * 1000
  let offset = 0
  while (Date.now() < deadline && !signal.aborted) {
    let stat: fs.Stats
    try {
      stat = fs.statSync(logPath)
    } catch {
      await sleep(400)
      continue
    }
    // Appending updates mtime too, so only a size drop or a same-size rewrite
    // counts as rotation; otherwise tail from the previous size.
    const rotated =
      beforeMtime === null ||
      stat.size < beforeSize ||
      (stat.size === beforeSize && stat.mtimeMs !== beforeMtime)
    if (rotated) {
      offset = 0
      beforeMtime = stat.mtimeMs
      beforeSize = stat.size
      break
    }
    if (stat.size > beforeSize) {
      offset = beforeSize
      break
    }
    await sleep(400)
  }

  let fd: number | null = null
  try {
    fd = fs.openSync(logPath, 'r')
    let position = offset
    let rest = Buffer.alloc(0)
    const chunk = Buffer.alloc(65536)
    const consume = (flush: boolean): void => {
      let newline = rest.indexOf(0x0a)
      while (newline >= 0) {
        const line = decodeLine(rest.subarray(0, newline))
        rest = rest.subarray(newline + 1)
        if (line) onLine(line)
        newline = rest.indexOf(0x0a)
      }
      if (flush && rest.toString('utf8').trim()) {
        onLine(rest.toString('utf8').trim())
        rest = Buffer.alloc(0)
      }
    }
    while (Date.now() < deadline && !signal.aborted) {
      let bytesRead = 0
      try {
        bytesRead = fs.readSync(fd, chunk, 0, chunk.length, position)
      } catch {
        bytesRead = 0
      }
      if (bytesRead > 0) {
        position += bytesRead
        rest = Buffer.concat([rest, chunk.subarray(0, bytesRead)])
        consume(false)
      }
      await sleep(350)
    }
    consume(true)
  } catch {
    // log file disappeared or is unreadable
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd)
      } catch {
        // ignore
      }
    }
  }
}
