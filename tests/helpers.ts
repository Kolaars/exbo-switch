/** Shared helpers for the Vitest suite (all filesystem state stays in temp dirs). */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Config, Profile } from '../src/shared/types'
import { newProfile } from '../src/main/store'

export function makeTempDir(prefix = 'exboswitch-test-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

export function writeFile(filePath: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content)
}

export function removeDir(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch {
    // best-effort cleanup
  }
}

export interface FakeGameOptions {
  windowed?: boolean
  patchAssets?: boolean
  layout?: 'bin_ru' | 'bin_global'
}

/** Create a minimal STALZONE installation tree for detection / launch-arg tests. */
export function makeFakeGame(root: string, options: FakeGameOptions = {}): string {
  const layout = options.layout ?? 'bin_ru'
  const base = path.join(root, layout)
  const arch = path.join(base, 'win64')
  const javaBin = path.join(arch, 'java', 'bin')
  writeFile(path.join(javaBin, 'ExensLauncher.exe'), 'fake-exens')
  writeFile(path.join(javaBin, 'stalzone.exe'), 'fake-console')
  if (options.windowed !== false) writeFile(path.join(javaBin, 'stalzonew.exe'), 'fake-windowed')
  writeFile(path.join(base, 'classes.jar'), 'fake-classes')
  writeFile(path.join(base, 'libs.jar'), 'fake-libs')
  if (options.patchAssets !== false) {
    writeFile(path.join(base, 'patchassets', 'marker.txt'), 'patch')
  }
  writeFile(path.join(root, 'assets', 'marker.txt'), 'assets')
  return root
}

export const VALID_HWID = 'a'.repeat(80)

export function makeConfig(home: string, overrides: Partial<Config> = {}): Config {
  return {
    game_root: path.join(home, 'game'),
    launcher_root: path.join(home, 'launcher'),
    endpoint: 'https://launcher.stalcraft.net',
    memory_mb: 3072,
    hwid: VALID_HWID,
    install_id: 'test-install-id',
    server_id: 'stalcraft',
    close_running_on_switch: true,
    allow_multiple_instances: false,
    auto_refresh_on_start: false,
    confirm_before_close: false,
    auto_switch_steam: false,
    theme: 'dark',
    background: 'theme',
    custom_backgrounds: [],
    bg_dim: 0,
    bg_blur: 0,
    bg_muted: false,
    glass_panels: false,
    snow_effect: '',
    last_profile: '',
    first_run_done: true,
    stalzone_token: '',
    emission_region: 'ru',
    emission_enabled: false,
    emission_notify: false,
    storm_region: 'ru',
    storm_enabled: false,
    storm_notify: false,
    auto_check_updates: true,
    skipped_update_version: '',
    ...overrides
  }
}

export function makeProfile(login: string, overrides: Partial<Profile> = {}): Profile {
  return newProfile({
    login,
    session: `${login}-session`,
    display_login: login,
    ...overrides
  })
}

/** Shape a minimal Response-like object for fetch mocks. */
export function jsonResponse(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {}
): Response {
  const status = init.status ?? 200
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const headers = new Headers(init.headers ?? {})
  return {
    status,
    ok: status >= 200 && status < 300,
    headers,
    text: async () => text,
    json: async () => JSON.parse(text)
  } as unknown as Response
}
