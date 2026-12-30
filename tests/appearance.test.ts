import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ALL_COSMETIC_IDS,
  BUILTIN_BACKGROUND_IDS,
  CLASSIC_BACKGROUND_ID,
  DAY_REWARDS,
  DEFAULT_THEME_ID,
  FRAME_REWARDS,
  MILESTONE_REWARDS,
  REWARD_CATALOG,
  SNOWFALL_REWARDS,
  STANDALONE_BACKGROUND_REWARDS,
  THEME_BACKGROUND_PREFIX,
  THEME_REWARDS,
  TITLE_REWARDS,
  customBackgroundValue,
  isBackgroundUnlocked,
  isCosmeticUnlocked,
  isKnownBackgroundId,
  isKnownFrameId,
  isKnownSnowfallId,
  isKnownThemeId,
  isKnownTitleId,
  parseCustomBackgroundValue,
  rewardById,
  rewardForDay,
  rewardSortKey,
  rewardUnlockLabel,
  rewardsByKind,
  themeBackgroundId
} from '../src/shared/cosmetics'
import {
  BackgroundStore,
  MAX_BACKGROUND_PIXELS,
  detectImageType,
  isAllowedSourceExtension,
  parseJpegDimensions,
  readBackgroundSource,
  sanitizeBackgroundName,
  toBytes,
  validateCompressedBackground
} from '../src/main/backgrounds'
import * as dpapi from '../src/main/dpapi'
import { RewardsStore, defaultRewardsData } from '../src/main/rewards-store'
import { MAX_BACKGROUND_BYTES, MAX_CUSTOM_BACKGROUNDS } from '../src/main/store'
import { defaultConfig, ConfigStore } from '../src/main/store'
import { makeTempDir, removeDir, writeFile } from './helpers'

const dirs: string[] = []

function tempDir(): string {
  const dir = makeTempDir('exboswitch-appearance-')
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) removeDir(dir)
})

/** Minimal JPEG: SOI + SOF0 (given dimensions) + EOI. */
function jpegFixture(width = 4, height = 3): Uint8Array {
  const sof = [
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x03,
    0x01,
    0x11,
    0x00,
    0x02,
    0x11,
    0x01,
    0x03,
    0x11,
    0x01,
    0xff,
    0xd9
  ]
  return Uint8Array.from(sof)
}

