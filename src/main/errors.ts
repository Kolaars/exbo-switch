/** Typed error hierarchy mirroring the Python launcher's exception classes. */

export const AUTH_TYPE_MESSAGES: Record<string, string> = {
  WRONG_CREDENTIALS: 'Неверный логин или пароль.',
  WRONG_HWID: 'Сервер отклонил аппаратный ID этого компьютера.',
  GOOGLE_AUTH:
    'Аккаунт использует Google Authenticator. Войдите один раз в официальный лаунчер и импортируйте текущий аккаунт.',
  INVALID_GOOGLE_SECRET:
    'Неверный код Google Authenticator. Войдите в официальный лаунчер и импортируйте текущий аккаунт.',
  MAIL_AUTH:
    'Аккаунту нужно подтверждение по почте. Подтвердите вход в официальном лаунчере и импортируйте сессию сюда.',
  EMAIL_CONFIRMATION:
    'Нужно подтвердить новую почту. Подтвердите её в официальном лаунчере и импортируйте аккаунт заново.',
  WRONG_CODE: 'Неверный код подтверждения из письма.',
  TOO_OFTEN_CODE_REGENERATION:
    'Слишком часто запрашивался код подтверждения. Подождите и попробуйте снова.',
  EMAIL_EXISTS: 'Эта почта уже привязана к другому аккаунту EXBO.',
  NEED_SECRET: 'Аккаунту нужен дополнительный секрет из официального лаунчера.',
  WRONG_SECRET:
    'Неверный секрет аккаунта. Войдите в официальный лаунчер заново и импортируйте текущий аккаунт.',
  PASSWORD_COMPROMISED:
    'Пароль аккаунта скомпрометирован. Смените пароль в официальном лаунчере и импортируйте аккаунт заново.',
  NEW_PLACE:
    'Сессия устарела: в аккаунт вошли с другого места. Войдите в официальный лаунчер заново и импортируйте аккаунт. Если это были не вы — смените пароль.',
  BANNED: 'Аккаунт заблокирован.',
  DISTRIBUTOR_PENDING: 'Аккаунт ожидает подтверждения от дистрибьютора.',
  DISTRIBUTOR_TIMEOUT: 'Дистрибьютор не ответил вовремя. Попробуйте позже.',
  BANNED_BOOTSTRAP: 'Версия bootstrap официального лаунчера устарела.',
  FORCE_UPDATE:
    'Официальный лаунчер требует обновления. Запустите его и повторите импорт.',
  GENERIC_ERROR: 'Сервер EXBO вернул ошибку входа.',
  NEUTRAL:
    'Сервер EXBO не подтвердил сессию. Войдите в официальный лаунчер заново и импортируйте аккаунт.'
}

export function formatRetryAfter(seconds: number): string {
  const total = Math.max(0, Math.trunc(Number(seconds) || 0))
  const sec = total % 60
  const minutesTotal = Math.floor(total / 60)
  const minutes = minutesTotal % 60
  const hours = Math.floor(minutesTotal / 60)
  const pad = (n: number): string => String(n).padStart(2, '0')
  if (hours) return `${hours}:${pad(minutes)}:${pad(sec)}`
  return `${minutes}:${pad(sec)}`
}

export class ApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

export class NetworkError extends ApiError {
  constructor(message: string) {
    super(message)
    this.name = 'NetworkError'
  }
}

export class AuthError extends ApiError {
  readonly resultType: string
  readonly payload: Record<string, unknown>

  constructor(resultType: string, payload?: Record<string, unknown> | null) {
    const data = payload ?? {}
    let message: string
    if (resultType === 'OK') {
      message = 'Сервер подтвердил вход, но не вернул токен или сессию.'
    } else if (resultType === 'BANNED' && AuthError.computeRetryAfter(resultType, data) > 0) {
      message =
        'Сервер EXBO временно ограничил вход (защита от частых попыток). ' +
        `Повторите попытку через ${formatRetryAfter(AuthError.computeRetryAfter(resultType, data))}.`
    } else {
      message = AUTH_TYPE_MESSAGES[resultType] ?? `Не удалось войти: ${resultType}`
    }
    const generic = data.genericError
    if (generic && !message.includes(String(generic))) {
      message += ` (${String(generic)})`
    }
    super(message)
    this.name = 'AuthError'
    this.resultType = resultType
    this.payload = data
  }

  private static computeRetryAfter(resultType: string, payload: Record<string, unknown>): number {
    if (resultType !== 'BANNED') return 0
    const raw = Number(payload.timeLeft ?? 0)
    if (!Number.isFinite(raw)) return 0
    return Math.max(0, Math.trunc(raw))
  }

  get retryAfter(): number {
    return AuthError.computeRetryAfter(this.resultType, this.payload)
  }
}

export class EmissionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EmissionError'
  }
}

export class StormError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StormError'
  }
}

export type StalzoneErrorCode =
  | 'token'
  | 'auth'
  | 'forbidden'
  | 'not-found'
  | 'bad-request'
  | 'unprocessable'
  | 'rate-limit'
  | 'empty'
  | 'parse'
  | 'http'
  | 'network'

/** Error returned by the official STALZONE API client (never includes the token). */
export class StalzoneError extends Error {
  readonly status: number
  readonly code: StalzoneErrorCode

  constructor(
    message: string,
    opts: { status?: number; code?: StalzoneErrorCode } = {}
  ) {
    super(message)
    this.name = 'StalzoneError'
    this.status = opts.status ?? 0
    this.code = opts.code ?? 'http'
  }
}

export class GameError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GameError'
  }
}

export class HwidError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HwidError'
  }
}

export class StoreError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StoreError'
  }
}

export class SteamError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SteamError'
  }
}

export class DpapiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DpapiError'
  }
}

export function friendlyError(exc: unknown): string {
  if (exc instanceof AuthError) return exc.message
  if (exc instanceof NetworkError) {
    return (
      'Не удалось связаться с серверами EXBO. Проверьте интернет-соединение. ' +
      `Подробности: ${exc.message}`
    )
  }
  if (exc instanceof GameError) return `Ошибка запуска игры: ${exc.message}`
  if (exc instanceof HwidError) return `Ошибка HWID: ${exc.message}`
  if (exc instanceof StoreError) return exc.message
  if (exc instanceof Error) return exc.message || exc.name
  return String(exc)
}
