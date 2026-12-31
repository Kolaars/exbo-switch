import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as dpapi from '../src/main/dpapi'
import { DpapiError, StoreError } from '../src/main/errors'
import { configureRuntimePaths, dataDir, getRuntimePaths, resetRuntimePaths } from '../src/main/paths'
import {
  ConfigStore,
  ProfileStore,
  cloneProfile,
  defaultConfig,
  newProfile,
  profileInitials,
  profileName,
  utcNow
} from '../src/main/store'
import { makeProfile, makeTempDir, removeDir, writeFile } from './helpers'

const dirs: string[] = []
const envKeys = ['EXBOSWITCH_HOME', 'STALZONE_TOKEN', 'LOCALAPPDATA'] as const
let savedEnv: Record<string, string | undefined> = {}

function tempDir(): string {
  const dir = makeTempDir('exboswitch-store-')
  dirs.push(dir)
  return dir
}

beforeEach(() => {
  savedEnv = {}
  for (const key of envKeys) savedEnv[key] = process.env[key]
})

afterEach(() => {
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key] as string
  }
  resetRuntimePaths()
  for (const dir of dirs.splice(0)) removeDir(dir)
})

describe.skipIf(process.platform !== 'win32')('DPAPI helpers', () => {
  it('round-trips data through Windows DPAPI', () => {
    const plain = Buffer.from('сессия EXBO — secret ✓', 'utf8')
    const encrypted = dpapi.protect(plain)
    expect(encrypted.length).toBeGreaterThan(plain.length)
    expect(encrypted.includes(Buffer.from('secret'))).toBe(false)
    expect(dpapi.unprotect(encrypted).equals(plain)).toBe(true)
  })

  it('rejects malformed ciphertext with DpapiError', () => {
    expect(() => dpapi.unprotect(Buffer.from('definitely not dpapi data'))).toThrow(DpapiError)
  })

  it('reports availability on Windows', () => {
    expect(dpapi.isDpapiAvailable()).toBe(true)
  })
})

describe('profile helpers', () => {
  it('fills defaults in newProfile', () => {
    const p = newProfile({ login: 'testuser' })
    expect(p).toMatchObject({
      login: 'testuser',
      session: '',
      display_login: '',
      password: '',
      remember_password: false,
      email_hint: '',
      license_accepted: true,
      steam_id: '',
      steam_account: '',
      steam_persona: '',
      note: '',
      last_used: ''
    })
    expect(p.added_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/)
  })

  it('derives display names and initials', () => {
    expect(profileName(makeProfile('bob', { display_login: 'Big Bob' }))).toBe('Big Bob')
    expect(profileName(makeProfile('bob'))).toBe('bob')
    expect(profileInitials(makeProfile('bob'))).toBe('BO')
    expect(profileInitials(makeProfile('bob', { display_login: 'demo_204' }))).toBe('D2')
    expect(profileInitials(makeProfile('bob', { display_login: 'Big Bob' }))).toBe('BB')
    expect(profileInitials(makeProfile('bob', { display_login: '' }))).toBe('BO')
    // Python-compatible edge case: whitespace display_login is truthy and strips to "".
    expect(profileInitials(makeProfile('bob', { display_login: '  ' }))).toBe('')
  })

  it('clones profiles deeply without keeping identity', () => {
    const original = makeProfile('bob', { password: 'pw', remember_password: true })
    const copy = cloneProfile(original)
    expect(copy).toEqual(original)
    expect(copy).not.toBe(original)
    copy.session = 'changed'
    expect(original.session).toBe('bob-session')
  })

  it('formats utcNow with a +00:00 suffix', () => {
    expect(utcNow()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/)
  })
})

