import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AutoUpdater,
  EXTERNAL_LINKS,
  RELEASES_API_URL,
  RELEASE_ASSET_NAME,
  buildApplyUpdateScript,
  compareVersions,
  emptyUpdateView,
  isNewerVersion,
  parseGithubRelease,
  parseSha256Digest,
  parseVersion,
  resolveInstallTarget
} from '../src/main/updater'
import type { AutoUpdaterOptions, ReleaseInfo } from '../src/main/updater'
import type { UpdateView } from '../src/shared/types'
import { jsonResponse, makeTempDir, removeDir, writeFile } from './helpers'

const dirs: string[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const dir of dirs.splice(0)) removeDir(dir)
})

function tempDir(): string {
  const dir = makeTempDir('exboswitch-updater-')
  dirs.push(dir)
  return dir
}

const EXE_BYTES = Buffer.concat([
  Buffer.from('MZ'),
  Buffer.from('fake-portable-exe-payload-1.1.0')
])

function sha256Hex(data: Uint8Array): string {
  return crypto.createHash('sha256').update(data).digest('hex')
}

function releasePayload(
  options: {
    tag?: string
    bytes?: Uint8Array
    digest?: string
    size?: number
    downloadUrl?: string
    body?: string
    assets?: any[]
  } = {}
): Record<string, unknown> {
  const bytes = options.bytes ?? EXE_BYTES
  const digest = options.digest ?? `sha256:${sha256Hex(bytes)}`
  const assets = options.assets ?? [
    {
      name: RELEASE_ASSET_NAME,
      size: options.size ?? bytes.length,
      digest,
      browser_download_url:
        options.downloadUrl ??
        'https://github.com/Kolaars/exbo-switch/releases/download/v1.1.0/ExboSwitch.exe'
    }
  ]
  const tag = options.tag ?? 'v1.1.0'
  return {
    tag_name: tag,
    name: 'EXBO Switch 1.1.0 — автообновление',
    html_url: `https://github.com/Kolaars/exbo-switch/releases/tag/${tag}`,
    published_at: '2026-12-26T12:00:00Z',
    body: options.body ?? '## Что нового\n\n- Автообновление\n- Окно «О программе»',
    assets
  }
}

function binaryResponse(
  bytes: Uint8Array,
  init: { status?: number; headers?: Record<string, string> } = {}
): Response {
  return new Response(bytes as any, {
    status: init.status ?? 200,
    headers: init.headers
  }) as unknown as Response
}

function createUpdater(
  dir: string,
  options: Partial<AutoUpdaterOptions> = {}
): AutoUpdater {
  return new AutoUpdater({
    currentVersion: '1.0.0',
    workDir: path.join(dir, 'updates'),
    installSupported: true,
    targetExe: path.join(dir, 'ExboSwitch.exe'),
    ...options
  })
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------
describe('version helpers', () => {
  it('parses semver with optional v prefix and prerelease', () => {
    expect(parseVersion('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: [] })
    expect(parseVersion('2.0.0-beta.1')).toEqual({
      major: 2,
      minor: 0,
      patch: 0,
      prerelease: ['beta', '1']
    })
    expect(parseVersion('1.2')).toBeNull()
    expect(parseVersion('latest')).toBeNull()
    expect(parseVersion('')).toBeNull()
  })

  it('compares versions including prereleases', () => {
    expect(compareVersions('1.1.0', '1.0.0')).toBe(1)
    expect(compareVersions('1.0.0', '1.1.0')).toBe(-1)
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1)
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1)
    expect(compareVersions('1.0.0', '1.0.0-beta.2')).toBe(1)
    expect(compareVersions('1.0.0-beta.11', '1.0.0-beta.2')).toBe(1)
    expect(compareVersions('1.0.0-alpha', '1.0.0-beta')).toBe(-1)
    expect(compareVersions('1.0.0-beta', '1.0.0-beta.1')).toBe(-1)
    expect(() => compareVersions('bad', '1.0.0')).toThrow()
  })

  it('detects newer versions and ignores invalid input', () => {
    expect(isNewerVersion('1.1.0', '1.0.0')).toBe(true)
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false)
    expect(isNewerVersion('0.9.9', '1.0.0')).toBe(false)
    expect(isNewerVersion('1.0.0-beta', '1.0.0')).toBe(false)
    expect(isNewerVersion('1.0.0', '1.0.0-beta')).toBe(true)
    expect(isNewerVersion('not-a-version', '1.0.0')).toBe(false)
  })

  it('parses sha256 digests strictly', () => {
    const hex = 'a'.repeat(64)
    expect(parseSha256Digest(`sha256:${hex}`)).toBe(hex)
    expect(parseSha256Digest(`SHA256:${'B'.repeat(64)}`)).toBe('')
    expect(parseSha256Digest(`sha256:${hex.toUpperCase()}`)).toBe(hex)
    expect(parseSha256Digest(`sha256:${'a'.repeat(63)}`)).toBe('')
    expect(parseSha256Digest(`md5:${hex}`)).toBe('')
    expect(parseSha256Digest('')).toBe('')
    expect(parseSha256Digest(undefined)).toBe('')
  })
})

