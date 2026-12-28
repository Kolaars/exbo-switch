/** Electron main entry: window, IPC handlers and controller lifecycle. */
import path from 'node:path'
import { BrowserWindow, Menu, app, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { APP_DISPLAY_NAME } from '../shared/types'
import type {
  AddPasswordInput,
  AddSessionInput,
  AppSnapshot,
  EditProfileInput,
  ExternalLinkKind,
  IpcResult,
  SettingsInput,
  UpdateView
} from '../shared/types'
import { AppController } from './controller'
import type { ControllerDialogs } from './controller'
import { friendlyError } from './errors'
import { configureRuntimePaths, resourcePath } from './paths'
import { resolveInstallTarget } from './updater'

const isDev = !app.isPackaged
let mainWindow: BrowserWindow | null = null
let controller: AppController | null = null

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
  ipcMain.handle(channel, async (_event, ...args: any[]): Promise<IpcResult<T>> => {
    try {
      const value = await fn(...args)
      return { ok: true, value }
    } catch (exc) {
      return { ok: false, error: friendlyError(exc) }
    }
  })
}

function registerIpc(): void {
  const ctrl = (): AppController => {
    if (!controller) throw new Error('Приложение ещё не готово')
    return controller
  }

  handle<AppSnapshot>('api:getSnapshot', () => ctrl().getSnapshot())
  handle<void>('api:selectProfile', (login: string) => ctrl().selectProfile(login))
  handle<void>('api:refreshSelected', () => ctrl().refreshSelected())
  handle<void>('api:refreshProfile', (login: string) => ctrl().refreshProfile(login))
  handle<void>('api:playSelected', () => ctrl().playSelected())
  handle<void>('api:playProfile', (login: string) => ctrl().playProfile(login))
  handle<void>('api:playViaSteam', (login: string) => ctrl().playViaSteam(login))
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
    await shell.openExternal(url)
  })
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
    title: `${APP_DISPLAY_NAME} — STALZONE`,
    backgroundColor: '#0e0f12',
    autoHideMenuBar: true,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  })
  Menu.setApplicationMenu(null)
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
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
