import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUTH_TYPE_MESSAGES,
  ApiError,
  AuthError,
  DpapiError,
  EmissionError,
  GameError,
  HwidError,
  NetworkError,
  SteamError,
  StoreError,
  StormError,
  formatRetryAfter,
  friendlyError
} from '../src/main/errors'
import { computeHwid, ensureHwid, isValidHwid } from '../src/main/hwid'
import { buildToastXml } from '../src/main/notify'
import { configureRuntimePaths, resetRuntimePaths } from '../src/main/paths'
import { makeTempDir, removeDir, writeFile } from './helpers'

const dirs: string[] = []
afterEach(() => {
  resetRuntimePaths()
  for (const dir of dirs.splice(0)) removeDir(dir)
})

describe('formatRetryAfter', () => {
  it('formats seconds, minutes and hours', () => {
    expect(formatRetryAfter(0)).toBe('0:00')
    expect(formatRetryAfter(-10)).toBe('0:00')
    expect(formatRetryAfter(9)).toBe('0:09')
    expect(formatRetryAfter(61)).toBe('1:01')
    expect(formatRetryAfter(3599)).toBe('59:59')
    expect(formatRetryAfter(3600)).toBe('1:00:00')
    expect(formatRetryAfter(3725.9)).toBe('1:02:05')
    expect(formatRetryAfter(Number.NaN)).toBe('0:00')
  })
})

describe('AuthError', () => {
  it('maps every known result type to a readable message', () => {
    for (const [type, text] of Object.entries(AUTH_TYPE_MESSAGES)) {
      if (type === 'BANNED') continue
      const error = new AuthError(type)
      expect(error.message).toBe(text)
      expect(error.resultType).toBe(type)
      expect(error.retryAfter).toBe(0)
      expect(error.payload).toEqual({})
    }
    expect(new AuthError('TOTALLY_UNKNOWN').message).toBe('Не удалось войти: TOTALLY_UNKNOWN')
  })

  it('explains the OK-without-token edge case', () => {
    expect(new AuthError('OK').message).toBe('Сервер подтвердил вход, но не вернул токен или сессию.')
  })

  it('shows a countdown for a temporary BANNED response', () => {
    const error = new AuthError('BANNED', { timeLeft: 125 })
    expect(error.retryAfter).toBe(125)
    expect(error.message).toBe(
      'Сервер EXBO временно ограничил вход (защита от частых попыток). Повторите попытку через 2:05.'
    )
  })

  it('falls back to the generic BANNED text when no time is left', () => {
    expect(new AuthError('BANNED').message).toBe('Аккаунт заблокирован.')
    expect(new AuthError('BANNED', { timeLeft: 0 }).message).toBe('Аккаунт заблокирован.')
    expect(new AuthError('BANNED', { timeLeft: -5 }).retryAfter).toBe(0)
    expect(new AuthError('BANNED', { timeLeft: 'oops' }).retryAfter).toBe(0)
    expect(new AuthError('BANNED', { timeLeft: 3661 }).message).toContain('через 1:01:01.')
  })

  it('appends genericError once', () => {
    expect(new AuthError('WRONG_CREDENTIALS', { genericError: 'bad pass' }).message).toBe(
      'Неверный логин или пароль. (bad pass)'
    )
    const deduped = new AuthError('WRONG_CREDENTIALS', {
      genericError: 'Неверный логин или пароль.'
    })
    expect(deduped.message).toBe('Неверный логин или пароль.')
    expect(new AuthError('BANNED', { timeLeft: 5, genericError: 'slow down' }).message).toContain(
      '(slow down)'
    )
  })
})

describe('friendlyError', () => {
  it('formats each launcher error family', () => {
    expect(friendlyError(new AuthError('WRONG_CREDENTIALS'))).toBe('Неверный логин или пароль.')
    expect(friendlyError(new NetworkError('timeout'))).toBe(
      'Не удалось связаться с серверами EXBO. Проверьте интернет-соединение. Подробности: timeout'
    )
    expect(friendlyError(new GameError('no exe'))).toBe('Ошибка запуска игры: no exe')
    expect(friendlyError(new HwidError('no helper'))).toBe('Ошибка HWID: no helper')
    expect(friendlyError(new StoreError('bad store'))).toBe('bad store')
    expect(friendlyError(new ApiError('api says no'))).toBe('api says no')
    expect(friendlyError(new EmissionError('em'))).toBe('em')
    expect(friendlyError(new StormError('st'))).toBe('st')
    expect(friendlyError(new SteamError('steam'))).toBe('steam')
    expect(friendlyError(new DpapiError('dp'))).toBe('dp')
    expect(friendlyError(new Error('plain'))).toBe('plain')
    expect(friendlyError('text failure')).toBe('text failure')
  })

  it('exposes stable error class names', () => {
    expect(new NetworkError('x').name).toBe('NetworkError')
    expect(new AuthError('X').name).toBe('AuthError')
    expect(new EmissionError('x').name).toBe('EmissionError')
    expect(new StormError('x').name).toBe('StormError')
    expect(new GameError('x').name).toBe('GameError')
    expect(new HwidError('x').name).toBe('HwidError')
    expect(new StoreError('x').name).toBe('StoreError')
    expect(new SteamError('x').name).toBe('SteamError')
    expect(new DpapiError('x').name).toBe('DpapiError')
    expect(new ApiError('x')).toBeInstanceOf(Error)
  })
})

