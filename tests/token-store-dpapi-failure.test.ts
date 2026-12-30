import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  protect: vi.fn((data: Uint8Array) => Buffer.from(data)),
  unprotect: vi.fn((data: Uint8Array) => Buffer.from(data))
}))

vi.mock('../src/main/dpapi', () => ({
  protect: (...args: any[]) => m.protect(...(args as [Uint8Array])),
  unprotect: (...args: any[]) => m.unprotect(...(args as [Uint8Array]))
}))

import { StalzoneTokenStore } from '../src/main/token-store'
import { DpapiError } from '../src/main/errors'
import { makeTempDir, removeDir } from './helpers'

describe('StalzoneTokenStore DPAPI failures', () => {
  it('throws and writes nothing when DPAPI protection fails', () => {
    const dir = makeTempDir('exboswitch-token-fail-')
    try {
      const file = path.join(dir, 'stalzone.dat')
      const store = new StalzoneTokenStore(file)
      m.protect.mockImplementationOnce(() => {
        throw new DpapiError('CryptProtectData failed')
      })
      expect(() => store.set('secret-token')).toThrow('CryptProtectData failed')
      expect(fs.existsSync(file)).toBe(false)
      expect(store.has()).toBe(false)
    } finally {
      removeDir(dir)
    }
  })

  it('rejects the write when the protected copy fails round-trip verification', () => {
    const dir = makeTempDir('exboswitch-token-fail-')
    try {
      const file = path.join(dir, 'stalzone.dat')
      const store = new StalzoneTokenStore(file)
      m.unprotect.mockImplementationOnce(() => {
        throw new DpapiError('CryptUnprotectData failed')
      })
      expect(() => store.set('secret-token')).toThrow(
        'Не удалось проверить защищённое хранилище токена'
      )
      expect(fs.existsSync(file)).toBe(false)
      expect(fs.existsSync(`${file}.tmp`)).toBe(false)
      expect(store.has()).toBe(false)
    } finally {
      removeDir(dir)
    }
  })
})