// ---------------------------------------------------------------------------
// Release payload parsing
// ---------------------------------------------------------------------------
describe('parseGithubRelease', () => {
  it('extracts version, notes and the ExboSwitch.exe asset', () => {
    const payload = releasePayload()
    ;(payload.assets as any[]).unshift({
      name: 'checksums.txt',
      size: 10,
      digest: 'sha256:' + 'c'.repeat(64),
      browser_download_url: 'https://github.com/Kolaars/exbo-switch/releases/download/v1.1.0/checksums.txt'
    })
    const release = parseGithubRelease(payload)
    expect(release).toMatchObject({
      tag: 'v1.1.0',
      version: '1.1.0',
      name: 'EXBO Switch 1.1.0 — автообновление',
      htmlUrl: 'https://github.com/Kolaars/exbo-switch/releases/tag/v1.1.0',
      publishedAt: '2026-12-26T12:00:00Z'
    })
    expect(release.notes).toContain('Автообновление')
    expect(release.asset).toEqual({
      name: 'ExboSwitch.exe',
      size: EXE_BYTES.length,
      digest: sha256Hex(EXE_BYTES),
      downloadUrl: 'https://github.com/Kolaars/exbo-switch/releases/download/v1.1.0/ExboSwitch.exe'
    })
  })

  it('accepts lowercase asset names, invalid digests and unsafe urls safely', () => {
    const payload = releasePayload({
      digest: 'sha256:short',
      downloadUrl: 'http://github.com/Kolaars/exbo-switch/releases/download/v1.1.0/ExboSwitch.exe'
    })
    ;(payload.assets as any[])[0].name = 'exboswitch.exe'
    const release = parseGithubRelease(payload)
    expect(release.asset).toEqual({
      name: 'ExboSwitch.exe',
      size: EXE_BYTES.length,
      digest: '',
      downloadUrl: ''
    })
  })

  it('handles releases without assets and falls back to the latest release url', () => {
    const release = parseGithubRelease({
      tag_name: '1.2.0',
      body: 'plain notes'
    })
    expect(release.version).toBe('1.2.0')
    expect(release.asset).toBeNull()
    expect(release.htmlUrl).toBe(EXTERNAL_LINKS.latest)
    expect(release.name).toBe('ExboSwitch 1.2.0')
    expect(release.publishedAt).toBe('')
  })

  it('rejects malformed payloads and invalid tags', () => {
    expect(() => parseGithubRelease(null)).toThrow('некорректный ответ')
    expect(() => parseGithubRelease([])).toThrow('некорректный ответ')
    expect(() => parseGithubRelease({ tag_name: 'nightly' })).toThrow('корректная версия')
    expect(() => parseGithubRelease({})).toThrow('корректная версия')
  })

  it('truncates very long release notes', () => {
    const release = parseGithubRelease(releasePayload({ body: 'x'.repeat(9000) }))
    expect(release.notes.length).toBe(6001)
    expect(release.notes.endsWith('…')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Install target resolution
// ---------------------------------------------------------------------------
describe('resolveInstallTarget', () => {
  it('is unsupported in dev builds', () => {
    expect(resolveInstallTarget({ PORTABLE_EXECUTABLE_DIR: 'E:\\Apps' }, false)).toEqual({
      supported: false,
      targetExe: ''
    })
  })

  it('uses PORTABLE_EXECUTABLE_DIR / PORTABLE_EXECUTABLE_FILE when packaged', () => {
    expect(resolveInstallTarget({ PORTABLE_EXECUTABLE_DIR: 'E:\\Apps\\ExboSwitch' }, true)).toEqual({
      supported: true,
      targetExe: path.join('E:\\Apps\\ExboSwitch', 'ExboSwitch.exe')
    })
    expect(
      resolveInstallTarget(
        {
          PORTABLE_EXECUTABLE_DIR: 'E:\\Ignored',
          PORTABLE_EXECUTABLE_FILE: 'E:\\Apps\\ExboSwitch.exe'
        },
        true
      )
    ).toEqual({ supported: true, targetExe: 'E:\\Apps\\ExboSwitch.exe' })
  })

  it('is unsupported when packaged without portable env or with a relative path', () => {
    expect(resolveInstallTarget({}, true)).toEqual({ supported: false, targetExe: '' })
    expect(resolveInstallTarget({ PORTABLE_EXECUTABLE_DIR: 'relative\\dir' }, true)).toEqual({
      supported: false,
      targetExe: ''
    })
    expect(resolveInstallTarget({ PORTABLE_EXECUTABLE_FILE: 'E:\\Apps\\notes.txt' }, true)).toEqual({
      supported: false,
      targetExe: ''
    })
  })
})

// ---------------------------------------------------------------------------
// Update checks
// ---------------------------------------------------------------------------
describe('AutoUpdater checks', () => {
  it('detects a newer release and exposes notes and asset metadata', async () => {
    const dir = tempDir()
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(releasePayload()))
    const logs: Array<{ message: string; level?: string }> = []
    const changes: UpdateView[] = []
    const now = 1_800_000_000_000
    const updater = createUpdater(dir, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => now,
      log: (message, level) => logs.push({ message, level }),
      onChange: (view) => changes.push(view)
    })

    const view = await updater.check()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(RELEASES_API_URL)
    expect(init.headers.Accept).toBe('application/vnd.github+json')
    expect(init.headers['User-Agent']).toBe('ExboSwitch-Updater/1.0.0')
    expect(init.redirect).toBe('follow')

    expect(view).toMatchObject({
      status: 'available',
      currentVersion: '1.0.0',
      latestVersion: '1.1.0',
      releaseName: 'EXBO Switch 1.1.0 — автообновление',
      releaseUrl: 'https://github.com/Kolaars/exbo-switch/releases/tag/v1.1.0',
      publishedAt: '2026-12-26T12:00:00Z',
      assetName: 'ExboSwitch.exe',
      assetSize: EXE_BYTES.length,
      downloadedBytes: 0,
      totalBytes: EXE_BYTES.length,
      error: '',
      lastCheckedAt: now,
      skipped: false,
      autoCheck: true,
      installSupported: true,
      downloadAvailable: true
    })
    expect(view.notes).toContain('Что нового')
    expect(changes.map((item) => item.status)).toEqual(['checking', 'available'])
    expect(logs).toEqual([{ message: 'Доступно обновление 1.1.0.', level: 'info' }])

    // Same version on GitHub: nothing to install.
    fetchMock.mockResolvedValueOnce(jsonResponse(releasePayload({ tag: 'v1.0.0' })))
    const same = await updater.check()
    expect(same.status).toBe('up-to-date')
    expect(same.latestVersion).toBe('1.0.0')
    expect(same.downloadAvailable).toBe(false)
    expect(same.totalBytes).toBe(0)
  })

  it('marks the release as skipped only for the matching version', async () => {
    const dir = tempDir()
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(releasePayload()))
    const updater = createUpdater(dir, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      skippedVersion: '1.1.0'
    })
    expect((await updater.check()).skipped).toBe(true)
    updater.setSkippedVersion('1.0.5')
    expect(updater.getView().skipped).toBe(false)
    updater.setSkippedVersion('1.1.0')
    expect(updater.getView().skipped).toBe(true)
  })

  it('does not log silent successful checks but always logs available updates', async () => {
    const dir = tempDir()
    const logs: string[] = []
    const fetchMock = vi.fn()
    fetchMock.mockResolvedValueOnce(jsonResponse(releasePayload({ tag: 'v1.0.0' })))
    const updater = createUpdater(dir, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      log: (message) => logs.push(message)
    })
    await updater.check({ silent: true })
    expect(logs).toEqual([])

    const fetchMock2 = vi.fn().mockResolvedValue(jsonResponse(releasePayload()))
    const logs2: string[] = []
    const updater2 = createUpdater(dir, {
      fetchImpl: fetchMock2 as unknown as typeof fetch,
      log: (message) => logs2.push(message)
    })
    await updater2.check({ silent: true })
    expect(logs2).toEqual(['Доступно обновление 1.1.0.'])
  })

  it('maps HTTP and network failures to friendly errors without throwing', async () => {
    const dir = tempDir()

    const rateLimited = createUpdater(dir, {
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({ message: 'rate limit' }, { status: 403 })) as any
    })
    const view403 = await rateLimited.check()
    expect(view403.status).toBe('error')
    expect(view403.error).toContain('временно ограничил')

    const notFound = createUpdater(dir, {
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({}, { status: 404 })) as any
    })
    expect((await notFound.check()).error).toContain('не опубликованы')

    const serverError = createUpdater(dir, {
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({}, { status: 502 })) as any
    })
    expect((await serverError.check()).error).toBe(
      'GitHub вернул ошибку 502 при проверке обновлений.'
    )

    const offline = createUpdater(dir, {
      fetchImpl: vi.fn().mockRejectedValue(new TypeError('fetch failed')) as any
    })
    const offlineView = await offline.check()
    expect(offlineView.status).toBe('error')
    expect(offlineView.error).toBe('Не удалось связаться с GitHub. Проверьте интернет-соединение.')

    const badJson = createUpdater(dir, {
      fetchImpl: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('bad json')
        }
      }) as any
    })
    expect((await badJson.check()).error).toBe(
      'GitHub вернул некорректный ответ при проверке обновлений.'
    )

    const badTag = createUpdater(dir, {
      fetchImpl: vi.fn().mockResolvedValue(jsonResponse({ tag_name: 'nightly' })) as any
    })
    expect((await badTag.check()).error).toBe(
      'В последнем релизе GitHub не указана корректная версия.'
    )
  })

  it('logs manual check failures with warning level', async () => {
    const dir = tempDir()
    const logs: Array<{ message: string; level?: string }> = []
    const updater = createUpdater(dir, {
      fetchImpl: vi.fn().mockRejectedValue(new TypeError('fetch failed')) as any,
      log: (message, level) => logs.push({ message, level })
    })
    await updater.check({ silent: false })
    expect(logs).toHaveLength(1)
    expect(logs[0].level).toBe('warn')
    expect(logs[0].message).toContain('Не удалось проверить обновления')
  })

  it('keeps an available update when a repeated check fails', async () => {
    const dir = tempDir()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload()))
      .mockResolvedValueOnce(jsonResponse({}, { status: 500 }))
    const updater = createUpdater(dir, { fetchImpl: fetchMock as unknown as typeof fetch })
    expect((await updater.check()).status).toBe('available')
    const view = await updater.check()
    expect(view.status).toBe('available')
    expect(view.latestVersion).toBe('1.1.0')
    expect(view.error).toContain('ошибку 500')
  })

  it('shares one in-flight check between concurrent callers', async () => {
    const dir = tempDir()
    const gate = deferred<Response>()
    const fetchMock = vi.fn().mockReturnValue(gate.promise)
    const updater = createUpdater(dir, { fetchImpl: fetchMock as unknown as typeof fetch })
    const first = updater.check()
    const second = updater.check()
    expect(second).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(updater.getView().status).toBe('checking')
    gate.resolve(jsonResponse(releasePayload()))
    const [a, b] = await Promise.all([first, second])
    expect(a.status).toBe('available')
    expect(b.status).toBe('available')
  })

  it('runs periodic checks while auto-check is enabled and stops when disabled or disposed', async () => {
    vi.useFakeTimers()
    const dir = tempDir()
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(releasePayload({ tag: 'v1.0.0' })))
    const updater = createUpdater(dir, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      checkIntervalMs: 5000,
      autoCheck: true
    })
    await updater.check({ silent: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(updater.getView().status).toBe('up-to-date')

    await vi.advanceTimersByTimeAsync(5000)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    updater.setAutoCheck(false)
    await vi.advanceTimersByTimeAsync(20000)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    updater.setAutoCheck(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(fetchMock).toHaveBeenCalledTimes(3)

    updater.dispose()
    await vi.advanceTimersByTimeAsync(20000)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const before = updater.getView()
    await updater.check()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(updater.getView()).toEqual(before)
  })

  it('does not start a timer when auto-check is off', async () => {
    vi.useFakeTimers()
    const dir = tempDir()
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(releasePayload({ tag: 'v1.0.0' })))
    const updater = createUpdater(dir, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      checkIntervalMs: 5000,
      autoCheck: false
    })
    await updater.check({ silent: true })
    await vi.advanceTimersByTimeAsync(20000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

// ---------------------------------------------------------------------------
// Downloading
// ---------------------------------------------------------------------------
describe('AutoUpdater download', () => {
  it('downloads, verifies SHA-256 and exposes ready state with progress', async () => {
    const dir = tempDir()
    const events: Array<{ status: string; downloadedBytes: number }> = []
    const logs: Array<{ message: string; level?: string }> = []
    let clock = 0
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload()))
      .mockResolvedValueOnce(
        binaryResponse(EXE_BYTES, { headers: { 'content-length': String(EXE_BYTES.length) } })
      )
    const updater = createUpdater(dir, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      now: () => (clock += 200),
      onChange: (view) => events.push({ status: view.status, downloadedBytes: view.downloadedBytes }),
      log: (message, level) => logs.push({ message, level })
    })

    // Stale files from previous attempts are cleaned up.
    const workDir = path.join(dir, 'updates')
    writeFile(path.join(workDir, 'ExboSwitch-1.0.0.exe'), 'old')
    writeFile(path.join(workDir, 'ExboSwitch-1.1.0.exe.part'), 'partial')

    expect((await updater.check()).status).toBe('available')
    const view = await updater.download()
    expect(view.status).toBe('ready')
    expect(view.downloadedBytes).toBe(EXE_BYTES.length)
    expect(view.totalBytes).toBe(EXE_BYTES.length)
    expect(view.error).toBe('')

    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe(
      'https://github.com/Kolaars/exbo-switch/releases/download/v1.1.0/ExboSwitch.exe'
    )
    expect(init.headers.Accept).toBe('application/octet-stream')
    expect(init.redirect).toBe('follow')

    const downloaded = path.join(workDir, 'ExboSwitch-1.1.0.exe')
    expect(fs.readFileSync(downloaded).equals(EXE_BYTES)).toBe(true)
    expect(fs.existsSync(`${downloaded}.part`)).toBe(false)
    expect(fs.existsSync(path.join(workDir, 'ExboSwitch-1.0.0.exe'))).toBe(false)

    const statuses = events.map((event) => event.status)
    expect(statuses).toContain('downloading')
    expect(statuses[statuses.length - 1]).toBe('ready')
    expect(events.some((event) => event.status === 'downloading' && event.downloadedBytes > 0)).toBe(
      true
    )
    expect(logs).toEqual([
      { message: 'Доступно обновление 1.1.0.', level: 'info' },
      { message: 'Обновление 1.1.0 загружено и проверено (SHA-256).', level: 'ok' }
    ])

    // A completed download is not re-checked or downloaded again.
    expect((await updater.check()).status).toBe('ready')
    const again = await updater.download()
    expect(again.status).toBe('ready')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('rejects a checksum mismatch and removes the bad file', async () => {
    const dir = tempDir()
    const logs: Array<{ message: string; level?: string }> = []
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload({ digest: `sha256:${'f'.repeat(64)}` })))
      .mockResolvedValueOnce(binaryResponse(EXE_BYTES))
    const updater = createUpdater(dir, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      log: (message, level) => logs.push({ message, level })
    })
    await updater.check()
    await expect(updater.download()).rejects.toThrow('Контрольная сумма скачанного файла не совпала')
    const view = updater.getView()
    expect(view.status).toBe('available')
    expect(view.downloadedBytes).toBe(0)
    expect(view.totalBytes).toBe(EXE_BYTES.length)
    expect(view.error).toContain('Контрольная сумма')
    const workDir = path.join(dir, 'updates')
    expect(fs.readdirSync(workDir).filter((name) => name.endsWith('.exe') || name.endsWith('.part'))).toEqual([])
    expect(logs[logs.length - 1].level).toBe('warn')
  })

  it('rejects files whose size or PE header does not match', async () => {
    const dir = tempDir()
    const shortBytes = EXE_BYTES.subarray(0, EXE_BYTES.length - 4)

    const sizeFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload()))
      .mockResolvedValueOnce(binaryResponse(shortBytes))
    const sizeUpdater = createUpdater(dir, { fetchImpl: sizeFetch as unknown as typeof fetch })
    await sizeUpdater.check()
    await expect(sizeUpdater.download()).rejects.toThrow('Размер скачанного обновления не совпадает')
    expect(sizeUpdater.getView().status).toBe('available')

    const notExe = Buffer.from('PK\u0003\u0004not-a-windows-exe')
    const headerFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload({ bytes: notExe })))
      .mockResolvedValueOnce(binaryResponse(notExe))
    const headerUpdater = createUpdater(dir, { fetchImpl: headerFetch as unknown as typeof fetch })
    await headerUpdater.check()
    expect(headerUpdater.getView().downloadAvailable).toBe(true)
    await expect(headerUpdater.download()).rejects.toThrow('не похож на ExboSwitch.exe')
    expect(headerUpdater.getView().status).toBe('available')
    expect(headerUpdater.getView().error).toContain('не похож')
  })

  it('refuses to download without a verified asset or digest', async () => {
    const dir = tempDir()
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(releasePayload({ digest: '' })))
    const updater = createUpdater(dir, { fetchImpl: fetchMock as unknown as typeof fetch })
    const view = await updater.check()
    expect(view.status).toBe('available')
    expect(view.downloadAvailable).toBe(false)
    await expect(updater.download()).rejects.toThrow('контрольной суммой SHA-256')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(updater.getView().status).toBe('available')
  })

  it('rejects download when no update is available', async () => {
    const dir = tempDir()
    const updater = createUpdater(dir, { fetchImpl: vi.fn() as any })
    await expect(updater.download()).rejects.toThrow('нет доступного обновления')
  })

  it('maps download HTTP failures and cleans up partial files', async () => {
    const dir = tempDir()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload()))
      .mockResolvedValueOnce(binaryResponse(Buffer.from('nope'), { status: 502 }))
    const updater = createUpdater(dir, { fetchImpl: fetchMock as unknown as typeof fetch })
    await updater.check()
    await expect(updater.download()).rejects.toThrow('GitHub вернул ошибку 502 при загрузке обновления')
    expect(updater.getView().status).toBe('available')
    expect(updater.getView().error).toContain('ошибку 502')
    const workDir = path.join(dir, 'updates')
    expect(fs.readdirSync(workDir).filter((name) => name.endsWith('.exe') || name.endsWith('.part'))).toEqual([])

    const notFoundFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload()))
      .mockResolvedValueOnce(binaryResponse(Buffer.from(''), { status: 404 }))
    const notFoundUpdater = createUpdater(dir, { fetchImpl: notFoundFetch as unknown as typeof fetch })
    await notFoundUpdater.check()
    await expect(notFoundUpdater.download()).rejects.toThrow('Файл обновления не найден на GitHub')
  })

  it('maps network failures during download', async () => {
    const dir = tempDir()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload()))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
    const updater = createUpdater(dir, { fetchImpl: fetchMock as unknown as typeof fetch })
    await updater.check()
    await expect(updater.download()).rejects.toThrow(
      'Не удалось скачать обновление с GitHub. Проверьте интернет-соединение.'
    )
    expect(updater.getView().status).toBe('available')
  })

  it('de-duplicates concurrent download calls', async () => {
    const dir = tempDir()
    const gate = deferred<Response>()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload()))
      .mockReturnValueOnce(gate.promise)
    const updater = createUpdater(dir, { fetchImpl: fetchMock as unknown as typeof fetch })
    await updater.check()
    const first = updater.download()
    const second = updater.download()
    expect(second).toBe(first)
    gate.resolve(binaryResponse(EXE_BYTES))
    const [a, b] = await Promise.all([first, second])
    expect(a.status).toBe('ready')
    expect(b.status).toBe('ready')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

