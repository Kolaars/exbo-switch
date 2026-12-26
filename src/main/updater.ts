/** GitHub Releases auto-updater for the portable ExboSwitch.exe build. */
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import path from 'node:path'
import type { ExternalLinkKind, LogLevel, UpdateStatus, UpdateView } from '../shared/types'

export const UPDATE_REPO = 'Kolaars/exbo-switch'
export const RELEASES_API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`
export const RELEASES_LATEST_URL = `https://github.com/${UPDATE_REPO}/releases/latest`
export const RELEASE_ASSET_NAME = 'ExboSwitch.exe'
export const UPDATE_USER_AGENT = 'ExboSwitch-Updater'
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000

export const EXTERNAL_LINKS: Record<ExternalLinkKind, string> = {
  site: 'https://exbo.kolaars.ru/',
  github: `https://github.com/${UPDATE_REPO}`,
  releases: `https://github.com/${UPDATE_REPO}/releases`,
  latest: RELEASES_LATEST_URL,
  issues: `https://github.com/${UPDATE_REPO}/issues`
}

const REQUEST_TIMEOUT_MS = 15_000
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000
const MAX_UPDATE_BYTES = 400 * 1024 * 1024
const PROGRESS_INTERVAL_MS = 150
const MAX_NOTES_CHARS = 6000
const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

export class UpdateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UpdateError'
  }
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------
export interface ParsedVersion {
  major: number
  minor: number
  patch: number
  prerelease: string[]
}

export function parseVersion(value: string): ParsedVersion | null {
  const match = VERSION_RE.exec(String(value ?? '').trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : []
  }
}

/** Returns 1 when a > b, -1 when a < b and 0 when equal (semver-like ordering). */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (!left || !right) throw new Error(`Некорректная версия: ${!left ? a : b}`)
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1
  }
  if (!left.prerelease.length && !right.prerelease.length) return 0
  if (!left.prerelease.length) return 1
  if (!right.prerelease.length) return -1
  const length = Math.max(left.prerelease.length, right.prerelease.length)
  for (let i = 0; i < length; i++) {
    const x = left.prerelease[i]
    const y = right.prerelease[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const xNumeric = /^\d+$/.test(x)
    const yNumeric = /^\d+$/.test(y)
    if (xNumeric && yNumeric) {
      const diff = Number(x) - Number(y)
      if (diff !== 0) return diff > 0 ? 1 : -1
    } else if (xNumeric !== yNumeric) {
      return xNumeric ? -1 : 1
    } else if (x !== y) {
      return x > y ? 1 : -1
    }
  }
  return 0
}

export function isNewerVersion(latest: string, current: string): boolean {
  try {
    return compareVersions(latest, current) > 0
  } catch {
    return false
  }
}

/** Parses `sha256:<64 hex>` into lowercase hex, or returns '' when invalid. */
export function parseSha256Digest(value: unknown): string {
  if (typeof value !== 'string') return ''
  const match = /^sha256:([0-9a-fA-F]{64})$/.exec(value.trim())
  return match ? match[1].toLowerCase() : ''
}

// ---------------------------------------------------------------------------
// GitHub release payload
// ---------------------------------------------------------------------------
export interface ReleaseAssetInfo {
  name: string
  size: number
  digest: string
  downloadUrl: string
}

export interface ReleaseInfo {
  tag: string
  version: string
  name: string
  htmlUrl: string
  publishedAt: string
  notes: string
  asset: ReleaseAssetInfo | null
}

function httpsGithubUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:') return ''
    if (url.hostname.toLowerCase() !== 'github.com') return ''
    return url.toString()
  } catch {
    return ''
  }
}