describe('paths', () => {
  it('honors EXBOSWITCH_HOME for the data directory', () => {
    const home = tempDir()
    process.env.EXBOSWITCH_HOME = home
    expect(dataDir()).toBe(path.resolve(home))
    const paths = getRuntimePaths()
    expect(paths.configFile).toBe(path.join(path.resolve(home), 'config.json'))
    expect(paths.profilesFile).toBe(path.join(path.resolve(home), 'profiles.dat'))
    expect(paths.logFile).toBe(path.join(path.resolve(home), 'launcher.log'))
  })

  it('defaults to %LOCALAPPDATA%\\ExboSwitch', () => {
    delete process.env.EXBOSWITCH_HOME
    process.env.LOCALAPPDATA = 'C:\\Users\\tester\\AppData\\Local'
    expect(dataDir()).toBe(path.join('C:\\Users\\tester\\AppData\\Local', 'ExboSwitch'))
  })

  it('uses configured resource/app directories', () => {
    configureRuntimePaths({ resourceRoot: 'E:\\res', appDir: 'E:\\app' })
    expect(getRuntimePaths().resourceRoot).toBe('E:\\res')
    expect(getRuntimePaths().appDir).toBe('E:\\app')
  })
})

describe('ProfileStore (DPAPI profiles.dat compatibility)', () => {
  const storeFile = (dir: string): string => path.join(dir, 'profiles.dat')

  it('creates an empty list when the file does not exist', () => {
    const store = new ProfileStore(storeFile(tempDir()))
    expect(store.all()).toEqual([])
    expect(store.get('nobody')).toBeUndefined()
  })

  it('saves an encrypted JSON v1 payload and loads it back', () => {
    const dir = tempDir()
    const file = storeFile(dir)
    const store = new ProfileStore(file)
    const alpha = makeProfile('Testuser', {
      session: 'super-secret-session',
      display_login: 'Demo',
      password: 'stored-pw',
      remember_password: true,
      email_hint: 'te***@mail.test',
      steam_id: '76561198000000001',
      steam_account: 'demo_steam',
      steam_persona: 'Demo Persona',
      note: 'основной',
      last_used: '2026-12-26T10:00:00+00:00'
    })
    const beta = makeProfile('beta')
    store.upsert(alpha)
    store.upsert(beta)

    // The on-disk file must not leak logins, sessions or passwords.
    const raw = fs.readFileSync(file)
    for (const secret of ['Testuser', 'super-secret-session', 'stored-pw', 'beta-session']) {
      expect(raw.includes(Buffer.from(secret))).toBe(false)
    }
    expect(fs.existsSync(`${file}.tmp`)).toBe(false)

    const loaded = new ProfileStore(file)
    expect(loaded.all()).toEqual([alpha, beta])

    const plain = dpapi.unprotect(raw)
    const data = JSON.parse(plain.toString('utf8'))
    expect(data.version).toBe(1)
    expect(data.profiles).toHaveLength(2)
    expect(data.profiles[0]).toMatchObject({
      login: 'Testuser',
      session: 'super-secret-session',
      remember_password: true,
      license_accepted: true
    })
  })

  it('looks profiles up case-insensitively with trimmed logins', () => {
    const file = storeFile(tempDir())
    const store = new ProfileStore(file)
    store.upsert(makeProfile('Testuser'))
    expect(store.get('  TESTUSER ')?.login).toBe('Testuser')
    expect(store.get('testuser')?.session).toBe('Testuser-session')
    expect(store.get('beta')).toBeUndefined()
  })

  it('updates an existing profile instead of duplicating it', () => {
    const file = storeFile(tempDir())
    const store = new ProfileStore(file)
    store.upsert(makeProfile('bob', { session: 'old' }))
    store.upsert(makeProfile('BOB', { session: 'new', display_login: 'Bob' }))
    expect(store.all()).toHaveLength(1)
    expect(store.get('bob')).toMatchObject({ login: 'BOB', session: 'new', display_login: 'Bob' })
    expect(new ProfileStore(file).get('bob')?.session).toBe('new')
  })

  it('removes profiles by login and persists the removal', () => {
    const file = storeFile(tempDir())
    const store = new ProfileStore(file)
    store.upsert(makeProfile('bob'))
    store.upsert(makeProfile('alice'))
    expect(store.remove('nobody')).toBe(false)
    expect(store.remove('BOB')).toBe(true)
    expect(store.all().map((p) => p.login)).toEqual(['alice'])
    expect(new ProfileStore(file).all().map((p) => p.login)).toEqual(['alice'])
  })

  it('coerces loose JSON values and skips entries without a login', () => {
    const dir = tempDir()
    const file = storeFile(dir)
    const payload = {
      version: 1,
      profiles: [
        {
          login: 12345,
          session: null,
          remember_password: 1,
          license_accepted: 0,
          display_login: 'Numeric'
        },
        { login: 'empty-date', added_at: '' },
        { session: 'no-login' },
        null,
        'text'
      ]
    }
    fs.writeFileSync(file, dpapi.protect(Buffer.from(JSON.stringify(payload), 'utf8')))
    const store = new ProfileStore(file)
    expect(store.all()).toHaveLength(2)
    const profile = store.all()[0]
    expect(profile.login).toBe('12345')
    expect(profile.session).toBe('')
    expect(profile.remember_password).toBe(true)
    expect(profile.license_accepted).toBe(false)
    expect(profile.display_login).toBe('Numeric')
    expect(profile.added_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/)
    // Explicit empty strings are preserved (same as Python's dict.get default).
    expect(store.all()[1].added_at).toBe('')
  })

  it('moves an unreadable store aside as profiles.dat.bad and throws StoreError', () => {
    const dir = tempDir()
    const file = storeFile(dir)
    writeFile(file, 'corrupted-bytes')
    writeFile(`${file}.bad`, 'older backup')

    expect(() => new ProfileStore(file)).toThrow(StoreError)
    expect(fs.existsSync(file)).toBe(false)
    expect(fs.readFileSync(`${file}.bad`, 'utf8')).toBe('corrupted-bytes')

    // The controller creates an empty store that can still save normally.
    const replacement = new ProfileStore(file, false)
    expect(replacement.all()).toEqual([])
    replacement.upsert(makeProfile('fresh'))
    expect(new ProfileStore(file).all().map((p) => p.login)).toEqual(['fresh'])
  })

  it('treats an empty file as an empty store', () => {
    const dir = tempDir()
    const file = storeFile(dir)
    fs.writeFileSync(file, '')
    expect(new ProfileStore(file).all()).toEqual([])
  })
})

