/** Preload: exposes the typed `window.exboswitch` API over IPC. */
import { contextBridge, ipcRenderer } from 'electron'
import type {
  AddPasswordInput,
  AddSessionInput,
  AppSnapshot,
  BackgroundSource,
  CustomBackground,
  EditProfileInput,
  ExboSwitchApi,
  ExternalLinkKind,
  IpcResult,
  RewardsState,
  SaveBackgroundInput,
  SettingsInput,
  ShortcutName,
  UpdateView
} from '../shared/types'

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>
  if (result && result.ok) return result.value
  throw new Error(result && !result.ok ? result.error : 'Неизвестная ошибка')
}

const api: ExboSwitchApi = {
  getSnapshot: () => invoke<AppSnapshot>('api:getSnapshot'),
  onState: (callback) => {
    const listener = (_event: unknown, snapshot: AppSnapshot): void => callback(snapshot)
    ipcRenderer.on('state:changed', listener)
    return () => {
      ipcRenderer.removeListener('state:changed', listener)
    }
  },
  onShortcut: (callback) => {
    const listener = (_event: unknown, name: ShortcutName): void => callback(name)
    ipcRenderer.on('shortcut', listener)
    return () => {
      ipcRenderer.removeListener('shortcut', listener)
    }
  },

  windowMinimize: () => invoke<void>('window:minimize'),
  windowToggleMaximize: () => invoke<boolean>('window:toggleMaximize'),
  windowClose: () => invoke<void>('window:close'),
  isWindowMaximized: () => invoke<boolean>('window:isMaximized'),
  onWindowMaximized: (callback) => {
    const listener = (_event: unknown, maximized: boolean): void => callback(Boolean(maximized))
    ipcRenderer.on('window:maximized-changed', listener)
    return () => {
      ipcRenderer.removeListener('window:maximized-changed', listener)
    }
  },

  selectProfile: (login) => invoke<void>('api:selectProfile', login),
  refreshSelected: () => invoke<void>('api:refreshSelected'),
  refreshProfile: (login) => invoke<void>('api:refreshProfile', login),
  playSelected: () => invoke<void>('api:playSelected'),
  playProfile: (login) => invoke<void>('api:playProfile', login),
  playViaSteam: (login) => invoke<void>('api:playViaSteam', login),
  playSteamAccount: (steamid) => invoke<void>('api:playSteamAccount', steamid),
  stopGame: () => invoke<void>('api:stopGame'),
  importCurrentAccount: () => invoke<void>('api:importCurrentAccount'),
  clearLog: () => invoke<void>('api:clearLog'),

  getCurrentExboInfo: () => invoke('api:getCurrentExboInfo'),
  addAccountWithPassword: (input: AddPasswordInput) => invoke<void>('api:addAccountWithPassword', input),
  addAccountWithSession: (input: AddSessionInput) => invoke<void>('api:addAccountWithSession', input),
  addCurrentAccount: (steamId?: string) => invoke<void>('api:addCurrentAccount', steamId),
  editProfile: (input: EditProfileInput) => invoke<void>('api:editProfile', input),
  removeProfile: (login: string) => invoke<boolean>('api:removeProfile', login),

  getSteamChoices: (profileLogin?: string) => invoke('api:getSteamChoices', profileLogin),
  getSteamDialogState: () => invoke('api:getSteamDialogState'),
  steamSwitch: (steamid: string) => invoke<void>('api:steamSwitch', steamid),
  steamPrepareLogin: () => invoke<void>('api:steamPrepareLogin'),
  steamOpenMain: () => invoke<void>('api:steamOpenMain'),
  steamLink: (login: string, steamid: string | null) => invoke('api:steamLink', login, steamid),

  saveSettings: (input: SettingsInput) => invoke<void>('api:saveSettings', input),
  pickDirectory: (title: string, initial: string) => invoke<string | null>('api:pickDirectory', title, initial),
  pickBackgroundImage: () => invoke<BackgroundSource | null>('api:pickBackgroundImage'),
  saveBackground: (input: SaveBackgroundInput) =>
    invoke<CustomBackground[]>('api:saveBackground', input),
  deleteBackground: (id: string) => invoke<CustomBackground[]>('api:deleteBackground', id),
  getBackgroundImage: (id: string) => invoke<Uint8Array>('api:getBackgroundImage', id),
  detectGameFolder: () => invoke<string | null>('api:detectGameFolder'),
  recomputeHwid: () => invoke('api:recomputeHwid'),
  refreshEmission: () => invoke('api:refreshEmission'),
  refreshStorm: () => invoke('api:refreshStorm'),
  getStalzoneCharacters: () => invoke('api:getStalzoneCharacters'),
  getStalzoneProfile: (query: string) => invoke('api:getStalzoneProfile', query),

  checkForUpdates: () => invoke<UpdateView>('api:checkForUpdates'),
  downloadUpdate: () => invoke<UpdateView>('api:downloadUpdate'),
  installUpdate: () => invoke<void>('api:installUpdate'),
  skipUpdate: () => invoke<UpdateView>('api:skipUpdate'),
  openLink: (kind: ExternalLinkKind) => invoke<void>('api:openLink', kind),

  rewardsGetState: () => invoke<RewardsState>('rewards:getState'),
  rewardsSync: () => invoke<RewardsState>('rewards:sync'),
  rewardsClaim: (day: number) => invoke<RewardsState>('rewards:claim', day),
  rewardsApply: (rewardId: string) => invoke<RewardsState>('rewards:apply', rewardId),
  rewardsLinkSteam: () => invoke<RewardsState>('rewards:linkSteam')
}

contextBridge.exposeInMainWorld('exboswitch', api)
