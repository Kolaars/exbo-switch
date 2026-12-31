import { describe, expect, it } from 'vitest'
import { startSteamLinkLoopback } from '../src/main/steam-link'

const CODE = 'a'.repeat(64)

describe('Steam link loopback server', () => {
  it('accepts a one-time callback only on 127.0.0.1', async () => {
    const loopback = await startSteamLinkLoopback({ timeoutMs: 5000 })
    try {
      expect(loopback.callbackUrl).toMatch(
        /^http:\/\/127\.0\.0\.1:\d+\/steam\/callback$/
      )
      const base = new URL(loopback.callbackUrl)
      const wrongPath = await fetch(`http://127.0.0.1:${base.port}/other`)
      expect(wrongPath.status).toBe(404)
      const wrongMethod = await fetch(loopback.callbackUrl, { method: 'POST' })
      expect(wrongMethod.status).toBe(405)
      const badCode = await fetch(`${loopback.callbackUrl}?code=bad`)
      expect(badCode.status).toBe(400)

      const waited = loopback.waitForCode()
      const ok = await fetch(
        `${loopback.callbackUrl}?code=${CODE.toUpperCase()}&state=${'b'.repeat(64)}`
      )
      expect(ok.status).toBe(200)
      expect(await ok.text()).toContain('Steam привязан')
      await expect(waited).resolves.toBe(CODE)

      const replay = await fetch(`${loopback.callbackUrl}?code=${CODE}`)
      expect(replay.status).toBe(410)
    } finally {
      loopback.close()
    }
  })

  it('maps provider errors to a Russian message and rejects the wait', async () => {
    const loopback = await startSteamLinkLoopback({ timeoutMs: 5000 })
    try {
      const waited = loopback.waitForCode()
      const expectation = expect(waited).rejects.toThrow('Вход в Steam отменён')
      const res = await fetch(`${loopback.callbackUrl}?error=cancelled`)
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('Вход в Steam отменён')
      await expectation
    } finally {
      loopback.close()
    }
  })

  it('times out and cancels pending waits', async () => {
    const timedOut = await startSteamLinkLoopback({ timeoutMs: 20 })
    const timedOutWait = timedOut.waitForCode()
    const timedOutExpectation = expect(timedOutWait).rejects.toThrow('Время ожидания')
    await timedOutExpectation
    timedOut.close()

    const cancelled = await startSteamLinkLoopback({ timeoutMs: 5000 })
    const cancelledWait = cancelled.waitForCode()
    const cancelledExpectation = expect(cancelledWait).rejects.toThrow('отменена')
    cancelled.close()
    await cancelledExpectation
  })
})