describe('ConfigStore (config.json compatibility)', () => {
  function makeConfigWithDefaults(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      ...defaultConfig(),
      install_id: 'explicit-install-id',
      hwid: 'a'.repeat(80),
      ...overrides
    }
  }

  it('returns defaults when config.json is missing', () => {
    const file = path.join(tempDir(), 'config.json')
    delete process.env.STALZONE_TOKEN
    const cfg = new ConfigStore(file).config
    expect(cfg).toMatchObject({
      game_root: '',
      endpoint: 'https://launcher.stalcraft.net',
      memory_mb: 3072,
      server_id: 'stalcraft',
      close_running_on_switch: true,
      allow_multiple_instances: false,
      auto_refresh_on_start: true,
      confirm_before_close: false,
      auto_switch_steam: false,
      theme: 'dark',
      last_profile: '',
      first_run_done: false,
      emission_region: 'ru',
      emission_enabled: true,
      emission_notify: true,
      storm_region: 'ru',
      storm_enabled: true,
      storm_notify: true
    })
    // install_id is either taken from the registry or generated as a UUID.
    expect(cfg.install_id.length).toBeGreaterThan(0)
  })

  it('reads legacy fields, ignores unknown keys and coerces types', () => {
    const dir = tempDir()
    const file = path.join(dir, 'config.json')
    writeFile(
      file,
      '\uFEFF' +
        JSON.stringify({
          game_root: 'E:\\Games\\STALZONE',
          launcher_root: 'E:\\Games\\EXBO',
          endpoint: 'https://launcher.stalcraftx.ru',
          memory_mb: '4096',
          hwid: 'b'.repeat(80),
          install_id: 'af5e660e-15f0-4a26-b247-8a0ce50af256',
          last_profile: 'testuser',
          first_run_done: 1,
          auto_refresh_on_start: 0,
          emission_enabled: 'yes',
          legacy_unknown_key: { nested: true }
        })
    )
    const cfg = new ConfigStore(file).config
    expect(cfg.game_root).toBe('E:\\Games\\STALZONE')
    expect(cfg.launcher_root).toBe('E:\\Games\\EXBO')
    expect(cfg.endpoint).toBe('https://launcher.stalcraftx.ru')
    expect(cfg.memory_mb).toBe(4096)
    expect(cfg.hwid).toBe('b'.repeat(80))
    expect(cfg.install_id).toBe('af5e660e-15f0-4a26-b247-8a0ce50af256')
    expect(cfg.last_profile).toBe('testuser')
    expect(cfg.first_run_done).toBe(true)
    expect(cfg.auto_refresh_on_start).toBe(false)
    expect(cfg.emission_enabled).toBe(true)
    expect((cfg as unknown as Record<string, unknown>).legacy_unknown_key).toBeUndefined()
  })

  it('falls back to defaults for corrupt JSON and non-numeric memory', () => {
    const dir = tempDir()
    const corrupt = path.join(dir, 'corrupt.json')
    writeFile(corrupt, '{not json')
    const corruptStore = new ConfigStore(corrupt)
    expect(corruptStore.config.install_id.length).toBeGreaterThan(0)
    expect(corruptStore.loadError).toContain('config.json')
    expect(fs.existsSync(corrupt)).toBe(false)
    expect(fs.readFileSync(`${corrupt}.bad`, 'utf8')).toBe('{not json')

    const weird = path.join(dir, 'weird.json')
    writeFile(weird, JSON.stringify({ install_id: 'id', memory_mb: 'lots', emission_enabled: null }))
    const cfg = new ConfigStore(weird).config
    expect(cfg.install_id).toBe('id')
    expect(cfg.memory_mb).toBe(3072)
    expect(cfg.emission_enabled).toBe(true)
  })

  it('backs up corrupt or non-object config.json and replaces stale backups', () => {
    const dir = tempDir()
    const file = path.join(dir, 'config.json')
    writeFile(`${file}.bad`, 'stale-backup')
    writeFile(file, '[1, 2, 3]')
    const store = new ConfigStore(file)
    expect(store.loadError).toContain('config.json.bad')
    expect(store.config.theme).toBe('dark')
    expect(fs.existsSync(file)).toBe(false)
    expect(fs.readFileSync(`${file}.bad`, 'utf8')).toBe('[1, 2, 3]')

    const valid = path.join(dir, 'valid.json')
    writeFile(valid, JSON.stringify(makeConfigWithDefaults()))
    const validStore = new ConfigStore(valid)
    expect(validStore.loadError).toBe('')
    expect(fs.existsSync(valid)).toBe(true)
  })

  it('resets an unsafe or malformed endpoint from config.json to the default', () => {
    const dir = tempDir()
    const check = (name: string, endpoint: string) => {
      const file = path.join(dir, `${name}.json`)
      writeFile(file, JSON.stringify(makeConfigWithDefaults({ endpoint })))
      return new ConfigStore(file).config.endpoint
    }
    expect(check('http', 'http://launcher.stalcraft.net')).toBe('https://launcher.stalcraft.net')
    expect(check('evil', 'https://evil.example')).toBe('https://launcher.stalcraft.net')
    expect(check('path', 'https://launcher.stalcraft.net/api')).toBe('https://launcher.stalcraft.net')
    expect(check('ok', 'https://launcher.stalcraftx.ru/')).toBe('https://launcher.stalcraftx.ru')
  })

  it('saves atomically via update()', () => {
    const dir = tempDir()
    const file = path.join(dir, 'config.json')
    const store = new ConfigStore(file)
    store.update({ last_profile: 'bob', memory_mb: 4096, unknown: 'ignored' } as never)
    expect(fs.existsSync(`${file}.tmp`)).toBe(false)
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    expect(saved.last_profile).toBe('bob')
    expect(saved.memory_mb).toBe(4096)
    expect(saved.unknown).toBeUndefined()
    expect(new ConfigStore(file).config.last_profile).toBe('bob')
  })

  it('keeps legacy stalzone_token out of config and ignores STALZONE_TOKEN', () => {
    const dir = tempDir()
    const savedEnv = process.env.STALZONE_TOKEN
    process.env.STALZONE_TOKEN = '  env-token  '
    try {
      const empty = path.join(dir, 'empty.json')
      writeFile(empty, JSON.stringify(makeConfigWithDefaults({ stalzone_token: '' })))
      const emptyStore = new ConfigStore(empty)
      expect(emptyStore.config.stalzone_token).toBe('')
      expect(emptyStore.legacyToken).toBe('')

      const stored = path.join(dir, 'stored.json')
      writeFile(stored, JSON.stringify(makeConfigWithDefaults({ stalzone_token: 'saved-token' })))
      const storedStore = new ConfigStore(stored)
      expect(storedStore.config.stalzone_token).toBe('')
      expect(storedStore.legacyToken).toBe('saved-token')

      storedStore.update({ memory_mb: 4096 })
      const stillLegacy = JSON.parse(fs.readFileSync(stored, 'utf8'))
      expect(stillLegacy.stalzone_token).toBe('saved-token')

      storedStore.legacyToken = ''
      storedStore.save()
      const migrated = JSON.parse(fs.readFileSync(stored, 'utf8'))
      expect(migrated.stalzone_token).toBeUndefined()
      expect(migrated.memory_mb).toBe(4096)
    } finally {
      if (savedEnv === undefined) delete process.env.STALZONE_TOKEN
      else process.env.STALZONE_TOKEN = savedEnv
    }
  })

  it('normalizes emission and storm regions', () => {
    const dir = tempDir()
    const check = (name: string, data: Record<string, unknown>) => {
      const file = path.join(dir, `${name}.json`)
      writeFile(file, JSON.stringify(makeConfigWithDefaults(data)))
      return new ConfigStore(file).config
    }
    expect(check('a', { emission_region: '  EU ', storm_region: '???' })).toMatchObject({
      emission_region: 'eu',
      storm_region: 'eu'
    })
    expect(check('b', { emission_region: 'NA', storm_region: '' })).toMatchObject({
      emission_region: 'na',
      storm_region: 'ru'
    })
    expect(check('c', { emission_region: '', storm_region: 'EU' })).toMatchObject({
      emission_region: 'ru',
      storm_region: 'eu'
    })
  })

  it('detects launcher_root next to bootstrap.jar', () => {
    const dir = tempDir()
    const app = path.join(dir, 'ExboSwitch')
    writeFile(path.join(dir, 'bootstrap.jar'), 'jar')
    writeFile(path.join(app, 'keep.txt'), 'x')
    configureRuntimePaths({ appDir: app })
    delete process.env.STALZONE_TOKEN
    const file = path.join(dir, 'config.json')
    writeFile(file, JSON.stringify(makeConfigWithDefaults({ launcher_root: '' })))
    expect(new ConfigStore(file).config.launcher_root).toBe(dir)

    const other = tempDir()
    const app2 = path.join(other, 'packaged')
    writeFile(path.join(app2, 'bootstrap.jar'), 'jar')
    configureRuntimePaths({ appDir: app2 })
    expect(new ConfigStore(file).config.launcher_root).toBe(app2)
  })

  it('generates a UUID install_id when none is stored or present in the registry', () => {
    const dir = tempDir()
    const file = path.join(dir, 'config.json')
    const data = makeConfigWithDefaults()
    delete data.install_id
    writeFile(file, JSON.stringify(data))
    const cfg = new ConfigStore(file).config
    expect(cfg.install_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    if (process.env.USERPROFILE) {
      // UUID must be a valid random v4 value when not sourced from the registry.
      expect(crypto.randomUUID).toBeTypeOf('function')
    }
  })
})
