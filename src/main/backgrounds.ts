/** Local custom background files: validation, atomic storage and orphan cleanup. */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { BackgroundSource, CustomBackground } from '../shared/types'
import { getRuntimePaths } from './paths'
import { MAX_BACKGROUND_BYTES } from './store'

export const MAX_BACKGROUND_PIXELS = 60_000_000
const MAX_COMPRESSED_BYTES = MAX_BACKGROUND_BYTES
const BACKGROUND_ID_RE = /^bg-[a-f0-9]{6,16}$/
const ALLOWED_SOURCE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.bmp']

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'bmp'

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false
  for (let i = 0; i < signature.length; i++) {
    if (bytes[offset + i] !== signature[i]) return false
  }
  return true
}

export function detectImageType(bytes: Uint8Array): ImageFormat | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg'
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (
    bytes.length >= 12 &&
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'webp'
  }
  if (startsWith(bytes, [0x42, 0x4d])) return 'bmp'
  return null
}

export function isAllowedSourceExtension(filePath: string): boolean {
  return ALLOWED_SOURCE_EXTENSIONS.includes(path.extname(filePath).toLowerCase())
}

export function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let offset = 2
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++
      continue
    }
    let marker = bytes[offset + 1]
    offset += 2
    while (marker === 0xff && offset < bytes.length) {
      marker = bytes[offset]
      offset++
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (marker === 0xd9 || marker === 0xda) break
    if (offset + 2 > bytes.length) return null
    const length = (bytes[offset] << 8) | bytes[offset + 1]
    if (length < 2 || offset + length > bytes.length) return null
    const isSof =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    if (isSof) {
      if (length < 7) return null
      const height = (bytes[offset + 3] << 8) | bytes[offset + 4]
      const width = (bytes[offset + 5] << 8) | bytes[offset + 6]
      if (!width || !height) return null
      return { width, height }
    }
    offset += length
  }
  return null
}

export function validateCompressedBackground(bytes: Uint8Array): { width: number; height: number } {
  if (!bytes || !bytes.length) throw new Error('Пустой файл фона.')
  if (bytes.length > MAX_COMPRESSED_BYTES) throw new Error('Файл фона слишком большой (лимит 25 МБ).')
  if (detectImageType(bytes) !== 'jpeg') {
    throw new Error('Фон должен быть сохранён в формате JPEG.')
  }
  const dims = parseJpegDimensions(bytes)
  if (!dims) throw new Error('Не удалось прочитать размеры изображения.')
  if (dims.width * dims.height > MAX_BACKGROUND_PIXELS) {
    throw new Error('Слишком большое изображение: максимум 60 мегапикселей.')
  }
  if (!startsWith(bytes, [0xff, 0xd9], bytes.length - 2)) {
    throw new Error('Файл изображения повреждён.')
  }
  return dims
}

export function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  throw new Error('Некорректные данные изображения.')
}

export function sanitizeBackgroundName(value: unknown): string {
  const text = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return (text || 'Мой фон').slice(0, 80)
}

/** Validate a file picked in the native dialog before reading it into the renderer. */
export function readBackgroundSource(filePath: string): BackgroundSource {
  if (!isAllowedSourceExtension(filePath)) {
    throw new Error('Поддерживаются только JPG, PNG, WebP и BMP.')
  }
  let stat: fs.Stats
  try {
    stat = fs.statSync(filePath)
  } catch {
    throw new Error('Не удалось открыть выбранный файл.')
  }
  if (!stat.isFile() || stat.size <= 0) throw new Error('Выбранный файл пуст или недоступен.')
  if (stat.size > MAX_BACKGROUND_BYTES) {
    throw new Error('Файл слишком большой: максимум 25 МБ.')
  }
  const bytes = fs.readFileSync(filePath)
  const type = detectImageType(bytes)
  if (!type) {
    throw new Error('Файл не похож на изображение JPG, PNG, WebP или BMP.')
  }
  const base = path.basename(filePath, path.extname(filePath))
  return {
    name: sanitizeBackgroundName(base),
    bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
}

export class BackgroundStore {
  readonly dir: string

  constructor(dir?: string) {
    this.dir = dir || getRuntimePaths().backgroundsDir
  }

  newId(): string {
    return `bg-${crypto.randomBytes(6).toString('hex')}`
  }

  filePath(id: string): string {
    if (!BACKGROUND_ID_RE.test(id)) throw new Error('Некорректный идентификатор фона.')
    return path.join(this.dir, `${id}.jpg`)
  }

  write(id: string, bytes: Uint8Array): void {
    const file = this.filePath(id)
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, bytes)
    fs.renameSync(tmp, file)
  }

  remove(id: string): boolean {
    const file = this.filePath(id)
    try {
      fs.unlinkSync(file)
      return true
    } catch (exc) {
      if ((exc as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw exc
    }
  }

  read(id: string): Uint8Array {
    const file = this.filePath(id)
    let stat: fs.Stats
    try {
      stat = fs.statSync(file)
    } catch {
      throw new Error('Файл фона не найден.')
    }
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_COMPRESSED_BYTES) {
      throw new Error('Файл фона недоступен.')
    }
    const bytes = fs.readFileSync(file)
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  has(id: string): boolean {
    try {
      return fs.existsSync(this.filePath(id))
    } catch {
      return false
    }
  }

  /** Drop entries whose files are missing and remove unreferenced files. */
  reconcile(entries: CustomBackground[]): {
    entries: CustomBackground[]
    removedFiles: string[]
    changed: boolean
  } {
    const kept: CustomBackground[] = []
    const referenced = new Set<string>()
    for (const entry of entries) {
      if (!BACKGROUND_ID_RE.test(entry.id)) continue
      const file = path.join(this.dir, `${entry.id}.jpg`)
      let stat: fs.Stats | null = null
      try {
        stat = fs.statSync(file)
      } catch {
        stat = null
      }
      if (!stat || !stat.isFile() || stat.size <= 0) continue
      referenced.add(`${entry.id}.jpg`)
      kept.push(entry)
    }
    const removedFiles: string[] = []
    try {
      for (const name of fs.readdirSync(this.dir)) {
        const isBackground = /^bg-[a-f0-9]{6,16}\.jpg$/.test(name)
        const isTemp = name.endsWith('.tmp')
        if ((isBackground && !referenced.has(name)) || isTemp) {
          try {
            fs.unlinkSync(path.join(this.dir, name))
            if (isBackground) removedFiles.push(name)
          } catch {
            // ignore individual cleanup errors
          }
        }
      }
    } catch {
      // Directory missing means nothing to clean.
    }
    const changed = kept.length !== entries.length
    return { entries: kept, removedFiles, changed }
  }
}
