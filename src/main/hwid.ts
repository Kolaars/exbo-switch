/** Hardware ID extraction through the official launcher's x86 helper. */
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { HwidError } from './errors'
import { resourcePath } from './paths'
import { withCleanDllSearch } from './spawn'

const HWID_RE = /^[0-9a-f]{80}$/

export function isValidHwid(hwid: string | null | undefined): boolean {
  return Boolean(hwid && HWID_RE.test(hwid.trim().toLowerCase()))
}

export function computeHwid(): string {
  const helper = resourcePath(path.join('bin', 'hwidhelper.exe'))
  const library = resourcePath(path.join('bin', 'jmt.dll'))
  if (!fs.existsSync(helper)) throw new HwidError(`Не найден помощник: ${helper}`)
  if (!fs.existsSync(library)) throw new HwidError(`Не найдена библиотека: ${library}`)

  const proc = withCleanDllSearch(() =>
    spawnSync(helper, [library], {
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
  )
  if (proc.error) {
    throw new HwidError(`Не удалось запустить помощник HWID: ${proc.error.message}`)
  }
  const lines = (proc.stdout || '').trim().split(/\r?\n/)
  const value = lines.length ? lines[lines.length - 1].trim().toLowerCase() : ''
  if (proc.status !== 0 || !HWID_RE.test(value)) {
    const detail = (proc.stderr || proc.stdout || '').trim()
    throw new HwidError(`Помощник HWID завершился с ошибкой (код ${proc.status}): ${detail}`)
  }
  return value
}

export function ensureHwid(config: { hwid: string }): string {
  const cached = (config.hwid || '').trim().toLowerCase()
  if (isValidHwid(cached)) return cached
  const value = computeHwid()
  config.hwid = value
  return value
}