// ---------------------------------------------------------------------------
// Installing
// ---------------------------------------------------------------------------
describe('AutoUpdater install', () => {
  async function readyUpdater(
    dir: string,
    options: Partial<AutoUpdaterOptions> = {},
    bytes: Uint8Array = EXE_BYTES
  ): Promise<{ updater: AutoUpdater; fetchMock: ReturnType<typeof vi.fn> }> {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(releasePayload({ bytes })))
      .mockResolvedValueOnce(binaryResponse(bytes))
    const updater = createUpdater(dir, { fetchImpl: fetchMock as unknown as typeof fetch, ...options })
    await updater.check()
    await updater.download()
    return { updater, fetchMock }
  }

  it('spawns a detached PowerShell helper with a generated update script', async () => {
    const dir = tempDir()
    const child = { on: vi.fn(), unref: vi.fn() }
    const spawnMock = vi.fn().mockReturnValue(child)
    const logs: Array<{ message: string; level?: string }> = []
    const { updater } = await readyUpdater(dir, {
      spawnImpl: spawnMock as any,
      log: (message, level) => logs.push({ message, level })
    })

    const view = await updater.install()
    expect(view.status).toBe('installing')
    expect(spawnMock).toHaveBeenCalledTimes(1)
    const [command, args, options] = spawnMock.mock.calls[0]
    expect(command.toLowerCase()).toContain('powershell.exe')
    expect(args).toEqual([
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-WindowStyle',
      'Hidden',
      '-File',
      path.join(dir, 'updates', 'apply-update.ps1')
    ])
    expect(options).toEqual({ detached: true, stdio: 'ignore', windowsHide: true })
    expect(child.unref).toHaveBeenCalledTimes(1)
    expect(child.on).toHaveBeenCalledWith('error', expect.any(Function))

    const scriptPath = path.join(dir, 'updates', 'apply-update.ps1')
    const script = fs.readFileSync(scriptPath, 'utf8')
    expect(script.charCodeAt(0)).toBe(0xfeff)
    expect(script).toContain(`$processId = ${process.pid}`)
    expect(script).toContain(`$source = '${path.join(dir, 'updates', 'ExboSwitch-1.1.0.exe')}'`)
    expect(script).toContain(`$target = '${path.join(dir, 'ExboSwitch.exe')}'`)
    expect(script).toContain("$version = '1.1.0'")
    expect(script).toContain(`$logPath = '${path.join(dir, 'updates', 'update.log')}'`)
    expect(script).toContain('Get-Process -Id $processId')
    expect(script).toContain('Move-Item -LiteralPath $target -Destination $backup -Force')
    expect(script).toContain('Copy-Item -LiteralPath $source -Destination $target -Force')
    expect(script).toContain('Start-Process -FilePath $target')
    expect(script).not.toContain('$pid =')

    expect(logs[logs.length - 1]).toEqual({
      message: 'Установка обновления 1.1.0: лаунчер закроется и перезапустится автоматически.',
      level: 'info'
    })

    // Repeated install calls while installing are idempotent.
    const second = await updater.install()
    expect(second.status).toBe('installing')
    expect(spawnMock).toHaveBeenCalledTimes(1)
  })

  it('requires a downloaded update and a supported portable install', async () => {
    const dir = tempDir()
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(releasePayload()))
    const updater = createUpdater(dir, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      spawnImpl: vi.fn() as any
    })
    await updater.check()
    await expect(updater.install()).rejects.toThrow('Обновление ещё не загружено')

    const unsupported = createUpdater(dir, {
      fetchImpl: vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(releasePayload()))
        .mockResolvedValueOnce(binaryResponse(EXE_BYTES)) as any,
      installSupported: false,
      spawnImpl: vi.fn() as any
    })
    await unsupported.check()
    const ready = await unsupported.download()
    expect(ready.status).toBe('ready')
    expect(ready.installSupported).toBe(false)
    await expect(unsupported.install()).rejects.toThrow('portable-сборки')
    expect(unsupported.getView().status).toBe('ready')
  })

  it('re-verifies the downloaded file before replacing the launcher', async () => {
    const dir = tempDir()
    const spawnMock = vi.fn()
    const { updater } = await readyUpdater(dir, { spawnImpl: spawnMock as any })
    const downloaded = path.join(dir, 'updates', 'ExboSwitch-1.1.0.exe')
    const tampered = Buffer.from(EXE_BYTES)
    tampered[tampered.length - 1] = tampered[tampered.length - 1] ^ 0xff
    fs.writeFileSync(downloaded, tampered)

    await expect(updater.install()).rejects.toThrow('Контрольная сумма файла обновления не совпала')
    expect(spawnMock).not.toHaveBeenCalled()
    expect(fs.existsSync(downloaded)).toBe(false)
    const view = updater.getView()
    expect(view.status).toBe('available')
    expect(view.error).toContain('Контрольная сумма')
    expect(view.downloadedBytes).toBe(0)
  })

  it('restores ready state when spawning PowerShell fails', async () => {
    const dir = tempDir()
    const { updater } = await readyUpdater(dir, {
      spawnImpl: vi.fn(() => {
        throw new Error('spawn ENOENT')
      }) as any
    })
    await expect(updater.install()).rejects.toThrow('Не удалось запустить установку обновления')
    const view = updater.getView()
    expect(view.status).toBe('ready')
    expect(view.error).toContain('spawn ENOENT')
  })
})