export function parseGithubRelease(payload: unknown): ReleaseInfo {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new UpdateError('GitHub вернул некорректный ответ о релизе.')
  }
  const data = payload as Record<string, unknown>
  const tag = typeof data.tag_name === 'string' ? data.tag_name.trim() : ''
  const parsed = parseVersion(tag)
  if (!tag || !parsed) {
    throw new UpdateError('В последнем релизе GitHub не указана корректная версия.')
  }
  const rawAssets = Array.isArray(data.assets) ? data.assets : []
  let asset: ReleaseAssetInfo | null = null
  for (const item of rawAssets) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const name = typeof record.name === 'string' ? record.name.trim() : ''
    if (name.toLowerCase() !== RELEASE_ASSET_NAME.toLowerCase()) continue
    const sizeRaw = Number(record.size ?? 0)
    asset = {
      name: RELEASE_ASSET_NAME,
      size: Number.isFinite(sizeRaw) && sizeRaw > 0 ? Math.trunc(sizeRaw) : 0,
      digest: parseSha256Digest(record.digest),
      downloadUrl: httpsGithubUrl(record.browser_download_url)
    }
    break
  }
  const version = `${parsed.major}.${parsed.minor}.${parsed.patch}${
    parsed.prerelease.length ? `-${parsed.prerelease.join('.')}` : ''
  }`
  const rawNotes = typeof data.body === 'string' ? data.body.trim() : ''
  const notes = rawNotes.length > MAX_NOTES_CHARS ? `${rawNotes.slice(0, MAX_NOTES_CHARS)}…` : rawNotes
  return {
    tag,
    version,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : `ExboSwitch ${tag}`,
    htmlUrl: httpsGithubUrl(data.html_url) || RELEASES_LATEST_URL,
    publishedAt: typeof data.published_at === 'string' ? data.published_at : '',
    notes,
    asset
  }
}

// ---------------------------------------------------------------------------
// Install target (portable exe that should be replaced)
// ---------------------------------------------------------------------------
export interface InstallTarget {
  supported: boolean
  targetExe: string
}

export function resolveInstallTarget(
  env: Record<string, string | undefined>,
  isPackaged: boolean
): InstallTarget {
  if (!isPackaged) return { supported: false, targetExe: '' }
  const dir = String(env.PORTABLE_EXECUTABLE_DIR || '').trim()
  const file = String(env.PORTABLE_EXECUTABLE_FILE || '').trim()
  const candidate = file || (dir ? path.join(dir, RELEASE_ASSET_NAME) : '')
  if (!candidate || !path.isAbsolute(candidate) || path.extname(candidate).toLowerCase() !== '.exe') {
    return { supported: false, targetExe: '' }
  }
  return { supported: true, targetExe: candidate }
}

// ---------------------------------------------------------------------------
// Update view helpers
// ---------------------------------------------------------------------------
export function emptyUpdateView(
  currentVersion: string,
  options: { autoCheck?: boolean; installSupported?: boolean } = {}
): UpdateView {
  return {
    status: 'idle',
    currentVersion,
    latestVersion: '',
    releaseName: '',
    releaseUrl: '',
    publishedAt: '',
    notes: '',
    assetName: '',
    assetSize: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    error: '',
    lastCheckedAt: 0,
    skipped: false,
    autoCheck: options.autoCheck ?? true,
    installSupported: options.installSupported ?? false,
    downloadAvailable: false
  }
}

function describeUpdateError(exc: unknown, action: 'check' | 'download'): string {
  if (exc instanceof UpdateError) return exc.message
  const name = exc instanceof Error ? exc.name : ''
  const message = exc instanceof Error ? exc.message : String(exc ?? '')
  const cause =
    exc instanceof Error && 'cause' in exc ? String((exc as { cause?: unknown }).cause ?? '') : ''
  const text = `${message} ${cause}`
  if (name === 'TimeoutError' || /timed out|timeout/i.test(text)) {
    return action === 'check'
      ? 'GitHub не ответил вовремя. Попробуйте позже.'
      : 'Загрузка обновления заняла слишком много времени. Попробуйте ещё раз.'
  }
  if (name === 'AbortError' || /aborted/i.test(text)) {
    return action === 'check'
      ? 'Проверка обновлений отменена.'
      : 'Загрузка обновления прервана.'
  }
  if (/fetch failed|network|ENOTFOUND|ECONN|EAI_AGAIN|socket|terminated|other side closed/i.test(text)) {
    return action === 'check'
      ? 'Не удалось связаться с GitHub. Проверьте интернет-соединение.'
      : 'Не удалось скачать обновление с GitHub. Проверьте интернет-соединение.'
  }
  return (
    message.trim() || (action === 'check' ? 'Не удалось проверить обновления.' : 'Не удалось скачать обновление.')
  )
}

function sanitizeVersion(version: string): string {
  return String(version || '').replace(/[^0-9A-Za-z._-]/g, '_')
}