describe('cosmetics catalog', () => {
  it('matches the January watch plan', () => {
    expect(DAY_REWARDS).toHaveLength(31)
    expect(DAY_REWARDS.map((reward) => reward.day)).toEqual(
      Array.from({ length: 31 }, (_, index) => index + 1)
    )
    expect(MILESTONE_REWARDS.map((reward) => reward.milestone)).toEqual([7, 14, 21, 31])
    expect(THEME_REWARDS).toHaveLength(14)
    expect(FRAME_REWARDS).toHaveLength(8)
    expect(TITLE_REWARDS).toHaveLength(8)
    expect(SNOWFALL_REWARDS).toHaveLength(2)
    expect(STANDALONE_BACKGROUND_REWARDS.map((reward) => reward.id)).toEqual([
      'aurora',
      'blizzard',
      'ice-glass'
    ])
    expect(new Set(REWARD_CATALOG.map((reward) => reward.id)).size).toBe(REWARD_CATALOG.length)
    expect(ALL_COSMETIC_IDS).toHaveLength(35)
    expect(ALL_COSMETIC_IDS).not.toContain(DEFAULT_THEME_ID)
    expect(ALL_COSMETIC_IDS).not.toContain(CLASSIC_BACKGROUND_ID)
  })

  it('resolves rewards by id, day, kind and sort order', () => {
    expect(rewardById('new-year-night')).toMatchObject({ day: 1, kind: 'theme' })
    expect(rewardForDay(18)?.id).toBe('aurora')
    expect(rewardForDay(32)).toBeUndefined()
    expect(rewardsByKind('title').map((reward) => reward.id)).toEqual([
      'title-polar-explorer',
      'title-snow-tracker',
      'title-winter-ranger',
      'title-january-keeper',
      'title-researcher',
      'title-watch-veteran',
      'title-winter-conqueror',
      'title-january-legend'
    ])
    expect(rewardSortKey(rewardById('title-snow-tracker')!)).toBe(7.5)
    expect(rewardUnlockLabel(rewardById('new-year-night')!)).toBe('День 1')
    expect(rewardUnlockLabel(rewardById('title-snow-tracker')!)).toBe('Веха 7 дней')
  })

  it('validates identifiers and maps theme backgrounds', () => {
    expect(isKnownThemeId('dark')).toBe(true)
    expect(isKnownThemeId('new-year-night')).toBe(true)
    expect(isKnownThemeId('nope')).toBe(false)
    expect(BUILTIN_BACKGROUND_IDS).toEqual(expect.arrayContaining(['classic', 'aurora', 'blizzard', 'ice-glass']))
    expect(isKnownBackgroundId('northern-lights')).toBe(true)
    expect(isKnownBackgroundId('frame-snowflake')).toBe(false)
    expect(isKnownFrameId('frame-snowflake')).toBe(true)
    expect(isKnownTitleId('title-polar-explorer')).toBe(true)
    expect(isKnownSnowfallId('snow-first')).toBe(true)
    expect(isKnownSnowfallId('')).toBe(false)

    expect(themeBackgroundId('dark')).toBe('classic')
    expect(themeBackgroundId('northern-lights')).toBe('northern-lights')
    expect(themeBackgroundId('missing')).toBe('classic')
  })

  it('handles custom background values and unlock checks', () => {
    const value = customBackgroundValue('bg-abcdef')
    expect(value).toBe(`${THEME_BACKGROUND_PREFIX}bg-abcdef`)
    expect(parseCustomBackgroundValue(value)).toBe('bg-abcdef')
    expect(parseCustomBackgroundValue('custom:')).toBeNull()
    expect(parseCustomBackgroundValue('classic')).toBeNull()

    expect(isCosmeticUnlocked('', [])).toBe(true)
    expect(isCosmeticUnlocked(DEFAULT_THEME_ID, [])).toBe(true)
    expect(isCosmeticUnlocked(CLASSIC_BACKGROUND_ID, [])).toBe(true)
    expect(isCosmeticUnlocked('new-year-night', [])).toBe(false)
    expect(isCosmeticUnlocked('new-year-night', ['new-year-night'])).toBe(true)
    expect(isBackgroundUnlocked('northern-lights', ['northern-lights'])).toBe(true)
    expect(isBackgroundUnlocked('northern-lights', [])).toBe(false)
  })
})

describe('ConfigStore appearance fields', () => {
  it('includes appearance defaults', () => {
    const cfg = defaultConfig()
    expect(cfg).toMatchObject({
      theme: 'dark',
      background: 'theme',
      custom_backgrounds: [],
      bg_dim: 0,
      bg_blur: 0,
      bg_muted: false,
      glass_panels: false,
      snow_effect: ''
    })
  })

  it('coerces, clamps and validates appearance values on load', () => {
    const dir = tempDir()
    const file = path.join(dir, 'config.json')
    writeFile(
      file,
      JSON.stringify({
        install_id: 'id',
        theme: 'new-year-night',
        background: 'aurora',
        bg_dim: 999,
        bg_blur: -5,
        bg_muted: 1,
        glass_panels: 0,
        snow_effect: 'snow-first'
      })
    )
    const cfg = new ConfigStore(file).config
    expect(cfg).toMatchObject({
      theme: 'new-year-night',
      background: 'aurora',
      bg_dim: 80,
      bg_blur: 0,
      bg_muted: true,
      glass_panels: false,
      snow_effect: 'snow-first'
    })

    const weird = path.join(dir, 'weird.json')
    writeFile(
      weird,
      JSON.stringify({
        install_id: 'id',
        theme: 'unknown-theme',
        background: 'unknown-bg',
        bg_dim: 'abc',
        bg_blur: 999,
        snow_effect: 'unknown-snow'
      })
    )
    expect(new ConfigStore(weird).config).toMatchObject({
      theme: 'dark',
      background: 'theme',
      bg_dim: 0,
      bg_blur: 24,
      snow_effect: ''
    })
  })

  it('sanitizes custom backgrounds, dedupes and keeps at most five', () => {
    const dir = tempDir()
    const file = path.join(dir, 'config.json')
    const entries = Array.from({ length: 7 }, (_, index) => ({
      id: `bg-${String(index + 1).padStart(6, '0')}`,
      name: `  фон\u0000 ${index + 1}  `,
      added_at: '2026-12-30T00:00:00+00:00',
      width: 1920,
      height: 1080,
      bytes: 500000,
      suggested_dim: 150
    }))
    writeFile(
      file,
      JSON.stringify({
        install_id: 'id',
        background: 'custom:bg-000001',
        custom_backgrounds: [
          ...entries,
          { ...entries[0], name: 'дубликат' },
          { id: 'bad-id', width: 10, height: 10, bytes: 10 },
          { id: 'bg-ffffff', width: 0, height: 10, bytes: 10 },
          null,
          'text'
        ]
      })
    )
    const cfg = new ConfigStore(file).config
    expect(cfg.custom_backgrounds).toHaveLength(MAX_CUSTOM_BACKGROUNDS)
    expect(cfg.custom_backgrounds[0]).toMatchObject({
      id: 'bg-000001',
      name: 'фон 1',
      suggested_dim: 80
    })
    expect(cfg.background).toBe('custom:bg-000001')
  })

  it('resets missing custom background selections to the theme background', () => {
    const dir = tempDir()
    const file = path.join(dir, 'config.json')
    writeFile(
      file,
      JSON.stringify({ install_id: 'id', background: 'custom:bg-abcdef', custom_backgrounds: [] })
    )
    expect(new ConfigStore(file).config.background).toBe('theme')

    const store = new ConfigStore(file)
    const entry = {
      id: 'bg-abcdef',
      name: 'Свой фон',
      added_at: '2026-12-30T00:00:00+00:00',
      width: 640,
      height: 360,
      bytes: 1000,
      suggested_dim: 20
    }
    store.update({ custom_backgrounds: [entry], background: 'custom:bg-abcdef' })
    const reloaded = new ConfigStore(file).config
    expect(reloaded.custom_backgrounds).toEqual([entry])
    expect(reloaded.background).toBe('custom:bg-abcdef')
  })
})

