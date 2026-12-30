/** Built-in wallpaper backgrounds, classic hero art and custom background pipeline. */
import {
  CLASSIC_BACKGROUND_ID,
  STANDALONE_BACKGROUND_REWARDS,
  THEME_REWARDS
} from '../../shared/cosmetics'
import heroArt from './assets/hero_art.jpg'
import bgAshSnow from './assets/backgrounds/ash-snow.webp'
import bgAmber from './assets/backgrounds/amber.webp'
import bgAurora from './assets/backgrounds/aurora.webp'
import bgBlizzard from './assets/backgrounds/blizzard.webp'
import bgCrimsonSunset from './assets/backgrounds/crimson-sunset.webp'
import bgEmeraldIce from './assets/backgrounds/emerald-ice.webp'
import bgEpiphanyIce from './assets/backgrounds/epiphany-ice.webp'
import bgFrostSteel from './assets/backgrounds/frost-steel.webp'
import bgIceGlass from './assets/backgrounds/ice-glass.webp'
import bgMandarin from './assets/backgrounds/mandarin.webp'
import bgNeon from './assets/backgrounds/neon.webp'
import bgNewYearNight from './assets/backgrounds/new-year-night.webp'
import bgNorthWind from './assets/backgrounds/north-wind.webp'
import bgNorthernLights from './assets/backgrounds/northern-lights.webp'
import bgPolarNight from './assets/backgrounds/polar-night.webp'
import bgTerminal from './assets/backgrounds/terminal.webp'
import bgWinterKeeper from './assets/backgrounds/winter-keeper.webp'

export interface BackgroundDef {
  id: string
  name: string
  description: string
  kind: 'classic' | 'wallpaper'
  image: string
  color: string
  preview: string
}

export const MAX_CUSTOM_BACKGROUND_COUNT = 5
export const MAX_BACKGROUND_SOURCE_BYTES = 25 * 1024 * 1024
export const MAX_BACKGROUND_SOURCE_PIXELS = 60_000_000
export const MAX_BACKGROUND_WIDTH = 2560
export const MAX_BACKGROUND_HEIGHT = 1440
export const BACKGROUND_JPEG_QUALITY = 0.86

interface WallpaperSeed {
  id: string
  color: string
  image: string
}

const WALLPAPER_SEEDS: WallpaperSeed[] = [
  { id: 'new-year-night', color: '#080d1a', image: bgNewYearNight },
  { id: 'polar-night', color: '#070b14', image: bgPolarNight },
  { id: 'frost-steel', color: '#0d1115', image: bgFrostSteel },
  { id: 'northern-lights', color: '#07110f', image: bgNorthernLights },
  { id: 'emerald-ice', color: '#07120e', image: bgEmeraldIce },
  { id: 'mandarin', color: '#170f0a', image: bgMandarin },
  { id: 'amber', color: '#151005', image: bgAmber },
  { id: 'crimson-sunset', color: '#14090d', image: bgCrimsonSunset },
  { id: 'epiphany-ice', color: '#061019', image: bgEpiphanyIce },
  { id: 'ash-snow', color: '#111214', image: bgAshSnow },
  { id: 'neon', color: '#0b0716', image: bgNeon },
  { id: 'north-wind', color: '#0a0f18', image: bgNorthWind },
  { id: 'terminal', color: '#050a07', image: bgTerminal },
  { id: 'winter-keeper', color: '#090b1a', image: bgWinterKeeper },
  { id: 'aurora', color: '#040d16', image: bgAurora },
  { id: 'blizzard', color: '#0a1118', image: bgBlizzard },
  { id: 'ice-glass', color: '#0a1620', image: bgIceGlass }
]

const DESCRIPTION_BY_ID = new Map<string, string>([
  ...THEME_REWARDS.map((reward) => [reward.id, reward.description] as const),
  ...STANDALONE_BACKGROUND_REWARDS.map((reward) => [reward.id, reward.description] as const)
])
const NAME_BY_ID = new Map<string, string>([
  ...THEME_REWARDS.map((reward) => [reward.id, reward.name] as const),
  ...STANDALONE_BACKGROUND_REWARDS.map((reward) => [reward.id, reward.name] as const)
])

function buildBuiltins(): BackgroundDef[] {
  const list: BackgroundDef[] = [
    {
      id: CLASSIC_BACKGROUND_ID,
      name: 'Классический',
      description: 'Классический фон EXBO Switch с героем STALZONE.',
      kind: 'classic',
      image: `url("${heroArt}")`,
      color: '#0e0f12',
      preview: `url("${heroArt}")`
    }
  ]
  for (const seed of WALLPAPER_SEEDS) {
    const image = `url("${seed.image}")`
    list.push({
      id: seed.id,
      name: NAME_BY_ID.get(seed.id) || seed.id,
      description: DESCRIPTION_BY_ID.get(seed.id) || '',
      kind: 'wallpaper',
      image,
      color: seed.color,
      preview: image
    })
  }
  return list
}