function quotePowerShell(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function powershellPath(): string {
  const root = (process.env.SystemRoot || process.env.windir || 'C:\\Windows').trim()
  return path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

// ---------------------------------------------------------------------------
// Apply-update helper script
// ---------------------------------------------------------------------------
export interface ApplyUpdateScriptOptions {
  pid: number
  source: string
  target: string
  version: string
  logPath: string
}

/**
 * Builds the detached PowerShell helper that waits for the launcher to exit,
 * replaces the portable ExboSwitch.exe (with a backup/rollback) and restarts it.
 */
export function buildApplyUpdateScript(options: ApplyUpdateScriptOptions): string {
  const pid = Math.trunc(options.pid)
  const q = quotePowerShell
  return [
    `$ErrorActionPreference = 'Stop'`,
    `$processId = ${pid}`,
    `$source = ${q(options.source)}`,
    `$target = ${q(options.target)}`,
    `$version = ${q(options.version)}`,
    `$logPath = ${q(options.logPath)}`,
    `$backup = $target + '.old'`,
    `function Write-UpdateLog([string]$message) {`,
    `  try {`,
    `    $dir = [System.IO.Path]::GetDirectoryName($logPath)`,
    `    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }`,
    `    $line = '[' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '] ' + $message`,
    `    Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8`,
    `  } catch { }`,
    `}`,
    `try {`,
    `  $deadline = (Get-Date).AddSeconds(60)`,
    `  while ((Get-Process -Id $processId -ErrorAction SilentlyContinue) -ne $null) {`,
    `    if ((Get-Date) -gt $deadline) { throw 'Launcher did not exit in time' }`,
    `    Start-Sleep -Milliseconds 200`,
    `  }`,
    `  Start-Sleep -Milliseconds 250`,
    `  $replaced = $false`,
    `  $lastError = ''`,
    `  for ($attempt = 0; $attempt -lt 25 -and -not $replaced; $attempt++) {`,
    `    try {`,
    `      if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue }`,
    `      if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination $backup -Force }`,
    `      Copy-Item -LiteralPath $source -Destination $target -Force`,
    `      $replaced = $true`,
    `    } catch {`,
    `      $lastError = $_.Exception.Message`,
    `      if (-not (Test-Path -LiteralPath $target) -and (Test-Path -LiteralPath $backup)) {`,
    `        try { Move-Item -LiteralPath $backup -Destination $target -Force } catch { }`,
    `      }`,
    `      Start-Sleep -Milliseconds 300`,
    `    }`,
    `  }`,
    `  if (-not $replaced) { throw ('Could not replace launcher: ' + $lastError) }`,
    `  Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue`,
    `  Write-UpdateLog ('Updated ExboSwitch to ' + $version)`,
    `} catch {`,
    `  Write-UpdateLog ('Update failed: ' + $_.Exception.Message)`,
    `  if (-not (Test-Path -LiteralPath $target) -and (Test-Path -LiteralPath $backup)) {`,
    `    try { Move-Item -LiteralPath $backup -Destination $target -Force } catch { }`,
    `  }`,
    `} finally {`,
    `  try { if (Test-Path -LiteralPath $source) { Remove-Item -LiteralPath $source -Force -ErrorAction SilentlyContinue } } catch { }`,
    `  try {`,
    `    if (Test-Path -LiteralPath $target) {`,
    `      Start-Process -FilePath $target -WorkingDirectory ([System.IO.Path]::GetDirectoryName($target))`,
    `    }`,
    `  } catch { Write-UpdateLog ('Restart failed: ' + $_.Exception.Message) }`,
    `}`,
    ``
  ].join('\r\n')
}

async function sha256File(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256')
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve())
  })
  return hash.digest('hex')
}

// ---------------------------------------------------------------------------
// AutoUpdater
// ---------------------------------------------------------------------------
export interface AutoUpdaterOptions {
  currentVersion: string
  workDir: string
  installSupported?: boolean
  targetExe?: string
  autoCheck?: boolean
  skippedVersion?: string
  checkIntervalMs?: number
  now?: () => number
  fetchImpl?: typeof fetch
  spawnImpl?: typeof spawn
  onChange?: (view: UpdateView) => void
  log?: (message: string, level?: LogLevel) => void
}

interface ByteStreamReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>
  cancel(): Promise<unknown>
}

interface ByteStream {
  getReader(): ByteStreamReader
}