describe('RewardsStore (DPAPI rewards.dat)', () => {
  let savedHome: string | undefined
  let savedToken: string | undefined

  beforeEach(() => {
    savedHome = process.env.EXBOSWITCH_HOME
    savedToken = process.env.STALZONE_TOKEN
    delete process.env.STALZONE_TOKEN
  })

  afterEach(() => {
    if (savedHome === undefined) delete process.env.EXBOSWITCH_HOME
    else process.env.EXBOSWITCH_HOME = savedHome
    if (savedToken === undefined) delete process.env.STALZONE_TOKEN
    else process.env.STALZONE_TOKEN = savedToken
  })

  it('uses defaults when missing or empty', () => {
    const file = path.join(tempDir(), 'rewards.dat')
    const missing = new RewardsStore(file)
    expect(missing.snapshot()).toEqual(defaultRewardsData())
    fs.writeFileSync(file, '')
    expect(new RewardsStore(file).snapshot()).toEqual(defaultRewardsData())
  })

  it('persists device secret, token, unlocks, selection and calendar encrypted', () => {
    const file = path.join(tempDir(), 'rewards.dat')
    const store = new RewardsStore(file)
    const hash = store.deviceHash()
    const secret = store.snapshot().device_secret
    expect(secret).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).toBe(crypto.createHash('sha256').update(secret, 'utf8').digest('hex'))
    expect(fs.existsSync(`${file}.tmp`)).toBe(false)

    store.setToken('secret-token-value')
    store.addUnlocked(['new-year-night', 'frame-snowflake', 'new-year-night', ''])
    store.setSelection({ frame: 'frame-snowflake', title: 'title-polar-explorer' })
    store.setCalendar({ days: [{ day: 1 }] }, 1700000000000)

    const raw = fs.readFileSync(file)
    for (const text of ['secret-token-value', 'new-year-night', secret]) {
      expect(raw.includes(Buffer.from(text))).toBe(false)
    }

    const loaded = new RewardsStore(file)
    expect(loaded.getToken()).toBe('secret-token-value')
    expect(loaded.deviceHash()).toBe(hash)
    expect(loaded.getUnlocked()).toEqual(['new-year-night', 'frame-snowflake'])
    expect(loaded.getSelection()).toEqual({
      frame: 'frame-snowflake',
      title: 'title-polar-explorer'
    })
    expect(loaded.getCalendar()).toEqual({ days: [{ day: 1 }] })
    expect(loaded.getCalendarSyncedAt()).toBe(1700000000000)
  })

  it('makes addUnlocked/setUnlocked idempotent and keeps timestamps', () => {
    const file = path.join(tempDir(), 'rewards.dat')
    const store = new RewardsStore(file)
    store.addUnlocked(['a', 'b'], '2026-12-30T00:00:00+00:00')
    store.setUnlocked(['b', 'c', 'b'], '2026-12-31T00:00:00+00:00')
    const loaded = new RewardsStore(file)
    expect(loaded.getUnlocked()).toEqual(['b', 'c'])
    expect(loaded.snapshot().unlocked_at).toEqual({
      b: '2026-12-30T00:00:00+00:00',
      c: '2026-12-31T00:00:00+00:00'
    })
    loaded.setSelection({ frame: '' })
    expect(new RewardsStore(file).getSelection()).toEqual({ frame: '', title: '' })
  })

  it('moves a corrupt file aside and reports a load error', () => {
    const file = path.join(tempDir(), 'rewards.dat')
    writeFile(file, 'corrupted-bytes')
    writeFile(`${file}.bad`, 'older')
    const store = new RewardsStore(file)
    expect(store.loadError).toContain('Не удалось прочитать')
    expect(store.snapshot()).toEqual(defaultRewardsData())
    expect(fs.existsSync(file)).toBe(false)
    expect(fs.readFileSync(`${file}.bad`, 'utf8')).toBe('corrupted-bytes')
  })

  it('coerces invalid payload fields after decryption', () => {
    const file = path.join(tempDir(), 'rewards.dat')
    fs.writeFileSync(
      file,
      dpapi.protect(
        Buffer.from(
          JSON.stringify({
            version: 2,
            device_secret: '  spaced-secret  ',
            token: 123,
            unlocked: ['ok', 'ok', 42, '', 'x'.repeat(81)],
            selected: { frame: 7, title: ' title ' },
            calendar_synced_at: 'bad'
          }),
          'utf8'
        )
      )
    )
    const loaded = new RewardsStore(file)
    expect(loaded.getToken()).toBe('')
    expect(loaded.snapshot()).toMatchObject({
      device_secret: 'spaced-secret',
      unlocked: ['ok'],
      selected: { frame: '', title: 'title' },
      calendar_synced_at: 0,
      calendar: null
    })
  })
})