export const BACKGROUNDS: readonly BackgroundDef[] = buildBuiltins()

const BACKGROUND_BY_ID = new Map<string, BackgroundDef>(
  BACKGROUNDS.map((background) => [background.id, background])
)

export function backgroundById(id: string | undefined | null): BackgroundDef | null {
  const key = String(id || '')
  return BACKGROUND_BY_ID.get(key) || null
}

export function backgroundStyle(def: BackgroundDef): { backgroundImage: string; backgroundColor: string } {
  return { backgroundImage: def.image, backgroundColor: def.color }
}

// ---------------------------------------------------------------------------
// Custom background object-URL cache + renderer-side JPEG preparation
// ---------------------------------------------------------------------------
const customUrls = new Map<string, string>()
const customPending = new Map<string, Promise<string>>()

export function peekCustomBackgroundUrl(id: string): string {
  return customUrls.get(id) || ''
}

export async function loadCustomBackgroundUrl(id: string, force = false): Promise<string> {
  const key = String(id || '').trim()
  if (!key) throw new Error('Некорректный идентификатор фона.')
  if (!force) {
    const cached = customUrls.get(key)
    if (cached) return cached
    const pending = customPending.get(key)
    if (pending) return pending
  }
  const task = (async (): Promise<string> => {
    const bytes = await window.exboswitch.getBackgroundImage(key)
    const blob = new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })
    const url = URL.createObjectURL(blob)
    const previous = customUrls.get(key)
    customUrls.set(key, url)
    if (previous) URL.revokeObjectURL(previous)
    return url
  })().finally(() => {
    customPending.delete(key)
  })
  customPending.set(key, task)
  return task
}

export function invalidateCustomBackgroundUrl(id?: string): void {
  if (id) {
    const url = customUrls.get(id)
    if (url) URL.revokeObjectURL(url)
    customUrls.delete(id)
    return
  }
  for (const url of customUrls.values()) URL.revokeObjectURL(url)
  customUrls.clear()
}

export interface PreparedBackground {
  bytes: Uint8Array
  width: number
  height: number
  suggested_dim: number
}

function blobToJpegBytes(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Не удалось обработать изображение.'))
          return
        }
        blob
          .arrayBuffer()
          .then((buffer) => resolve(new Uint8Array(buffer)))
          .catch(() => reject(new Error('Не удалось обработать изображение.')))
      },
      'image/jpeg',
      quality
    )
  })
}

function suggestDimForBitmap(bitmap: ImageBitmap): number {
  try {
    const sample = document.createElement('canvas')
    sample.width = 64
    sample.height = 36
    const ctx = sample.getContext('2d', { willReadFrequently: true })
    if (!ctx) return 0
    ctx.drawImage(bitmap, 0, 0, sample.width, sample.height)
    const data = ctx.getImageData(0, 0, sample.width, sample.height).data
    let total = 0
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      const luma =
        (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255
      total += luma
      count++
    }
    const avg = count ? total / count : 0
    return Math.max(0, Math.min(60, Math.round((avg - 0.3) * 80)))
  } catch {
    return 0
  }
}

export async function prepareBackgroundJpeg(input: {
  bytes: Uint8Array | ArrayBuffer
}): Promise<PreparedBackground> {
  const raw = input.bytes instanceof Uint8Array ? input.bytes : new Uint8Array(input.bytes)
  if (!raw.length) throw new Error('Файл пуст или недоступен.')
  if (raw.length > MAX_BACKGROUND_SOURCE_BYTES) {
    throw new Error('Файл слишком большой: максимум 25 МБ.')
  }
  let bitmap: ImageBitmap
  try {
    const blob = new Blob([new Uint8Array(raw)])
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('Не удалось открыть изображение. Поддерживаются JPG, PNG, WebP и BMP.')
  }
  try {
    if (!bitmap.width || !bitmap.height) {
      throw new Error('Не удалось прочитать размеры изображения.')
    }
    if (bitmap.width * bitmap.height > MAX_BACKGROUND_SOURCE_PIXELS) {
      throw new Error('Слишком большое изображение: максимум 60 мегапикселей.')
    }
    const scale = Math.min(1, MAX_BACKGROUND_WIDTH / bitmap.width, MAX_BACKGROUND_HEIGHT / bitmap.height)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const suggested_dim = suggestDimForBitmap(bitmap)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Не удалось обработать изображение.')
    ctx.fillStyle = '#0e0f12'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    const bytes = await blobToJpegBytes(canvas, BACKGROUND_JPEG_QUALITY)
    return { bytes, width, height, suggested_dim }
  } finally {
    bitmap.close()
  }
}