export class AutoUpdater {
  private readonly currentVersion: string
  private readonly workDir: string
  private readonly installSupported: boolean
  private readonly targetExe: string
  private readonly checkIntervalMs: number
  private readonly now: () => number
  private readonly fetchImpl: typeof fetch
  private readonly spawnImpl: typeof spawn
  private readonly onChange?: (view: UpdateView) => void
  private readonly log?: (message: string, level?: LogLevel) => void

  private status: UpdateStatus = 'idle'
  private autoCheck: boolean
  private skippedVersion: string
  private release: ReleaseInfo | null = null
  private error = ''
  private lastCheckedAt = 0
  private downloadedBytes = 0
  private totalBytes = 0
  private readyFile = ''
  private readySha256 = ''
  private readySize = 0
  private checking: Promise<UpdateView> | null = null
  private downloading: Promise<UpdateView> | null = null
  private downloadAbort: AbortController | null = null
  private timer: NodeJS.Timeout | null = null
  private disposed = false
  private lastProgressEmit = 0

  constructor(options: AutoUpdaterOptions) {
    this.currentVersion = options.currentVersion
    this.workDir = options.workDir
    this.installSupported = Boolean(options.installSupported)
    this.targetExe = options.targetExe || ''
    this.autoCheck = options.autoCheck ?? true
    this.skippedVersion = String(options.skippedVersion || '').trim()
    this.checkIntervalMs = Math.max(1000, options.checkIntervalMs ?? UPDATE_CHECK_INTERVAL_MS)
    this.now = options.now ?? (() => Date.now())
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
    this.spawnImpl = options.spawnImpl ?? spawn
    this.onChange = options.onChange
    this.log = options.log
  }

  getView(): UpdateView {
    const latest = this.release
    const asset = latest?.asset ?? null
    const hasUpdate = latest !== null && isNewerVersion(latest.version, this.currentVersion)
    return {
      status: this.status,
      currentVersion: this.currentVersion,
      latestVersion: latest ? latest.version : '',
      releaseName: latest ? latest.name : '',
      releaseUrl: latest ? latest.htmlUrl : '',
      publishedAt: latest ? latest.publishedAt : '',
      notes: latest ? latest.notes : '',
      assetName: asset ? asset.name : '',
      assetSize: asset ? asset.size : 0,
      downloadedBytes: this.downloadedBytes,
      totalBytes: this.totalBytes || (hasUpdate && asset ? asset.size : 0),
      error: this.error,
      lastCheckedAt: this.lastCheckedAt,
      skipped: Boolean(latest && this.skippedVersion && this.skippedVersion === latest.version),
      autoCheck: this.autoCheck,
      installSupported: this.installSupported,
      downloadAvailable: this.isDownloadAvailable(latest)
    }
  }

  setAutoCheck(enabled: boolean): void {
    const next = Boolean(enabled)
    if (this.autoCheck === next) return
    this.autoCheck = next
    if (!next) {
      this.clearTimer()
    } else if (!this.timer && !this.disposed) {
      this.scheduleNextCheck()
    }
    this.emit()
  }

  setSkippedVersion(version: string): void {
    const next = String(version || '').trim()
    if (this.skippedVersion === next) return
    this.skippedVersion = next
    this.emit()
  }

  private isDownloadAvailable(release: ReleaseInfo | null): boolean {
    const asset = release?.asset
    if (!release || !asset || !asset.downloadUrl || !asset.digest) return false
    if (!isNewerVersion(release.version, this.currentVersion)) return false
    if (asset.size > MAX_UPDATE_BYTES) return false
    return true
  }

  // ------------------------------------------------------------------
  // Checking for updates
  // ------------------------------------------------------------------
  check(options: { silent?: boolean } = {}): Promise<UpdateView> {
    if (this.disposed) return Promise.resolve(this.getView())
    if (this.checking) return this.checking
    if (this.status === 'downloading' || this.status === 'ready' || this.status === 'installing') {
      // Keep the periodic check timer alive; once installed the app restarts anyway.
      this.scheduleNextCheck()
      return Promise.resolve(this.getView())
    }
    const previousStatus = this.status
    this.status = 'checking'
    this.error = ''
    this.emit()
    const task = this.performCheck(previousStatus, Boolean(options.silent)).finally(() => {
      this.checking = null
    })
    this.checking = task
    return task
  }

