import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  openExternal: vi.fn(async (_url: string) => undefined)
}))

vi.mock('electron', () => ({
  shell: { openExternal: m.openExternal }
}))

import {
  denyAllPermissions,
  guardNavigation,
  isAllowedExternalUrl,
  trustedWindow
} from '../src/main/security'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function makeWebContents() {
  const handlers: Record<string, (event: any, ...args: any[]) => void> = {}
  let openHandler: ((details: { url: string }) => { action: string }) | null = null
  const mainFrame = { url: 'file:///renderer/index.html' }
  type PermissionRequestHandler = (
    wc: any,
    permission: string,
    cb: (allow: boolean) => void
  ) => void
  type PermissionCheckHandler = (wc: any, permission: string, origin: string) => boolean
  interface FakeSession {
    requestHandler: PermissionRequestHandler | null
    checkHandler: PermissionCheckHandler | null
    setPermissionRequestHandler(fn: PermissionRequestHandler | null): void
    setPermissionCheckHandler(fn: PermissionCheckHandler | null): void
  }
  const session: FakeSession = {
    requestHandler: null,
    checkHandler: null,
    setPermissionRequestHandler(fn) {
      session.requestHandler = fn
    },
    setPermissionCheckHandler(fn) {
      session.checkHandler = fn
    }
  }
  const webContents: any = {
    mainFrame,
    session,
    on: vi.fn((event: string, fn: (event: any, ...args: any[]) => void) => {
      handlers[event] = fn
      return webContents
    }),
    setWindowOpenHandler: vi.fn((fn: (details: { url: string }) => { action: string }) => {
      openHandler = fn
    }),
    send: vi.fn()
  }
  return {
    webContents,
    handlers,
    session,
    mainFrame,
    getOpenHandler: () => openHandler
  }
}

function makeWindow() {
  const wc = makeWebContents()
  const win: any = {
    webContents: wc.webContents,
    isDestroyed: vi.fn(() => false)
  }
  return { win, ...wc }
}

function fakeEvent(overrides: Record<string, unknown> = {}): any {
  return {
    sender: null,
    senderFrame: null,
    ...overrides
  }
}

beforeEach(() => {
  m.openExternal.mockClear()
})

describe('trustedWindow', () => {
  it('accepts IPC only from the main window and its main frame', () => {
    const { win, webContents, mainFrame } = makeWindow()
    expect(
      trustedWindow(win, fakeEvent({ sender: webContents, senderFrame: mainFrame }))
    ).toBe(win)
  })

  it('rejects foreign senders, subframes, missing windows and destroyed windows', () => {
    const { win, webContents, mainFrame } = makeWindow()
    const otherWindow = makeWindow()
    expect(
      trustedWindow(win, fakeEvent({ sender: otherWindow.webContents, senderFrame: mainFrame }))
    ).toBeNull()
    expect(
      trustedWindow(win, fakeEvent({ sender: webContents, senderFrame: otherWindow.mainFrame }))
    ).toBeNull()
    expect(
      trustedWindow(win, fakeEvent({ sender: webContents, senderFrame: null }))
    ).toBeNull()
    expect(
      trustedWindow(win, fakeEvent({ sender: webContents, senderFrame: undefined }))
    ).toBeNull()
    expect(trustedWindow(null, fakeEvent({ sender: webContents, senderFrame: mainFrame }))).toBeNull()
    win.isDestroyed.mockReturnValue(true)
    expect(
      trustedWindow(win, fakeEvent({ sender: webContents, senderFrame: mainFrame }))
    ).toBeNull()
  })
})

describe('navigation guards', () => {
  it('allows only official HTTPS external hosts', () => {
    expect(isAllowedExternalUrl('https://exbo.kolaars.ru/')).toBe(true)
    expect(isAllowedExternalUrl('https://github.com/Kolaars/exbo-switch')).toBe(true)
    expect(isAllowedExternalUrl('https://api.github.com/repos')).toBe(true)
    expect(isAllowedExternalUrl('http://github.com/Kolaars/exbo-switch')).toBe(false)
    expect(isAllowedExternalUrl('https://evil.example/')).toBe(false)
    expect(isAllowedExternalUrl('https://github.com.evil.example/')).toBe(false)
    expect(isAllowedExternalUrl('not a url')).toBe(false)
  })

  it('denies window.open and opens only allowlisted URLs externally', () => {
    const { win, getOpenHandler } = makeWindow()
    guardNavigation(win)
    const handler = getOpenHandler()
    expect(handler).not.toBeNull()
    expect(handler!({ url: 'https://exbo.kolaars.ru/' })).toEqual({ action: 'deny' })
    expect(m.openExternal).toHaveBeenCalledTimes(1)
    expect(m.openExternal).toHaveBeenCalledWith('https://exbo.kolaars.ru/')

    m.openExternal.mockClear()
    expect(handler!({ url: 'https://evil.example/' })).toEqual({ action: 'deny' })
    expect(handler!({ url: 'http://github.com/' })).toEqual({ action: 'deny' })
    expect(m.openExternal).not.toHaveBeenCalled()
  })

  it('blocks every in-window navigation', () => {
    const { win, handlers } = makeWindow()
    guardNavigation(win)
    const preventDefault = vi.fn()
    handlers['will-navigate']({ preventDefault })
    expect(preventDefault).toHaveBeenCalledTimes(1)
  })
})

describe('permission handlers', () => {
  it('denies every permission request and permission check', () => {
    const { win, session } = makeWindow()
    denyAllPermissions(win.webContents.session)
    expect(session.requestHandler).not.toBeNull()
    expect(session.checkHandler).not.toBeNull()
    const callback = vi.fn()
    session.requestHandler!({}, 'media', callback)
    expect(callback).toHaveBeenCalledWith(false)
    session.requestHandler!({}, 'notifications', callback)
    expect(callback).toHaveBeenLastCalledWith(false)
    expect(session.checkHandler!({}, 'media', 'https://example.test')).toBe(false)
    expect(session.checkHandler!({}, 'geolocation', 'file://')).toBe(false)
  })
})

describe('renderer CSP', () => {
  it('keeps the production CSP strict and dev-only relaxations in Vite config', () => {
    const html = fs.readFileSync(path.join(root, 'src', 'renderer', 'index.html'), 'utf8')
    const meta = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)
    expect(meta).not.toBeNull()
    const csp = meta![1]
    expect(csp).toContain("script-src 'self';")
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'")
    expect(csp).toContain("connect-src 'self'")
    expect(csp).not.toContain('localhost')
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/)

    const config = fs.readFileSync(path.join(root, 'electron.vite.config.ts'), 'utf8')
    expect(config).toContain("apply: 'serve'")
    expect(config).toContain("script-src 'self' 'unsafe-inline'")
    expect(config).toContain('ws: http://localhost:*')
  })
})
