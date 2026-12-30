/** Electron main entry: window, IPC handlers and controller lifecycle. */
import path from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { APP_DISPLAY_NAME } from '../shared/types'
import type {
  AddPasswordInput,
  AddSessionInput,
  AppSnapshot,
  BackgroundSource,
  CustomBackground,
  EditProfileInput,
  ExternalLinkKind,
  IpcResult,
  SaveBackgroundInput,
  SettingsInput,
  UpdateView
} from '../shared/types'
import { AppController } from './controller'
import type { ControllerDialogs } from './controller'
import { readBackgroundSource } from './backgrounds'
import { friendlyError } from './errors'
import { configureRuntimePaths, resourcePath } from './paths'
import { resolveInstallTarget } from './updater'

const isDev = !app.isPackaged
let mainWindow: BrowserWindow | null = null
let controller: AppController | null = null

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'exbo.kolaars.ru',
  'github.com',
  'www.github.com',
  'api.github.com'
])

function isAllowedExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}



function applyRuntimePaths(): void {
  if (isDev) {
    const root = process.cwd()
    configureRuntimePaths({ appDir: root, resourceRoot: root })
  } else {
    // Packaged: bin/ and assets/ live in resources/ next to app.asar. A portable
    // build unpacks itself into a temp folder, so the real launcher directory
    // (where bootstrap.jar may live next to ExboSwitch.exe) comes from
    // PORTABLE_EXECUTABLE_DIR.
    const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'))
    configureRuntimePaths({
      appDir: exeDir,
      resourceRoot: process.resourcesPath
    })
  }
}

function handle<T>(channel: string, fn: (...args: any[]) => T | Promise<T>): void {
  ipcMain.handle(channel, async (event, ...args: any[]): Promise<IpcResult<T>> => {
    if (!trustedWindow(event)) return { ok: false, error: 'Доступ запрещён' }
    try {
      const value = await fn(...args)
      return { ok: true, value }
    } catch (exc) {
      return { ok: false, error: friendlyError(exc) }
    }
  })
}

function trustedWindow(event: IpcMainInvokeEvent): BrowserWindow | null {
  const win = mainWindow
  if (!win || win.isDestroyed()) return null
  if (event.sender !== win.webContents) return null
  if (!event.senderFrame || event.senderFrame !== win.webContents.mainFrame) return null
  return win
}

function registerWindowIpc(): void {
  const windowHandle = <T>(channel: string, fn: (win: BrowserWindow) => T | Promise<T>): void => {
    ipcMain.handle(channel, async (event): Promise<IpcResult<T>> => {
      const win = trustedWindow(event)
      if (!win) return { ok: false, error: 'Доступ запрещён' }
      try {
        const value = await fn(win)
        return { ok: true, value }
      } catch (exc) {
        return { ok: false, error: friendlyError(exc) }
      }
    })
  }

  windowHandle<void>('window:minimize', (win) => {
    win.minimize()
  })
  windowHandle<boolean>('window:toggleMaximize', (win) => {
    const next = !win.isMaximized()
    if (next) win.maximize()
    else win.unmaximize()
    return next
  })
  windowHandle<void>('window:close', (win) => {
    win.close()
  })
  windowHandle<boolean>('window:isMaximized', (win) => win.isMaximized())
}

