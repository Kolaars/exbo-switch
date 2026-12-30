import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_TOKEN_LENGTH, StalzoneTokenStore } from '../src/main/token-store'
import { makeTempDir, removeDir } from './helpers'

describe('StalzoneTokenStore (DPAPI)', () => {
  it('round-trips the token encrypted and clears it', () => {
    const dir = makeTempDir('exboswitch-token-')
    try {
      const file = path.join(dir, 'stalzone.dat')
      const store = new StalzoneTokenStore(file)
      expect(store.has()).toBe(false)
      expect(store.get()).toBe('')
      store.set('  secret-token  ')
      const raw = fs.readFileSync(file).toString('utf8')
      expect(raw).not.toContain('secret-token')
      expect(new StalzoneTokenStore(file).get()).toBe('secret-token')
      store.clear()
      expect(store.has()).toBe(false)
      expect(fs.existsSync(file)).toBe(false)
    } finally {
      removeDir(dir)
    }
  })

  it('rejects empty and oversized tokens', () => {
    const dir = makeTempDir('exboswitch-token-')
    try {
      const store = new StalzoneTokenStore(path.join(dir, 'stalzone.dat'))
      expect(() => store.set('   ')).toThrow('Пустой токен')
      expect(() => store.set('a'.repeat(MAX_TOKEN_LENGTH + 1))).toThrow('слишком длинный')
      expect(store.has()).toBe(false)
    } finally {
      removeDir(dir)
    }
  })

  it('reports and backs up a corrupted protected store', () => {
    const dir = makeTempDir('exboswitch-token-')
    try {
      const file = path.join(dir, 'stalzone.dat')
      fs.writeFileSync(file, 'not-a-dpapi-blob')
      const store = new StalzoneTokenStore(file)
      expect(store.has()).toBe(false)
      expect(store.loadError).toContain('Не удалось прочитать защищённое хранилище токена')
      expect(fs.existsSync(`${file}.bad`)).toBe(true)
    } finally {
      removeDir(dir)
    }
  })

  it('keeps the previous store when a new write fails verification', () => {
    const dir = makeTempDir('exboswitch-token-')
    try {
      const file = path.join(dir, 'stalzone.dat')
      const store = new StalzoneTokenStore(file)
      store.set('old-token')
      const bytes = fs.readFileSync(file)
      expect(() => store.set('a'.repeat(MAX_TOKEN_LENGTH + 5))).toThrow()
      expect(fs.readFileSync(file).equals(bytes)).toBe(true)
      expect(new StalzoneTokenStore(file).get()).toBe('old-token')
    } finally {
      removeDir(dir)
    }
  })
})