  private async performCheck(previousStatus: UpdateStatus, silent: boolean): Promise<UpdateView> {
    try {
      const response = await this.fetchImpl(RELEASES_API_URL, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `${UPDATE_USER_AGENT}/${this.currentVersion}`,
          'X-GitHub-Api-Version': '2022-11-28'
        }
      })
      if (!response.ok) {
        if (response.status === 403 || response.status === 429) {
          throw new UpdateError('GitHub временно ограничил проверку обновлений. Попробуйте позже.')
        }
        if (response.status === 404) {
          throw new UpdateError('Релизы на GitHub пока не опубликованы.')
        }
        throw new UpdateError(`GitHub вернул ошибку ${response.status} при проверке обновлений.`)
      }
      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        throw new UpdateError('GitHub вернул некорректный ответ при проверке обновлений.')
      }
      const release = parseGithubRelease(payload)
      if (this.disposed) return this.getView()
      const newer = isNewerVersion(release.version, this.currentVersion)
      if (newer) {
        if (this.release && this.release.version !== release.version) this.discardReadyFile()
        this.release = release
        this.status = 'available'
        this.downloadedBytes = 0
        this.totalBytes = release.asset?.size || 0
        this.error = ''
        this.log?.(`Доступно обновление ${release.version}.`, 'info')
      } else {
        this.discardReadyFile()
        this.release = release
        this.status = 'up-to-date'
        this.downloadedBytes = 0
        this.totalBytes = 0
        this.error = ''
        if (!silent) {
          this.log?.(`Обновлений нет: установлена последняя версия ${this.currentVersion}.`, 'ok')
        }
      }
      this.lastCheckedAt = this.now()
    } catch (exc) {
      if (this.disposed) return this.getView()
      const message = describeUpdateError(exc, 'check')
      this.error = message
      const stillAvailable =
        previousStatus === 'available' &&
        this.release !== null &&
        isNewerVersion(this.release.version, this.currentVersion)
      this.status = stillAvailable ? 'available' : 'error'
      if (!silent) this.log?.(`Не удалось проверить обновления: ${message}`, 'warn')
    } finally {
      if (!this.disposed) {
        this.emit()
        this.scheduleNextCheck()
      }
    }
    return this.getView()
  }

  private scheduleNextCheck(): void {
    this.clearTimer()
    if (this.disposed || !this.autoCheck) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.check({ silent: true })
    }, this.checkIntervalMs)
    this.timer.unref?.()
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  // ------------------------------------------------------------------
  // Downloading
  // ------------------------------------------------------------------
  download(): Promise<UpdateView> {
    if (this.disposed) {
      return Promise.reject(new UpdateError('Приложение закрывается.'))
    }
    if (this.status === 'downloading' && this.downloading) return this.downloading
    if (this.status === 'ready') return Promise.resolve(this.getView())
    const release = this.release
    if (this.status !== 'available' || !release) {
      return Promise.reject(new UpdateError('Сейчас нет доступного обновления для загрузки.'))
    }
    const asset = release.asset
    if (!asset || !asset.downloadUrl || !asset.digest) {
      return Promise.reject(
        new UpdateError(
          'В релизе нет файла обновления с контрольной суммой SHA-256. Скачайте обновление вручную с GitHub.'
        )
      )
    }
    if (asset.size > MAX_UPDATE_BYTES) {
      return Promise.reject(
        new UpdateError('Файл обновления слишком большой. Скачайте обновление вручную с GitHub.')
      )
    }
    this.status = 'downloading'
    this.error = ''
    this.downloadedBytes = 0
    this.totalBytes = asset.size || 0
    this.lastProgressEmit = 0
    this.emit()
    const task = this.performDownload(release, asset).finally(() => {
      this.downloading = null
      this.downloadAbort = null
    })
    this.downloading = task
    return task
  }

  private async performDownload(release: ReleaseInfo, asset: ReleaseAssetInfo): Promise<UpdateView> {
    const digest = asset.digest
    const baseName = `ExboSwitch-${sanitizeVersion(release.version)}.exe`
    const finalPath = path.join(this.workDir, baseName)
    const partPath = `${finalPath}.part`
    this.cleanupStaleDownloads()
    try {
      fs.mkdirSync(this.workDir, { recursive: true })
    } catch (exc) {
      const message = `Не удалось подготовить папку для загрузки: ${
        exc instanceof Error ? exc.message : String(exc)
      }`
      this.status = 'available'
      this.error = message
      this.emit()
      return Promise.reject(new UpdateError(message))
    }
    const controller = new AbortController()
    this.downloadAbort = controller
    const timeout = setTimeout(() => {
      controller.abort(
        new UpdateError('Загрузка обновления заняла слишком много времени. Попробуйте ещё раз.')
      )
    }, DOWNLOAD_TIMEOUT_MS)
    timeout.unref?.()
    let handle: FileHandle | null = null
    try {
      const response = await this.fetchImpl(asset.downloadUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          Accept: 'application/octet-stream',
          'User-Agent': `${UPDATE_USER_AGENT}/${this.currentVersion}`
        }
      })
      if (!response.ok) {
        throw new UpdateError(
          response.status === 404
            ? 'Файл обновления не найден на GitHub. Возможно, релиз ещё публикуется — попробуйте позже.'
            : `GitHub вернул ошибку ${response.status} при загрузке обновления.`
        )
      }
      const body = response.body as unknown as ByteStream | null
      if (!body || typeof body.getReader !== 'function') {
        throw new UpdateError('GitHub не прислал файл обновления.')
      }
      const contentLength = Number(response.headers?.get?.('content-length') || 0)
      if (!this.totalBytes && Number.isFinite(contentLength) && contentLength > 0) {
        this.totalBytes = Math.trunc(contentLength)
      }
      if (this.totalBytes > MAX_UPDATE_BYTES) {
        throw new UpdateError('Файл обновления слишком большой. Скачайте обновление вручную с GitHub.')
      }
      const hash = crypto.createHash('sha256')
      handle = await fs.promises.open(partPath, 'w')
      const reader = body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value || value.length === 0) continue
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
        this.downloadedBytes += chunk.length
        if (this.downloadedBytes > MAX_UPDATE_BYTES) {
          void reader.cancel().catch(() => undefined)
          throw new UpdateError(
            'Файл обновления слишком большой. Скачайте обновление вручную с GitHub.'
          )
        }
        hash.update(chunk)
        await handle.write(chunk)
        this.maybeEmitProgress()
      }
      await handle.close()
      handle = null
      const actualSize = fs.statSync(partPath).size
      if (asset.size > 0 && actualSize !== asset.size) {
        throw new UpdateError(
          'Размер скачанного обновления не совпадает с ожидаемым. Попробуйте ещё раз.'
        )
      }
      if (hash.digest('hex') !== digest) {
        throw new UpdateError(
          'Контрольная сумма скачанного файла не совпала. Скачайте обновление вручную с GitHub.'
        )
      }
      const head = Buffer.alloc(2)
      const fd = fs.openSync(partPath, 'r')
      try {
        fs.readSync(fd, head, 0, 2, 0)
      } finally {
        fs.closeSync(fd)
      }
      if (head.toString('latin1') !== 'MZ') {
        throw new UpdateError(
          'Скачанный файл не похож на ExboSwitch.exe. Скачайте обновление вручную с GitHub.'
        )
      }
      fs.rmSync(finalPath, { force: true })
      fs.renameSync(partPath, finalPath)
      if (this.disposed) return this.getView()
      this.readyFile = finalPath
      this.readySha256 = digest
      this.readySize = actualSize
      this.status = 'ready'
      this.error = ''
      this.downloadedBytes = actualSize
      this.totalBytes = actualSize
      this.emit()
      this.log?.(`Обновление ${release.version} загружено и проверено (SHA-256).`, 'ok')
      return this.getView()
    } catch (exc) {
      try {
        controller.abort()
      } catch {
        // ignore
      }
      if (handle) {
        try {
          await handle.close()
        } catch {
          // ignore
        }
      }
      try {
        fs.rmSync(partPath, { force: true })
      } catch {
        // ignore
      }
      try {
        fs.rmSync(finalPath, { force: true })
      } catch {
        // ignore
      }
      if (this.disposed) return this.getView()
      const message = describeUpdateError(exc, 'download')
      this.status = 'available'
      this.error = message
      this.downloadedBytes = 0
      this.emit()
      this.log?.(`Не удалось скачать обновление: ${message}`, 'warn')
      throw new UpdateError(message)
    } finally {
      clearTimeout(timeout)
    }
  }

  private maybeEmitProgress(): void {
    const now = this.now()
    if (now - this.lastProgressEmit < PROGRESS_INTERVAL_MS) return
    this.lastProgressEmit = now
    this.emit()
  }

  private cleanupStaleDownloads(): void {
    try {
      if (!fs.existsSync(this.workDir)) return
      for (const entry of fs.readdirSync(this.workDir)) {
        const lower = entry.toLowerCase()
        if (lower.endsWith('.part') || /^exboswitch-.*\.exe$/.test(lower)) {
          try {
            fs.rmSync(path.join(this.workDir, entry), { force: true })
          } catch {
            // ignore locked leftovers
          }
        }
      }
    } catch {
      // best-effort cleanup
    }
    this.readyFile = ''
    this.readySha256 = ''
    this.readySize = 0
  }

  private discardReadyFile(): void {
    if (this.readyFile) {
      try {
        fs.rmSync(this.readyFile, { force: true })
      } catch {
        // ignore
      }
    }
    this.readyFile = ''
    this.readySha256 = ''
    this.readySize = 0
  }

  // ------------------------------------------------------------------
  // Installing
  // ------------------------------------------------------------------
  async install(): Promise<UpdateView> {
    if (this.disposed) throw new UpdateError('Приложение закрывается.')
    if (this.status === 'installing') return this.getView()
    const release = this.release
    if (this.status !== 'ready' || !release) {
      throw new UpdateError('Обновление ещё не загружено.')
    }
    if (!this.installSupported || !this.targetExe) {
      throw new UpdateError(
        'Автоматическая установка доступна только для portable-сборки ExboSwitch.exe.'
      )
    }
    if (!path.isAbsolute(this.targetExe)) {
      throw new UpdateError('Не удалось определить путь к ExboSwitch.exe для обновления.')
    }
    const source = this.readyFile
    if (!source || !fs.existsSync(source)) {
      this.readyFile = ''
      this.status = 'available'
      this.downloadedBytes = 0
      this.error = 'Файл обновления не найден. Скачайте обновление заново.'
      this.emit()
      throw new UpdateError(this.error)
    }
    try {
      const stat = await fs.promises.stat(source)
      if (this.readySize > 0 && stat.size !== this.readySize) {
        throw new UpdateError('Размер файла обновления изменился. Скачайте обновление заново.')
      }
      const actualHash = await sha256File(source)
      if (actualHash !== this.readySha256) {
        throw new UpdateError('Контрольная сумма файла обновления не совпала. Скачайте обновление заново.')
      }
    } catch (exc) {
      this.discardReadyFile()
      this.status = 'available'
      this.downloadedBytes = 0
      this.error =
        exc instanceof UpdateError
          ? exc.message
          : 'Файл обновления повреждён. Скачайте обновление заново.'
      this.emit()
      throw new UpdateError(this.error)
    }
    const scriptPath = path.join(this.workDir, 'apply-update.ps1')
    const logPath = path.join(this.workDir, 'update.log')
    try {
      fs.mkdirSync(this.workDir, { recursive: true })
      const script = buildApplyUpdateScript({
        pid: process.pid,
        source,
        target: this.targetExe,
        version: release.version,
        logPath
      })
      fs.writeFileSync(scriptPath, `\ufeff${script}`, 'utf8')
    } catch (exc) {
      const message = `Не удалось подготовить установку обновления: ${
        exc instanceof Error ? exc.message : String(exc)
      }`
      this.error = message
      this.emit()
      throw new UpdateError(message)
    }
    try {
      const child = this.spawnImpl(
        powershellPath(),
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-WindowStyle',
          'Hidden',
          '-File',
          scriptPath
        ],
        { detached: true, stdio: 'ignore', windowsHide: true }
      )
      child.on('error', () => undefined)
      child.unref()
    } catch (exc) {
      const message = `Не удалось запустить установку обновления: ${
        exc instanceof Error ? exc.message : String(exc)
      }`
      this.error = message
      this.emit()
      throw new UpdateError(message)
    }
    this.status = 'installing'
    this.error = ''
    this.emit()
    this.log?.(
      `Установка обновления ${release.version}: лаунчер закроется и перезапустится автоматически.`,
      'info'
    )
    return this.getView()
  }

  dispose(): void {
    this.disposed = true
    this.clearTimer()
    if (this.downloadAbort) {
      try {
        this.downloadAbort.abort(new UpdateError('Приложение закрывается.'))
      } catch {
        // ignore
      }
    }
  }

  private emit(): void {
    if (this.disposed) return
    try {
      this.onChange?.(this.getView())
    } catch {
      // Listener errors must never break the updater.
    }
  }
}
