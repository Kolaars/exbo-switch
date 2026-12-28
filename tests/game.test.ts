import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GameError } from '../src/main/errors'
import {
  GAME_EXE_NAMES,
  GameInstall,
  INTERESTING_LOG,
  bootstrapSha1,
  buildLaunchArgs,
  detectGame,
  displayCommand,
  findGamePids,
  killGameProcesses,
  launchGame,
  monitorClientLog,
  splitWindowsArgs
} from '../src/main/game'
import { configureRuntimePaths, resetRuntimePaths } from '../src/main/paths'
import { makeFakeGame, makeTempDir, removeDir, writeFile } from './helpers'

const dirs: string[] = []

function tempDir(): string {
  const dir = makeTempDir('exboswitch-game-')
  dirs.push(dir)
  return dir
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

afterEach(() => {
  resetRuntimePaths()
  for (const dir of dirs.splice(0)) removeDir(dir)
})

describe('GameInstall layout detection', () => {
  it('finds the RU layout, exes and validity markers', () => {
    const root = makeFakeGame(tempDir())
    const install = new GameInstall(root)
    const arch = path.join(root, 'bin_ru', 'win64')
    expect(install.archDir).toBe(arch)
    expect(install.clientBaseDir).toBe(path.join(root, 'bin_ru'))
    expect(install.exensExe).toBe(path.join(arch, 'java', 'bin', 'ExensLauncher.exe'))
    expect(install.consoleExe).toBe(path.join(arch, 'java', 'bin', 'stalzone.exe'))
    expect(install.gameExe).toBe(path.join(arch, 'java', 'bin', 'stalzonew.exe'))
    expect(install.assetsDir).toBe(path.join(root, 'assets'))
    expect(install.isValid()).toBe(true)
  })

  it('supports the bin_global layout', () => {
    const root = makeFakeGame(tempDir(), { layout: 'bin_global' })
    const install = new GameInstall(root)
    expect(install.archDir).toBe(path.join(root, 'bin_global', 'win64'))
    expect(install.clientBaseDir).toBe(path.join(root, 'bin_global'))
    expect(install.isValid()).toBe(true)
  })

  it('falls back to the console exe when stalzonew.exe is absent', () => {
    const root = makeFakeGame(tempDir(), { windowed: false })
    const install = new GameInstall(root)
    expect(install.gameExe).toBe(install.consoleExe)
  })

  it('reports invalid installs with a readable fallback arch dir', () => {
    const root = tempDir()
    const install = new GameInstall(root)
    expect(install.archDir).toBe(path.join(root, 'bin_ru', 'win64'))
    expect(install.isValid()).toBe(false)

    makeFakeGame(root, { layout: 'bin_global' })
    fs.rmSync(path.join(root, 'assets'), { recursive: true, force: true })
    expect(install.isValid()).toBe(false)

    fs.mkdirSync(path.join(root, 'assets'))
    fs.rmSync(path.join(root, 'bin_global', 'classes.jar'))
    expect(install.isValid()).toBe(false)
  })
})

describe('detectGame', () => {
  it('prefers a valid configured game_root over launcher_root', () => {
    const home = tempDir()
    const gameRoot = makeFakeGame(path.join(home, 'custom-game'))
    const launcherRoot = path.join(home, 'launcher')
    makeFakeGame(path.join(launcherRoot, 'STALZONE'))

    expect(detectGame({ game_root: gameRoot, launcher_root: launcherRoot })?.root).toBe(gameRoot)

    const broken = path.join(home, 'broken')
    fs.mkdirSync(broken, { recursive: true })
    expect(detectGame({ game_root: broken, launcher_root: launcherRoot })?.root).toBe(
      path.join(launcherRoot, 'STALZONE')
    )
  })
})

describe('bootstrapSha1', () => {
  it('computes the SHA-1 of bootstrap.jar from the configured app directory', () => {
    const dir = tempDir()
    const content = Buffer.from('fake bootstrap jar bytes')
    writeFile(path.join(dir, 'bootstrap.jar'), content)
    configureRuntimePaths({ appDir: dir, resourceRoot: dir })
    expect(bootstrapSha1()).toBe(crypto.createHash('sha1').update(content).digest('hex'))
    expect(bootstrapSha1({ launcher_root: dir })).toBe(
      crypto.createHash('sha1').update(content).digest('hex')
    )
  })

  it('prefers launcher_root/bootstrap.jar when provided', () => {
    const app = tempDir()
    const launcher = tempDir()
    writeFile(path.join(app, 'bootstrap.jar'), 'app-jar')
    writeFile(path.join(launcher, 'bootstrap.jar'), 'launcher-jar')
    configureRuntimePaths({ appDir: app, resourceRoot: app })
    expect(bootstrapSha1({ launcher_root: launcher })).toBe(
      crypto.createHash('sha1').update('launcher-jar').digest('hex')
    )
  })
})

describe('splitWindowsArgs', () => {
  it('splits on whitespace outside double quotes', () => {
    expect(splitWindowsArgs('a  b\t"c d" e')).toEqual(['a', 'b', 'c d', 'e'])
  })

  it('keeps empty and quoted fragments in one argument', () => {
    expect(splitWindowsArgs('"C:\\Program Files\\STALZONE\\stalzonew.exe" -x""')).toEqual([
      'C:\\Program Files\\STALZONE\\stalzonew.exe',
      '-x'
    ])
  })

  it('joins unclosed quotes and handles empty strings', () => {
    expect(splitWindowsArgs('')).toEqual([])
    expect(splitWindowsArgs('   ')).toEqual([])
    expect(splitWindowsArgs('one "two three')).toEqual(['one', 'two three'])
  })
})

describe('buildLaunchArgs', () => {
  function template(): string {
    return [
      '<java>\\java\\bin\\stalzone.exe',
      '-classpath "classes.jar;libs.jar;extra/missing.jar;C:/abs/keep.jar"',
      '-Dpatch_assets_dir=<cd>/patchassets',
      '-Xmx<mem>m',
      '-Dlogin=<usr>',
      '-Dsession=<sess>',
      '-Ddisplay=<dlogin>',
      'exbo.stalcraft.engine.clientcore.Main',
      '--session',
      '<sess>'
    ].join(' ')
  }

  it('substitutes placeholders, resolves classpath entries, fixups paths and prefers stalzonew.exe', () => {
    const root = makeFakeGame(tempDir())
    const args = buildLaunchArgs(template(), root, 'testuser', 'deadbeef', 'Test 204', 4096)

    const arch = path.join(root, 'bin_ru', 'win64')
    const base = path.join(root, 'bin_ru')
    const dlogin = Buffer.from('Test 204', 'utf16le').toString('base64')

    expect(args[0]).toBe(path.join(arch, 'java', 'bin', 'stalzonew.exe'))
    expect(args[1]).toBe('-classpath')
    const cp = args[2].split(';')
    expect(cp[0].toLowerCase()).toBe(path.join(base, 'classes.jar').toLowerCase())
    expect(cp[1].toLowerCase()).toBe(path.join(base, 'libs.jar').toLowerCase())
    // Missing entries are left as the template wrote them (with / turned into \).
    expect(cp[2]).toBe('extra\\missing.jar')
    expect(cp[3]).toBe('C:\\abs\\keep.jar')
    expect(cp[4].toLowerCase()).toBe(path.join(base, 'patchassets').toLowerCase())

    expect(args[3]).toBe(`-Dpatch_assets_dir=${path.join(base, 'patchassets')}`)
    expect(args[4]).toBe('-Xmx4096m')
    expect(args[5]).toBe('-Dlogin=testuser')
    expect(args[6]).toBe('-Dsession=deadbeef')
    expect(args[7]).toBe(`-Ddisplay=${dlogin}`)
    expect(args[8]).toBe('exbo.stalcraft.engine.clientcore.Main')
    expect(args.slice(9)).toEqual(['--session', 'deadbeef'])
  })

  it('adds -Dpatch_assets_dir before Main when the template omits it', () => {
    const root = makeFakeGame(tempDir())
    const command =
      '<java>/java/bin/stalzone.exe -cp "classes.jar" -Xmx<mem>m exbo.stalcraft.engine.clientcore.Main --session=<sess>'
    const args = buildLaunchArgs(command, root, 'bob', 'cafe', 'Bob', 3072)
    const base = path.join(root, 'bin_ru')
    expect(args[0]).toContain('stalzonew.exe')
    expect(args).toContain(`-Dpatch_assets_dir=${path.join(base, 'patchassets')}`)
    const mainIndex = args.indexOf('exbo.stalcraft.engine.clientcore.Main')
    expect(args[mainIndex - 1]).toBe(`-Dpatch_assets_dir=${path.join(base, 'patchassets')}`)
    expect(args).toContain('--session=cafe')
  })

  it('keeps stalzone.exe when the windowed build is absent', () => {
    const root = makeFakeGame(tempDir(), { windowed: false })
    const command = '<java>/java/bin/stalzone.exe -Xmx<mem>m exbo.stalcraft.engine.clientcore.Main'
    const args = buildLaunchArgs(command, root, 'bob', 's', 'Bob', 2048)
    expect(args[0]).toBe(path.join(root, 'bin_ru', 'win64', 'java', 'bin', 'stalzone.exe'))
  })

  it('leaves the classpath alone when patchassets is missing', () => {
    const root = makeFakeGame(tempDir(), { patchAssets: false })
    const command = '<java>/java/bin/stalzone.exe -classpath "classes.jar" exbo.stalcraft.engine.clientcore.Main'
    const args = buildLaunchArgs(command, root, 'bob', 's', 'Bob', 2048)
    expect(args[2]).toBe(path.join(root, 'bin_ru', 'classes.jar'))
    expect(args.some((arg) => arg.startsWith('-Dpatch_assets_dir='))).toBe(false)
  })

  it('does not duplicate patchassets when it is already on the classpath', () => {
    const root = makeFakeGame(tempDir())
    const base = path.join(root, 'bin_ru')
    const patch = path.join(base, 'patchassets')
    const command =
      `<java>/java/bin/stalzone.exe -cp "${patch};classes.jar" exbo.stalcraft.engine.clientcore.Main`
    const args = buildLaunchArgs(command, root, 'bob', 's', 'Bob', 2048)
    const cp = args[2].split(';')
    expect(cp.filter((entry) => entry.toLowerCase() === patch.toLowerCase())).toHaveLength(1)
    expect(cp).toHaveLength(2)
  })

  it('uses the login when display login is empty and supports bin_global', () => {
    const root = makeFakeGame(tempDir(), { layout: 'bin_global' })
    const command =
      '<java>/java/bin/stalzone.exe -cp "classes.jar" -Ddisplay=<dlogin> exbo.stalcraft.engine.clientcore.Main'
    const args = buildLaunchArgs(command, root, 'bob', 'sess', '', 2048)
    const expected = Buffer.from('bob', 'utf16le').toString('base64')
    expect(args).toContain(`-Ddisplay=${expected}`)
    expect(args[0]).toBe(path.join(root, 'bin_global', 'win64', 'java', 'bin', 'stalzonew.exe'))
    const cp = args[2].split(';')
    expect(cp[0]).toBe(path.join(root, 'bin_global', 'classes.jar'))
    expect(cp[1].toLowerCase()).toBe(path.join(root, 'bin_global', 'patchassets').toLowerCase())
  })

  it('truncates fractional memory values', () => {
    const root = makeFakeGame(tempDir())
    const command = '<java>/java/bin/stalzone.exe -Xmx<mem>m exbo.stalcraft.engine.clientcore.Main'
    const args = buildLaunchArgs(command, root, 'bob', 's', 'Bob', 3072.9)
    expect(args).toContain('-Xmx3072m')
  })
})

describe('displayCommand', () => {
  it('masks both --session forms and quotes arguments with spaces', () => {
    expect(
      displayCommand([
        'C:\\Program Files\\STALZONE\\stalzonew.exe',
        '--session',
        'SECRET',
        '--SESSION=OTHER',
        '--login=bob',
        '-Ddisplay=Qm9i'
      ])
    ).toBe(
      '"C:\\Program Files\\STALZONE\\stalzonew.exe" --session <session-hidden> --session=<session-hidden> --login=bob -Ddisplay=Qm9i'
    )
  })
})

describe('launchGame', () => {
  it('rejects empty commands and missing executables', () => {
    const root = makeFakeGame(tempDir())
    const install = new GameInstall(root)
    expect(() => launchGame(install, [])).toThrow(GameError)
    expect(() => launchGame(install, [])).toThrow('Пустая команда запуска')

    const missing = path.join(root, 'nope.exe')
    expect(() => launchGame(install, [missing])).toThrow(GameError)
    expect(() => launchGame(install, [missing])).toThrow(/файл не найден/)
  })

  it('starts a detached process and returns its pid', async () => {
    const root = makeFakeGame(tempDir())
    const install = new GameInstall(root)
    const launched = launchGame(install, [
      process.execPath,
      '-e',
      'setTimeout(() => {}, 20)'
    ])
    expect(launched.pid).toBeGreaterThan(0)
    expect(typeof launched.child.unref).toBe('function')
    await wait(80)
  })
})

describe('process discovery helpers', () => {
  it('recognises both EXBO and native Steam client executables', () => {
    expect([...GAME_EXE_NAMES]).toEqual(
      expect.arrayContaining([
        'stalzone.exe',
        'stalzonew.exe',
        'exenslauncher.exe',
        'stalzoner.exe',
        'start_protected_game.exe'
      ])
    )
  })

  it('returns nothing for an empty root', () => {
    expect(findGamePids('')).toEqual([])
  })

  it('finds no game processes under an unrelated temp root and kills none', async () => {
    const root = makeFakeGame(tempDir())
    expect(findGamePids(root)).toEqual([])
    await expect(killGameProcesses(root)).resolves.toEqual([])
  })
})

describe('client log monitoring', () => {
  it('recognises interesting log lines', () => {
    expect(INTERESTING_LOG.test('Configured user: testuser')).toBe(true)
    expect(INTERESTING_LOG.test('FATAL something broke')).toBe(true)
    expect(INTERESTING_LOG.test('ordinary heartbeat')).toBe(false)
  })

  it('tails lines appended after monitoring starts and strips CR/BOM', async () => {
    const root = tempDir()
    const logFile = path.join(root, 'logs', 'client.log')
    writeFile(logFile, 'old line\n')
    const lines: string[] = []
    const controller = new AbortController()
    const monitor = monitorClientLog(root, (line) => lines.push(line), controller.signal, 10)
    await wait(120)
    fs.appendFileSync(logFile, '\uFEFFfresh line\r\nexbo.stalcraft.engine.clientcore.Main startup\n')
    await wait(900)
    controller.abort()
    await monitor
    expect(lines).toContain('fresh line')
    expect(lines).toContain('exbo.stalcraft.engine.clientcore.Main startup')
    expect(lines).not.toContain('old line')
  })

  it('restarts from the beginning when the game rotates/truncates the log', async () => {
    const root = tempDir()
    const logFile = path.join(root, 'logs', 'client.log')
    writeFile(logFile, 'first generation of log lines\n')
    const lines: string[] = []
    const controller = new AbortController()
    const monitor = monitorClientLog(root, (line) => lines.push(line), controller.signal, 10)
    await wait(120)
    fs.writeFileSync(logFile, 'rotated\n')
    await wait(900)
    controller.abort()
    await monitor
    expect(lines).toContain('rotated')
  })

  it('returns promptly when the signal is already aborted', async () => {
    const root = tempDir()
    const logFile = path.join(root, 'logs', 'client.log')
    writeFile(logFile, 'line\n')
    const controller = new AbortController()
    controller.abort()
    const lines: string[] = []
    await monitorClientLog(root, (line) => lines.push(line), controller.signal, 5)
    expect(lines).toEqual([])
  })
})
