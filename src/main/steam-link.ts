/** Local loopback HTTP server that receives the one-time Steam link code. */
import http from 'node:http'

const CALLBACK_PATH = '/steam/callback'
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000
const CODE_PATTERN = /^[a-f0-9]{64}$/i

const CALLBACK_ERRORS: Record<string, string> = {
  cancelled: 'Вход в Steam отменён. Попробуйте ещё раз.',
  steam_unavailable: 'Не удалось проверить ответ Steam. Попробуйте ещё раз.',
  verification_failed: 'Steam не подтвердил вход. Попробуйте ещё раз.',
  already_used: 'Эта привязка Steam уже использована. Начните заново.'
}

export interface SteamLinkLoopback {
  callbackUrl: string
  waitForCode(): Promise<string>
  close(): void
}

function page(title: string, message: string): string {
  const safeTitle = title.replace(/[<>&]/g, '')
  const safeMessage = message.replace(/[<>&]/g, '')
  return (
    '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${safeTitle}</title></head><body style="font-family:system-ui,sans-serif;padding:32px;background:#111827;color:#e5e7eb">` +
    `<h1 style="font-size:20px">${safeTitle}</h1><p>${safeMessage}</p></body></html>`
  )
}

function sendPage(
  res: http.ServerResponse,
  status: number,
  title: string,
  message: string
): void {
  const body = page(title, message)
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    connection: 'close',
    'content-length': String(Buffer.byteLength(body))
  })
  res.end(body)
}

function callbackErrorMessage(code: string): string {
  return CALLBACK_ERRORS[code] || 'Не удалось привязать Steam. Попробуйте ещё раз.'
}

export function startSteamLinkLoopback(
  options: { timeoutMs?: number } = {}
): Promise<SteamLinkLoopback> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  return new Promise((resolve, reject) => {
    let ready = false
    let finished = false
    let timer: NodeJS.Timeout | null = null
    let resolveCode: ((code: string) => void) | null = null
    let rejectCode: ((error: Error) => void) | null = null
    const codePromise = new Promise<string>((resolveValue, rejectValue) => {
      resolveCode = resolveValue
      rejectCode = rejectValue
    })
    codePromise.catch(() => undefined)

    const finishWithError = (message: string): void => {
      if (finished) return
      finished = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      const rejectFn = rejectCode
      resolveCode = null
      rejectCode = null
      rejectFn?.(new Error(message))
    }

    const finishWithCode = (code: string): void => {
      if (finished) return
      finished = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      const resolveFn = resolveCode
      resolveCode = null
      rejectCode = null
      resolveFn?.(code)
    }

    const server = http.createServer((req, res) => {
      if (req.method !== 'GET') {
        sendPage(res, 405, 'ExboSwitch', 'Метод не поддерживается.')
        return
      }
      let url: URL
      try {
        url = new URL(req.url || '/', 'http://127.0.0.1')
      } catch {
        sendPage(res, 400, 'ExboSwitch', 'Некорректный запрос.')
        return
      }
      if (url.pathname !== CALLBACK_PATH) {
        sendPage(res, 404, 'ExboSwitch', 'Страница не найдена.')
        return
      }
      if (finished) {
        sendPage(res, 410, 'ExboSwitch', 'Привязка Steam уже завершена.')
        return
      }
      const error = url.searchParams.get('error')
      if (error !== null) {
        const message = callbackErrorMessage(error)
        sendPage(res, 200, 'Steam не привязан', `${message} Вернитесь в ExboSwitch.`)
        finishWithError(message)
        return
      }
      const rawCode = url.searchParams.get('code') || ''
      if (!CODE_PATTERN.test(rawCode)) {
        sendPage(res, 400, 'ExboSwitch', 'Некорректный ответ Steam.')
        return
      }
      sendPage(res, 200, 'Steam привязан', 'Вернитесь в ExboSwitch — это окно можно закрыть.')
      finishWithCode(rawCode.toLowerCase())
    })

    const close = (): void => {
      const wasFinished = finished
      finishWithError('Привязка Steam отменена.')
      try {
        server.close()
      } catch {
        // ignore
      }
      if (!wasFinished && !ready) {
        reject(new Error('Не удалось запустить локальный сервер для привязки Steam.'))
      }
    }

    server.on('error', () => {
      finishWithError('Не удалось запустить локальный сервер для привязки Steam.')
      if (!ready) reject(new Error('Не удалось запустить локальный сервер для привязки Steam.'))
    })

    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string' || address.address !== '127.0.0.1') {
        server.close()
        reject(new Error('Не удалось запустить локальный сервер для привязки Steam.'))
        return
      }
      ready = true
      timer = setTimeout(() => {
        finishWithError('Время ожидания входа в Steam истекло. Попробуйте ещё раз.')
      }, timeoutMs)
      timer.unref?.()
      resolve({
        callbackUrl: `http://127.0.0.1:${address.port}${CALLBACK_PATH}`,
        waitForCode: () => codePromise,
        close
      })
    })
  })
}
