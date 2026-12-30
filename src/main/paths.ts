/** Application paths and resource resolution. */
import os from 'node:os'
import path from 'node:path'
import { APP_NAME } from '../shared/types'

export interface RuntimePaths {
  dataDir: string
  profilesFile: string
  rewardsFile: string
  stalzoneTokenFile: string
  configFile: string
  logFile: string
  backgroundsDir: string
  resourceRoot: string
  appDir: string
}

interface PathOverrides {
  resourceRoot?: string
  appDir?: string
}

let overrides: PathOverrides = {}

/** Called by Electron main once app paths are known (and by tests if needed). */
export function configureRuntimePaths(next: PathOverrides): void {
  overrides = { ...overrides, ...next }
}

export function resetRuntimePaths(): void {
  overrides = {}
}

export function dataDir(): string {
  const override = process.env.EXBOSWITCH_HOME
  if (override && override.trim()) {
    return path.resolve(override.trim())
  }
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  return path.join(local, APP_NAME)
}

export function resourceRoot(): string {
  return overrides.resourceRoot || process.env.EXBOSWITCH_RESOURCE_ROOT || process.cwd()
}

export function appDir(): string {
  return overrides.appDir || process.env.EXBOSWITCH_APP_DIR || resourceRoot()
}

export function resourcePath(rel: string): string {
  return path.join(resourceRoot(), rel)
}

export function getRuntimePaths(): RuntimePaths {
  const dir = dataDir()
  return {
    dataDir: dir,
    profilesFile: path.join(dir, 'profiles.dat'),
    rewardsFile: path.join(dir, 'rewards.dat'),
    stalzoneTokenFile: path.join(dir, 'stalzone.dat'),
    configFile: path.join(dir, 'config.json'),
    logFile: path.join(dir, 'launcher.log'),
    backgroundsDir: path.join(dir, 'backgrounds'),
    resourceRoot: resourceRoot(),
    appDir: appDir()
  }
}

export function ensureDataDir(): string {
  const dir = dataDir()
  // Lazy mkdir so importing the module has no side effects.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('node:fs').mkdirSync(dir, { recursive: true })
  } catch {
    // Ignore; the stores surface a meaningful error on save.
  }
  return dir
}