// ---------------------------------------------------------------------------
// Helper script & constants
// ---------------------------------------------------------------------------
describe('buildApplyUpdateScript', () => {
  it('escapes single quotes in PowerShell literals', () => {
    const script = buildApplyUpdateScript({
      pid: 4321,
      source: "C:\\Users\\O'Brien\\AppData\\Local\\ExboSwitch\\updates\\ExboSwitch-1.1.0.exe",
      target: "E:\\Games\\O'Brien\\ExboSwitch.exe",
      version: '1.1.0',
      logPath: "C:\\Users\\O'Brien\\AppData\\Local\\ExboSwitch\\updates\\update.log"
    })
    expect(script).toContain("$target = 'E:\\Games\\O''Brien\\ExboSwitch.exe'")
    expect(script).toContain(
      "$source = 'C:\\Users\\O''Brien\\AppData\\Local\\ExboSwitch\\updates\\ExboSwitch-1.1.0.exe'"
    )
    expect(script).toContain('$processId = 4321')
    expect(script).toContain('Start-Sleep -Milliseconds 200')
    expect(script).toContain("$backup = $target + '.old'")
    // Windows PowerShell 5.1 rejects Split-Path -LiteralPath together with -Parent.
    expect(script).not.toContain('Split-Path -LiteralPath')
    expect(script).toContain('[System.IO.Path]::GetDirectoryName($logPath)')
    expect(script).toContain('[System.IO.Path]::GetDirectoryName($target)')
  })

  it('exposes whitelisted external links', () => {
    expect(EXTERNAL_LINKS).toEqual({
      site: 'https://exbo.kolaars.ru/',
      github: 'https://github.com/Kolaars/exbo-switch',
      releases: 'https://github.com/Kolaars/exbo-switch/releases',
      latest: 'https://github.com/Kolaars/exbo-switch/releases/latest',
      issues: 'https://github.com/Kolaars/exbo-switch/issues'
    })
  })

  it('builds an idle empty view with safe defaults', () => {
    expect(emptyUpdateView('1.0.0')).toMatchObject({
      status: 'idle',
      currentVersion: '1.0.0',
      latestVersion: '',
      autoCheck: true,
      installSupported: false,
      downloadAvailable: false
    })
    expect(
      emptyUpdateView('1.0.0', { autoCheck: false, installSupported: true })
    ).toMatchObject({ autoCheck: false, installSupported: true })
  })
})

// Keep the ReleaseInfo type exercised by the tests above.
export type _ReleaseInfo = ReleaseInfo
