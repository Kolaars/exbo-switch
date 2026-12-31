/** Electron security guards: IPC sender checks, navigation limits and permissions. */
import type { BrowserWindow, IpcMainInvokeEvent, Session } from 'electron'
import { shell } from 'electron'

export const ALLOWED_EXTERNAL_HOSTS = new Set([
  'exbo.kolaars.ru',
  'github.com',
  'www.github.com',
  'api.github.com'
])

export function isAllowedExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}

export function trustedWindow(
  mainWindow: BrowserWindow | null,
  event: IpcMainInvokeEvent
): BrowserWindow | null {
  const win = mainWindow
  if (!win || win.isDestroyed()) return null
  if (event.sender !== win.webContents) return null
  if (!event.senderFrame || event.senderFrame !== win.webContents.mainFrame) return null
  return win
}

export function guardNavigation(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })
}

export function denyAllPermissions(session: Session): void {
  session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
  session.setPermissionCheckHandler(() => false)
}