describe('custom background validation and storage', () => {
  it('detects image formats and allowed extensions', () => {
    expect(detectImageType(jpegFixture())).toBe('jpeg')
    expect(detectImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png')
    expect(
      detectImageType(
        Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
      )
    ).toBe('webp')
    expect(detectImageType(Uint8Array.from([0x42, 0x4d, 0, 0]))).toBe('bmp')
    expect(detectImageType(Uint8Array.from([1, 2, 3, 4]))).toBeNull()
    expect(detectImageType(new Uint8Array())).toBeNull()

    expect(isAllowedSourceExtension('photo.JPG')).toBe(true)
    expect(isAllowedSourceExtension('photo.jpeg')).toBe(true)
    expect(isAllowedSourceExtension('photo.png')).toBe(true)
    expect(isAllowedSourceExtension('photo.webp')).toBe(true)
    expect(isAllowedSourceExtension('photo.bmp')).toBe(true)
    expect(isAllowedSourceExtension('photo.gif')).toBe(false)
    expect(isAllowedSourceExtension('photo.jpg.exe')).toBe(false)
  })

  it('parses JPEG dimensions and validates compressed backgrounds', () => {
    expect(parseJpegDimensions(jpegFixture(640, 360))).toEqual({ width: 640, height: 360 })
    expect(parseJpegDimensions(Uint8Array.from([1, 2, 3]))).toBeNull()
    expect(parseJpegDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBeNull()

    expect(validateCompressedBackground(jpegFixture(1280, 720))).toEqual({ width: 1280, height: 720 })
    expect(() => validateCompressedBackground(new Uint8Array())).toThrow('Пустой файл')
    expect(() => validateCompressedBackground(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))).toThrow(
      'JPEG'
    )
    const noEoi = jpegFixture().slice(0, -2)
    expect(() => validateCompressedBackground(noEoi)).toThrow('повреждён')
    const oversized = jpegFixture(9000, 9000)
    expect(oversized.length).toBeLessThan(100)
    expect(() => validateCompressedBackground(oversized)).toThrow('60 мегапикселей')
    expect(MAX_BACKGROUND_PIXELS).toBe(60_000_000)

    const huge = new Uint8Array(MAX_BACKGROUND_BYTES + 1)
    huge.set([0xff, 0xd8, 0xff, 0xd9], 0)
    expect(() => validateCompressedBackground(huge)).toThrow('25 МБ')
  })

  it('sanitizes names and converts inputs to bytes', () => {
    expect(sanitizeBackgroundName('  Ночной   город\u0000  ')).toBe('Ночной город')
    expect(sanitizeBackgroundName('')).toBe('Мой фон')
    expect(sanitizeBackgroundName('x'.repeat(200))).toHaveLength(80)

    const source = Uint8Array.from([1, 2, 3, 4])
    expect(Array.from(toBytes(source))).toEqual([1, 2, 3, 4])
    expect(Array.from(toBytes(source.buffer))).toEqual([1, 2, 3, 4])
    expect(Array.from(toBytes(new DataView(source.buffer, 1, 2)))).toEqual([2, 3])
    expect(() => toBytes('nope')).toThrow('Некорректные данные')
  })

  it('reads picked sources with extension, size and magic checks', () => {
    const dir = tempDir()
    const jpeg = path.join(dir, 'Мой фон.jpg')
    fs.writeFileSync(jpeg, jpegFixture(300, 200))
    const source = readBackgroundSource(jpeg)
    expect(source.name).toBe('Мой фон')
    expect(Array.from(source.bytes)).toEqual(Array.from(jpegFixture(300, 200)))

    const gif = path.join(dir, 'image.gif')
    fs.writeFileSync(gif, 'GIF89a')
    expect(() => readBackgroundSource(gif)).toThrow('JPG, PNG, WebP и BMP')

    const fake = path.join(dir, 'fake.png')
    fs.writeFileSync(fake, 'not-an-image')
    expect(() => readBackgroundSource(fake)).toThrow('не похож на изображение')

    expect(() => readBackgroundSource(path.join(dir, 'missing.jpg'))).toThrow('Не удалось открыть')

    const empty = path.join(dir, 'empty.jpg')
    fs.writeFileSync(empty, '')
    expect(() => readBackgroundSource(empty)).toThrow('пуст')

    const big = path.join(dir, 'big.jpg')
    const handle = fs.openSync(big, 'w')
    fs.ftruncateSync(handle, MAX_BACKGROUND_BYTES + 1)
    fs.closeSync(handle)
    expect(fs.statSync(big).size).toBe(MAX_BACKGROUND_BYTES + 1)
    expect(() => readBackgroundSource(big)).toThrow('25 МБ')
  })

  it('writes, reads, removes and reconciles background files', () => {
    const dir = path.join(tempDir(), 'backgrounds')
    const store = new BackgroundStore(dir)
    const id = 'bg-abcdef'
    const bytes = jpegFixture(320, 180)
    store.write(id, bytes)
    expect(store.has(id)).toBe(true)
    expect(fs.existsSync(`${store.filePath(id)}.tmp`)).toBe(false)
    expect(Array.from(store.read(id))).toEqual(Array.from(bytes))

    const entries = [
      {
        id,
        name: 'Первый',
        added_at: '2026-12-30T00:00:00+00:00',
        width: 320,
        height: 180,
        bytes: bytes.length,
        suggested_dim: 12
      },
      {
        id: 'bg-123456',
        name: 'Пропавший',
        added_at: '2026-12-30T00:00:00+00:00',
        width: 320,
        height: 180,
        bytes: bytes.length,
        suggested_dim: 12
      }
    ]
    fs.writeFileSync(path.join(dir, 'bg-999999.jpg'), 'orphan')
    fs.writeFileSync(path.join(dir, 'bg-888888.jpg.tmp'), 'temp')
    fs.writeFileSync(path.join(dir, 'readme.txt'), 'keep')
    const result = store.reconcile(entries)
    expect(result.changed).toBe(true)
    expect(result.entries.map((entry) => entry.id)).toEqual([id])
    expect(result.removedFiles).toEqual(['bg-999999.jpg'])
    expect(fs.existsSync(path.join(dir, 'bg-999999.jpg'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'bg-888888.jpg.tmp'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'readme.txt'))).toBe(true)

    const second = store.reconcile(result.entries)
    expect(second.changed).toBe(false)
    expect(second.removedFiles).toEqual([])

    expect(store.remove(id)).toBe(true)
    expect(store.remove(id)).toBe(false)
    expect(() => store.read(id)).toThrow('не найден')
    expect(() => store.filePath('../escape')).toThrow('Некорректный идентификатор')
    expect(() => store.read('../escape')).toThrow('Некорректный идентификатор')
  })
})