function registerIpc(): void {
  const ctrl = (): AppController => {
    if (!controller) throw new Error('Приложение ещё не готово')
    return controller
  }

  registerWindowIpc()

  handle<AppSnapshot>('api:getSnapshot', () => ctrl().getSnapshot())
  handle<void>('api:selectProfile', (login: string) => ctrl().selectProfile(login))
  handle<void>('api:refreshSelected', () => ctrl().refreshSelected())
  handle<void>('api:refreshProfile', (login: string) => ctrl().refreshProfile(login))
  handle<void>('api:playSelected', () => ctrl().playSelected())
  handle<void>('api:playProfile', (login: string) => ctrl().playProfile(login))
  handle<void>('api:playViaSteam', (login: string) => ctrl().playViaSteam(login))
  handle<void>('api:playSteamAccount', (steamid: string) => ctrl().playSteamAccount(steamid))
  handle<void>('api:stopGame', () => ctrl().stopGame())
  handle<void>('api:importCurrentAccount', () => ctrl().importCurrentAccount())
  handle<void>('api:clearLog', () => ctrl().clearLog())

  handle('api:getCurrentExboInfo', () => ctrl().getCurrentExboInfo())
  handle<void>('api:addAccountWithPassword', (input: AddPasswordInput) =>
    ctrl().addAccountWithPassword(input)
  )
  handle<void>('api:addAccountWithSession', (input: AddSessionInput) =>
    ctrl().addAccountWithSession(input)
  )
  handle<void>('api:addCurrentAccount', (steamId?: string) => ctrl().addCurrentAccount(steamId))
  handle<void>('api:editProfile', (input: EditProfileInput) => ctrl().editProfile(input))
  handle<boolean>('api:removeProfile', (login: string) => ctrl().removeProfile(login))

  handle('api:getSteamChoices', (profileLogin?: string) => ctrl().getSteamChoices(profileLogin))
  handle('api:getSteamDialogState', () => ctrl().getSteamDialogState())
  handle<void>('api:steamSwitch', (steamid: string) => ctrl().steamSwitch(steamid))
  handle<void>('api:steamPrepareLogin', () => ctrl().steamPrepareLogin())
  handle<void>('api:steamOpenMain', () => ctrl().steamOpenMain())
  handle('api:steamLink', (login: string, steamid: string | null) => ctrl().steamLink(login, steamid))

  handle<void>('api:saveSettings', (input: SettingsInput) => ctrl().saveSettings(input))
  handle<string | null>('api:pickDirectory', async (title: string, initial: string) => {
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title,
      defaultPath: initial || undefined,
      properties: ['openDirectory']
    })
    if (result.canceled || !result.filePaths.length) return null
    return result.filePaths[0]
  })
  handle<BackgroundSource | null>('api:pickBackgroundImage', async () => {
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Выберите изображение для фона',
      properties: ['openFile'],
      filters: [
        { name: 'Изображения', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] },
        { name: 'Все файлы', extensions: ['*'] }
      ]
    })
    if (result.canceled || !result.filePaths.length) return null
    return readBackgroundSource(result.filePaths[0])
  })
  handle<CustomBackground[]>('api:saveBackground', (input: SaveBackgroundInput) =>
    ctrl().saveBackground(input)
  )
  handle<CustomBackground[]>('api:deleteBackground', (id: string) => ctrl().deleteBackground(id))
  handle<Uint8Array>('api:getBackgroundImage', (id: string) => ctrl().getBackgroundImage(id))
  handle<string | null>('api:detectGameFolder', () => ctrl().detectGameFolder())
  handle('api:recomputeHwid', () => ctrl().recomputeHwid())
  handle('api:refreshEmission', () => ctrl().refreshEmission())
  handle('api:refreshStorm', () => ctrl().refreshStorm())
  handle('api:getStalzoneCharacters', () => ctrl().getStalzoneCharacters())
  handle('api:getStalzoneProfile', (query: string) => ctrl().getStalzoneProfile(query))

  handle<UpdateView>('api:checkForUpdates', () => ctrl().checkForUpdates())
  handle<UpdateView>('api:downloadUpdate', () => ctrl().downloadUpdate())
  handle<void>('api:installUpdate', async () => {
    await ctrl().installUpdate()
    // Let the IPC reply reach the renderer before the helper replaces the exe.
    setTimeout(() => app.quit(), 250)
  })
  handle<UpdateView>('api:skipUpdate', () => ctrl().skipUpdate())
  handle<void>('api:openLink', async (kind: ExternalLinkKind) => {
    const url = ctrl().externalUrl(kind)
    if (!/^https:\/\//i.test(url)) throw new Error('Недопустимая ссылка.')
    await shell.openExternal(url)
  })

  handle('rewards:getState', () => ctrl().getRewardsState())
  handle('rewards:sync', () => ctrl().rewardsSync())
  handle('rewards:claim', (day: number) => ctrl().rewardsClaim(day))
  handle('rewards:apply', (rewardId: string) => ctrl().rewardsApply(rewardId))
}

function createDialogs(): ControllerDialogs {
  const parent = (): BrowserWindow | undefined => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined)
  return {
    async confirm(title, message) {
      const result = await dialog.showMessageBox(parent()!, {
        type: 'question',
        title: APP_DISPLAY_NAME,
        message,
        buttons: ['Да', 'Нет'],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      })
      return result.response === 0
    },
    async info(title, message) {
      await dialog.showMessageBox(parent()!, {
        type: 'info',
        title: APP_DISPLAY_NAME,
        message,
        buttons: ['ОК'],
        noLink: true
      })
    },
    async error(title, message) {
      await dialog.showMessageBox(parent()!, {
        type: 'error',
        title: APP_DISPLAY_NAME,
        message,
        buttons: ['ОК'],
        noLink: true
      })
    }
  }
}

function createWindow(): void {
  nativeTheme.themeSource = 'dark'
  const iconPath = resourcePath(path.join('assets', 'icon.ico'))
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    frame: false,
    title: `${APP_DISPLAY_NAME} — STALZONE`,
    backgroundColor: '#0e0f12',
    autoHideMenuBar: true,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })
  Menu.setApplicationMenu(null)
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })
  const sendMaximized = (win: BrowserWindow, value: boolean): void => {
    if (!win.isDestroyed()) win.webContents.send('window:maximized-changed', value)
  }
  mainWindow.on('maximize', () => {
    if (mainWindow) sendMaximized(mainWindow, true)
  })
  mainWindow.on('unmaximize', () => {
    if (mainWindow) sendMaximized(mainWindow, false)
  })
  mainWindow.on('focus', () => {
    void controller?.refreshSteamState()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    if (input.key === 'F5') {
      // Block Chromium's page reload and route F5 through the app shortcut.
      event.preventDefault()
      mainWindow?.webContents.send('shortcut', 'refresh')
    }
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    applyRuntimePaths()
    registerIpc()
    createWindow()
    controller = new AppController(createDialogs(), {
      updateTarget: resolveInstallTarget(process.env, app.isPackaged)
    })
    controller.setOnChange((snapshot) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('state:changed', snapshot)
      }
    })
    controller.start()
  })

  app.on('before-quit', () => {
    controller?.dispose()
  })

  app.on('window-all-closed', () => {
    controller?.dispose()
    app.quit()
  })
}