describe('HWID helpers', () => {
  it('validates 80-character lowercase hex hardware IDs', () => {
    expect(isValidHwid('a'.repeat(80))).toBe(true)
    expect(isValidHwid(`  ${'0123456789abcdef'.repeat(5)}  `)).toBe(true)
    expect(isValidHwid('A'.repeat(80))).toBe(true)
    expect(isValidHwid('a'.repeat(79))).toBe(false)
    expect(isValidHwid('a'.repeat(81))).toBe(false)
    expect(isValidHwid('g'.repeat(80))).toBe(false)
    expect(isValidHwid('')).toBe(false)
    expect(isValidHwid(null)).toBe(false)
    expect(isValidHwid(undefined)).toBe(false)
  })

  it('returns a cached valid HWID without running the helper', () => {
    const config = { hwid: ` ${'B'.repeat(80)} ` }
    expect(ensureHwid(config)).toBe('b'.repeat(80))
    expect(config.hwid).toBe(` ${'B'.repeat(80)} `)
  })

  it('recomputes through bin/hwidhelper.exe + bin/jmt.dll', () => {
    const projectRoot = path.resolve(process.cwd())
    configureRuntimePaths({ resourceRoot: projectRoot, appDir: projectRoot })
    const config = { hwid: '' }
    const value = ensureHwid(config)
    expect(value).toMatch(/^[0-9a-f]{80}$/)
    expect(config.hwid).toBe(value)
    expect(computeHwid()).toBe(value)
  })

  it('throws a readable HwidError when the helper is missing', () => {
    const dir = makeTempDir('exboswitch-hwid-')
    dirs.push(dir)
    configureRuntimePaths({ resourceRoot: dir })
    expect(() => computeHwid()).toThrow(HwidError)
    expect(() => computeHwid()).toThrow(/Не найден помощник/)
  })

  it('throws when jmt.dll is missing or the helper fails', () => {
    const dir = makeTempDir('exboswitch-hwid-')
    dirs.push(dir)
    configureRuntimePaths({ resourceRoot: dir })
    writeFile(path.join(dir, 'bin', 'hwidhelper.exe'), 'not-a-real-exe')
    expect(() => computeHwid()).toThrow(/Не найдена библиотека/)
    writeFile(path.join(dir, 'bin', 'jmt.dll'), 'not-a-dll')
    expect(() => computeHwid()).toThrow(HwidError)
  })
})

describe('toast XML builder', () => {
  it('renders a long toast with sound by default', () => {
    const xml = buildToastXml('Выброс!', 'Начался выброс', true)
    expect(xml).toContain('<toast duration="long">')
    expect(xml).toContain('<binding template="ToastGeneric">')
    expect(xml).toContain('<text>Выброс!</text>')
    expect(xml).toContain('<text>Начался выброс</text>')
    expect(xml).toContain('<audio src="ms-winsoundevent:Notification.Default"/>')
  })

  it('supports silent toasts and escapes XML special characters', () => {
    const xml = buildToastXml('A & B <tag>', '"quoted" > end', false)
    expect(xml).toContain('<text>A &amp; B &lt;tag&gt;</text>')
    expect(xml).toContain('<text>"quoted" &gt; end</text>')
    expect(xml).toContain('<audio silent="true"/>')
  })

  it('keeps the XML well-formed for single quotes and cyrillic', () => {
    const xml = buildToastXml("Буря 'стихла'", 'Готово', true)
    expect(xml).toContain("<text>Буря 'стихла'</text>")
    expect(xml.startsWith('<toast')).toBe(true)
    expect(xml.endsWith('</toast>')).toBe(true)
    // No stray unescaped ampersands.
    expect(xml.replace(/&(amp|lt|gt);/g, '')).not.toMatch(/&/)
  })
})
