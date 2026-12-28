import React, { useCallback, useEffect, useRef, useState } from 'react'
import { PALETTE as P } from '../../../shared/palette'
import type {
  Config,
  CurrentExboInfo,
  ExternalLinkKind,
  ProfileView,
  SettingsInput,
  SteamChoice,
  SteamDialogState,
  UpdateView
} from '../../../shared/types'
import { ConfirmDialog, Field, Icon, Modal, Select, StatusLine, Switch } from './ui'

interface LocalStatus {
  text: string
  color: string
}

function errorText(exc: unknown): string {
  if (exc instanceof Error && exc.message) return exc.message
  const text = String(exc ?? '')
  return text || 'Неизвестная ошибка'
}

function useMounted(): React.MutableRefObject<boolean> {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}

const NO_STEAM_CHOICE: SteamChoice = {
  value: '',
  label: 'Не привязывать Steam-аккаунт',
  account: null
}

// ---------------------------------------------------------------------------
// Add account
// ---------------------------------------------------------------------------
type AddTab = 'current' | 'password' | 'session'

export function AddAccountModal({
  onClose,
  onDone
}: {
  onClose: () => void
  onDone: () => void
}): React.JSX.Element {
  const mounted = useMounted()
  const [tab, setTab] = useState<AddTab>('current')
  const [info, setInfo] = useState<CurrentExboInfo | null>(null)
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [remember, setRemember] = useState(true)
  const [sessionLogin, setSessionLogin] = useState('')
  const [sessionToken, setSessionToken] = useState('')
  const [choices, setChoices] = useState<SteamChoice[]>([NO_STEAM_CHOICE])
  const [steamValue, setSteamValue] = useState('')
  const [status, setStatus] = useState<LocalStatus | null>(null)
  const [working, setWorking] = useState(false)

  useEffect(() => {
    void window.exboswitch
      .getCurrentExboInfo()
      .then((value) => {
        if (mounted.current) setInfo(value)
      })
      .catch((exc) => {
        if (mounted.current) setInfo({ ok: false, error: errorText(exc) })
      })
    void window.exboswitch
      .getSteamChoices()
      .then((value) => {
        if (!mounted.current) return
        setChoices(value.length ? value : [NO_STEAM_CHOICE])
      })
      .catch(() => undefined)
  }, [mounted])

  const selectedSteamId = (): string | undefined =>
    choices.find((choice) => choice.value === steamValue)?.account?.steamid

  const run = async (kind: AddTab): Promise<void> => {
    if (working) return
    let workingText = 'Проверяю сессию…'
    if (kind === 'current') {
      if (info && !info.ok) {
        setStatus({ text: info.error || 'Аккаунт не найден.', color: P.RED })
        return
      }
      workingText = 'Проверяю текущую сессию…'
    } else if (kind === 'password') {
      if (!login.trim() || !password) {
        setStatus({ text: 'Введите логин и пароль.', color: P.RED })
        return
      }
      workingText = 'Выполняю вход…'
    } else {
      if (!sessionLogin.trim() || !sessionToken.trim()) {
        setStatus({ text: 'Введите логин и сессию.', color: P.RED })
        return
      }
    }
    setWorking(true)
    setStatus({ text: workingText, color: P.YELLOW })
    try {
      const steamId = selectedSteamId()
      if (kind === 'current') {
        await window.exboswitch.addCurrentAccount(steamId)
      } else if (kind === 'password') {
        await window.exboswitch.addAccountWithPassword({
          login: login.trim(),
          password,
          remember,
          steamId
        })
      } else {
        await window.exboswitch.addAccountWithSession({
          login: sessionLogin.trim(),
          session: sessionToken.trim(),
          steamId
        })
      }
      if (!mounted.current) return
      onDone()
    } catch (exc) {
      if (!mounted.current) return
      setWorking(false)
      setStatus({ text: errorText(exc), color: P.RED })
    }
  }

  const infoText = ((): string => {
    if (info === null) return 'Читаю реестр официального лаунчера…'
    if (!info.ok) return `Аккаунт не найден.\n${info.error || ''}`.trimEnd()
    const suffix = info.exists ? '\nУже есть в списке (будет обновлён).' : ''
    return `Логин:  ${info.login}\nСессия: ${info.sessionShort}${suffix}`
  })()

  return (
    <Modal
      title="Добавьте EXBO-аккаунт"
      subtitle="Все аккаунты используют одну установку Steam. Пароль необязателен и хранится только в зашифрованном виде."
      onClose={onClose}
      width={640}
      className="modal-add"
    >
      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'current'}
          className={`tab${tab === 'current' ? ' active' : ''}`}
          disabled={working}
          onClick={() => setTab('current')}
        >
          Текущий лаунчер
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'password'}
          className={`tab${tab === 'password' ? ' active' : ''}`}
          disabled={working}
          onClick={() => setTab('password')}
        >
          Вход по паролю
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'session'}
          className={`tab${tab === 'session' ? ' active' : ''}`}
          disabled={working}
          onClick={() => setTab('session')}
        >
          Импорт сессии
        </button>
      </div>

      {tab === 'current' ? (
        <div className="tab-panel">
          <div className="tab-title">Импортировать аккаунт, под которым вы уже вошли</div>
          <p className="tab-text">
            Лаунчер прочитает EXBO_LOGIN и EXBO_SESSION из реестра официального лаунчера. Сам
            официальный лаунчер не изменяется.
          </p>
          <div className="info-box">{infoText}</div>
          <button
            type="button"
            className="btn btn-accent"
            disabled={working}
            onClick={() => void run('current')}
          >
            Импортировать этот аккаунт
          </button>
        </div>
      ) : null}

      {tab === 'password' ? (
        <form
          className="tab-panel"
          onSubmit={(e) => {
            e.preventDefault()
            void run('password')
          }}
        >
          <Field label="Логин">
            <input
              className="input"
              value={login}
              disabled={working}
              placeholder="Логин EXBO"
              autoFocus
              onChange={(e) => setLogin(e.target.value)}
            />
          </Field>
          <Field label="Пароль">
            <div className="input-row">
              <input
                className="input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                disabled={working}
                placeholder="Пароль"
                autoComplete="off"
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-panel"
                tabIndex={-1}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? 'Скрыть' : 'Показать'}
              </button>
            </div>
          </Field>
          <Switch
            checked={remember}
            disabled={working}
            onChange={setRemember}
            label="Запомнить пароль (шифрование Windows DPAPI)"
          />
          <p className="field-hint tab-hint">
            Для аккаунтов с Google Authenticator или подтверждением по почте используйте импорт из
            официального лаунчера.
          </p>
          <button type="submit" className="btn btn-accent" disabled={working}>
            Войти и добавить
          </button>
        </form>
      ) : null}

      {tab === 'session' ? (
        <form
          className="tab-panel"
          onSubmit={(e) => {
            e.preventDefault()
            void run('session')
          }}
        >
          <div className="tab-title">Вставьте токен сессии EXBO</div>
          <p className="tab-text">
            Подходит для аккаунтов с 2FA: войдите один раз в официальный лаунчер, затем скопируйте
            EXBO_SESSION из HKCU\Software\EXBO.
          </p>
          <Field label="Логин">
            <input
              className="input"
              value={sessionLogin}
              disabled={working}
              placeholder="Логин EXBO"
              autoFocus
              onChange={(e) => setSessionLogin(e.target.value)}
            />
          </Field>
          <Field label="Сессия">
            <input
              className="input mono"
              value={sessionToken}
              disabled={working}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setSessionToken(e.target.value)}
            />
          </Field>
          <button type="submit" className="btn btn-accent tab-submit" disabled={working}>
            Проверить и добавить
          </button>
        </form>
      ) : null}

      <div className="steam-field">
        <div className="steam-field-label">Steam-аккаунт</div>
        <Select
          value={steamValue}
          onChange={setSteamValue}
          options={choices.map((choice) => ({ value: choice.value, label: choice.label }))}
          disabled={working}
        />
      </div>
      <StatusLine status={status} />
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Edit account
// ---------------------------------------------------------------------------
export function EditAccountModal({
  profile,
  onClose
}: {
  profile: ProfileView
  onClose: () => void
}): React.JSX.Element {
  const mounted = useMounted()
  const [choices, setChoices] = useState<SteamChoice[]>([])
  const [steamValue, setSteamValue] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(profile.remember_password)
  const [status, setStatus] = useState<LocalStatus | null>(null)
  const [working, setWorking] = useState(false)

  useEffect(() => {
    void window.exboswitch
      .getSteamChoices(profile.login)
      .then((value) => {
        if (!mounted.current) return
        const list = value.length ? value : [NO_STEAM_CHOICE]
        setChoices(list)
        const matching = list.find(
          (choice) => choice.account !== null && choice.account.steamid === profile.steam_id
        )
        setSteamValue(matching ? matching.value : '')
      })
      .catch(() => {
        if (mounted.current) setChoices([NO_STEAM_CHOICE])
      })
  }, [mounted, profile.login, profile.steam_id])

  const save = async (): Promise<void> => {
    if (working) return
    if (remember && !password && !profile.has_password) {
      setStatus({ text: 'Введите пароль, чтобы включить «Запомнить пароль».', color: P.RED })
      return
    }
    setWorking(true)
    setStatus(null)
    try {
      const chosen = choices.find((choice) => choice.value === steamValue)
      await window.exboswitch.editProfile({
        login: profile.login,
        password,
        remember,
        steamId: chosen?.account?.steamid ?? ''
      })
      if (!mounted.current) return
      onClose()
    } catch (exc) {
      if (!mounted.current) return
      setWorking(false)
      setStatus({ text: errorText(exc), color: P.RED })
    }
  }

  const remove = async (): Promise<void> => {
    if (working) return
    setWorking(true)
    setStatus(null)
    try {
      const removed = await window.exboswitch.removeProfile(profile.login)
      if (!mounted.current) return
      if (removed) onClose()
      else setWorking(false)
    } catch (exc) {
      if (!mounted.current) return
      setWorking(false)
      setStatus({ text: errorText(exc), color: P.RED })
    }
  }

  return (
    <Modal
      title={profile.name}
      subtitle={profile.login}
      onClose={onClose}
      width={580}
      className="modal-edit"
    >
      <Field label="Пароль (необязательно)">
        <input
          className="input"
          type="password"
          value={password}
          disabled={working}
          placeholder="Оставьте пустым, чтобы сохранить текущий пароль"
          autoComplete="off"
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <div className="switch-standalone">
        <Switch
          checked={remember}
          disabled={working}
          onChange={setRemember}
          label="Запомнить пароль (шифрование Windows DPAPI)"
        />
      </div>
      <Field
        label="Steam-аккаунт"
        hint="Steam переключается только при нажатии «Играть». Сохранённые аккаунты с запомненным входом переключаются без пароля."
      >
        <Select
          value={steamValue}
          onChange={setSteamValue}
          disabled={working}
          options={
            choices.length
              ? choices.map((choice) => ({ value: choice.value, label: choice.label }))
              : [{ value: '', label: 'Не привязывать Steam-аккаунт' }]
          }
        />
      </Field>
      <StatusLine status={status} />
      <div className="dialog-actions">
        <button
          type="button"
          className="btn btn-danger"
          disabled={working}
          onClick={() => void remove()}
        >
          <Icon name="trash" size={14} />
          Удалить аккаунт
        </button>
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-accent"
          disabled={working}
          onClick={() => void save()}
        >
          Сохранить
        </button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------
const HELP_STEPS: Array<[string, string]> = [
  [
    '1. Добавьте EXBO-аккаунт',
    'Нажмите «+ Добавить аккаунт». Импортируйте текущий аккаунт из официального лаунчера, войдите по паролю или вставьте готовую сессию.'
  ],
  [
    '2. Выберите аккаунт',
    'Слева показаны все ваши аккаунты. Нажмите на карточку — справа появится подробная информация и статус сессии.'
  ],
  [
    '3. Нажмите «Играть»',
    'Лаунчер сам обновит сессию, при необходимости переключит Steam и запустит STALZONE. Повторный вход не нужен. Кнопка «Играть через Steam» запускает игру под вашим Steam-аккаунтом без входа EXBO.'
  ],
  [
    '4. Смена аккаунта',
    'Выберите другой аккаунт и снова нажмите «Играть». Запущенный клиент закроется, если это включено в настройках.'
  ]
]

const HELP_TIPS =
  'Горячие клавиши: Enter — играть, F5 — обновить сессию, Ctrl+N — добавить аккаунт.\n' +
  'Клик по значку Steam в шапке открывает переключение Steam-аккаунтов.\n' +
  'Строка под шапкой показывает статус выброса (бури); клик по ней обновляет данные.\n' +
  'Пароли и сессии хранятся зашифрованными в профиле Windows.'

export function HelpModal({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <Modal
      title="Как пользоваться"
      onClose={onClose}
      width={620}
      className="modal-help"
      footer={
        <div className="dialog-actions footer-actions">
          <button type="button" className="btn btn-accent" onClick={onClose}>
            Понятно
          </button>
        </div>
      }
    >
      <div className="help-steps">
        {HELP_STEPS.map(([title, text]) => (
          <div className="help-step" key={title}>
            <div className="help-step-title">{title}</div>
            <div className="help-step-text">{text}</div>
          </div>
        ))}
      </div>
      <div className="help-tips">{HELP_TIPS}</div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Steam accounts
// ---------------------------------------------------------------------------
export function SteamModal({
  selectedProfile,
  onClose
}: {
  selectedProfile: ProfileView | null
  onClose: () => void
}): React.JSX.Element {
  const mounted = useMounted()
  const [state, setState] = useState<SteamDialogState | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<LocalStatus | null>(null)
  const [confirmAdd, setConfirmAdd] = useState(false)

  const reload = useCallback(
    async (preferred?: string): Promise<void> => {
      try {
        const next = await window.exboswitch.getSteamDialogState()
        if (!mounted.current) return
        setState(next)
        setSelectedId((prev) => {
          const ids = new Set(next.accounts.map((account) => account.steamid))
          const wanted = preferred ?? prev
          if (wanted && ids.has(wanted)) return wanted
          if (next.activeId && ids.has(next.activeId)) return next.activeId
          return next.accounts[0]?.steamid ?? ''
        })
      } catch (exc) {
        if (mounted.current) setStatus({ text: errorText(exc), color: P.RED })
      }
    },
    [mounted]
  )

  useEffect(() => {
    void reload()
  }, [reload])

  const accounts = state?.accounts ?? []
  const activeId = state?.activeId ?? ''
  const running = state?.running ?? false
  const available = state?.available ?? false
  const selectedAccount = accounts.find((account) => account.steamid === selectedId) ?? null

  const switchAccount = async (): Promise<void> => {
    if (!selectedAccount || busy) return
    const account = selectedAccount
    setBusy(true)
    setStatus({ text: `Переключаю Steam на ${account.label}…`, color: P.YELLOW })
    try {
      await window.exboswitch.steamSwitch(account.steamid)
      if (!mounted.current) return
      setStatus({ text: `Steam переключён на ${account.label}.`, color: P.GREEN })
      await reload(account.steamid)
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), color: P.RED })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const prepareLogin = async (): Promise<void> => {
    setConfirmAdd(false)
    if (busy) return
    setBusy(true)
    setStatus({ text: 'Перезапускаю Steam на экране входа…', color: P.YELLOW })
    try {
      await window.exboswitch.steamPrepareLogin()
      if (!mounted.current) return
      setStatus({
        text: 'Войдите в Steam, затем нажмите «Обновить». Новый аккаунт появится в списке.',
        color: P.YELLOW
      })
      await reload()
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), color: P.RED })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const openSteam = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setStatus({ text: 'Открываю Steam…', color: P.YELLOW })
    try {
      await window.exboswitch.steamOpenMain()
      if (!mounted.current) return
      setStatus({ text: 'Окно Steam открыто.', color: P.GREEN })
      await reload()
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), color: P.RED })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const refresh = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setStatus(null)
    try {
      await reload()
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const link = async (): Promise<void> => {
    if (!selectedProfile || !selectedAccount || busy) return
    setBusy(true)
    try {
      const result = await window.exboswitch.steamLink(
        selectedProfile.login,
        selectedAccount.steamid
      )
      if (!mounted.current) return
      setStatus({ text: result.message, color: P.GREEN })
      await reload(selectedAccount.steamid)
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), color: P.RED })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  let linkLabel = 'Привязать выбранный Steam-аккаунт к EXBO-аккаунту'
  let linkEnabled = false
  if (selectedProfile && selectedAccount && available) {
    linkEnabled = true
    if (selectedProfile.steam_id === selectedAccount.steamid) {
      linkLabel = `Отвязать ${selectedAccount.label} от ${selectedProfile.login}`
    } else {
      linkLabel = `Привязать к ${selectedProfile.login}`
    }
  }

  return (
    <Modal
      title="Steam-аккаунты"
      subtitle="Выберите, под каким сохранённым аккаунтом входить в Steam. Сохранённые аккаунты переключаются без пароля; для нового нужен один обычный вход в Steam."
      onClose={onClose}
      width={600}
      className="modal-steam"
    >
      <div className="steam-list">
        {state === null ? (
          <div className="steam-empty">Читаю Steam…</div>
        ) : !available ? (
          <div className="steam-empty">
            {'Steam не найден на этом компьютере.\nУстановите и запустите Steam, чтобы управлять аккаунтами.'}
          </div>
        ) : accounts.length === 0 ? (
          <div className="steam-empty">
            {'Сохранённых Steam-аккаунтов пока нет.\nНажмите «Добавить аккаунт…» и войдите в Steam.'}
          </div>
        ) : (
          accounts.map((account) => {
            const isActive = account.steamid === activeId
            const isSelected = account.steamid === selectedId
            return (
              <button
                key={account.steamid}
                type="button"
                className={`steam-row${isSelected ? ' selected' : ''}${isActive ? ' active' : ''}`}
                disabled={busy}
                onClick={() => setSelectedId(account.steamid)}
              >
                <span className="steam-marker" aria-hidden="true" />
                <span className={`steam-avatar${isActive ? ' active' : ''}`}>
                  {account.initials}
                </span>
                <span className="steam-row-main">
                  <span className="steam-row-name">{account.label}</span>
                  {isActive ? <span className="steam-row-sub">текущий аккаунт Steam</span> : null}
                </span>
                {!running ? <span className="steam-tag">Steam закрыт</span> : null}
              </button>
            )
          })
        )}
      </div>

      <div className="steam-actions">
        <button
          type="button"
          className="btn btn-accent btn-compact"
          disabled={!selectedAccount || busy || !available}
          onClick={() => void switchAccount()}
        >
          Переключить
        </button>
        <button
          type="button"
          className="btn btn-panel btn-compact"
          disabled={busy || !available}
          onClick={() => setConfirmAdd(true)}
        >
          Добавить аккаунт…
        </button>
        <button
          type="button"
          className="btn btn-panel btn-compact"
          disabled={busy || !available}
          onClick={() => void refresh()}
        >
          Обновить
        </button>
        <span className="spacer" />
        <button
          type="button"
          className="btn btn-panel btn-compact"
          disabled={busy || !available}
          onClick={() => void openSteam()}
        >
          Открыть Steam
        </button>
      </div>

      <button
        type="button"
        className="link-btn"
        disabled={!linkEnabled || busy}
        onClick={() => void link()}
      >
        {linkLabel}
      </button>
      <StatusLine status={status} />
      <div className="field-hint steam-hint">
        Кнопка «Играть через Steam» на главном экране запускает STALZONE через Steam под
        привязанным к выбранному профилю аккаунтом, а если он не привязан — под текущим активным
        Steam-аккаунтом. Вход EXBO для этого не нужен.
      </div>

      {confirmAdd ? (
        <ConfirmDialog
          title="Добавить ещё один Steam-аккаунт?"
          message="Steam будет перезапущен и выполнит выход. Войдите в другой аккаунт, затем вернитесь сюда и нажмите «Обновить»."
          onCancel={() => setConfirmAdd(false)}
          onConfirm={() => void prepareLogin()}
        />
      ) : null}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Updates / About
// ---------------------------------------------------------------------------
function updateHasRelease(update: UpdateView): boolean {
  return (
    Boolean(update.latestVersion) &&
    (update.status === 'available' ||
      update.status === 'downloading' ||
      update.status === 'ready' ||
      update.status === 'installing')
  )
}

function updateStatusTitle(update: UpdateView): string {
  switch (update.status) {
    case 'idle':
      return 'Обновления не проверялись'
    case 'checking':
      return 'Проверяю обновления…'
    case 'up-to-date':
      return `Установлена последняя версия ${update.currentVersion}`
    case 'available':
      return `Доступно обновление ${update.latestVersion}`
    case 'downloading':
      return `Загрузка обновления ${update.latestVersion}…`
    case 'ready':
      return `Обновление ${update.latestVersion} готово к установке`
    case 'installing':
      return 'Установка обновления…'
    case 'error':
      return 'Не удалось проверить обновления'
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 МБ'
  const mb = bytes / (1024 * 1024)
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} МБ`
}

function formatLongDate(iso: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
}

function formatCheckTime(ms: number): string {
  if (!ms) return ''
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g
  let last = 0
  let index = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    const token = match[0]
    if (token.startsWith('**')) {
      nodes.push(<strong key={`${keyPrefix}-b${index++}`}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith('`')) {
      nodes.push(<code key={`${keyPrefix}-c${index++}`}>{token.slice(1, -1)}</code>)
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
      nodes.push(
        <span key={`${keyPrefix}-l${index++}`}>{link ? link[1] : token}</span>
      )
    }
    last = match.index + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

function ReleaseNotes({ notes }: { notes: string }): React.JSX.Element {
  const lines = notes.replace(/\r\n?/g, '\n').split('\n')
  const blocks: React.ReactNode[] = []
  let bullets: string[] = []
  const flush = (): void => {
    if (!bullets.length) return
    const id = blocks.length
    blocks.push(
      <ul key={`ul-${id}`} className="update-notes-list">
        {bullets.map((item, i) => (
          <li key={i}>{renderInline(item, `li-${id}-${i}`)}</li>
        ))}
      </ul>
    )
    bullets = []
  }
  lines.forEach((raw, idx) => {
    const line = raw.trim()
    if (!line) {
      flush()
      return
    }
    const bullet = /^[-*•]\s+(.*)$/.exec(line)
    if (bullet) {
      bullets.push(bullet[1])
      return
    }
    flush()
    const heading = /^#{1,4}\s+(.*)$/.exec(line)
    if (heading) {
      blocks.push(
        <div key={`h-${idx}`} className="update-notes-heading">
          {renderInline(heading[1], `h-${idx}`)}
        </div>
      )
      return
    }
    if (/^---+$/.test(line)) return
    blocks.push(<p key={`p-${idx}`}>{renderInline(line, `p-${idx}`)}</p>)
  })
  flush()
  return <div className="update-notes">{blocks}</div>
}

function openExternal(kind: ExternalLinkKind, onError: (message: string) => void): void {
  void window.exboswitch.openLink(kind).catch((exc) => onError(errorText(exc)))
}

export function UpdateModal({
  update,
  onClose
}: {
  update: UpdateView
  onClose: () => void
}): React.JSX.Element {
  const mounted = useMounted()
  const [busy, setBusy] = useState(false)
  const [confirmInstall, setConfirmInstall] = useState(false)
  const [actionError, setActionError] = useState('')
  const status = update.status
  const showRelease = updateHasRelease(update)
  const canDownload = update.installSupported && update.downloadAvailable
  const updateBusy = status === 'checking' || status === 'downloading' || status === 'installing'
  const percent =
    update.totalBytes > 0
      ? Math.min(100, Math.round((update.downloadedBytes / update.totalBytes) * 100))
      : 0
  const error = actionError || update.error
  const published = formatLongDate(update.publishedAt)

  const runCheck = async (): Promise<void> => {
    if (busy || updateBusy) return
    setBusy(true)
    setActionError('')
    try {
      await window.exboswitch.checkForUpdates()
    } catch (exc) {
      if (mounted.current) setActionError(errorText(exc))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const download = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setActionError('')
    try {
      await window.exboswitch.downloadUpdate()
    } catch (exc) {
      if (mounted.current) setActionError(errorText(exc))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const install = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setActionError('')
    try {
      await window.exboswitch.installUpdate()
      // On success the main process quits shortly; keep the buttons disabled.
    } catch (exc) {
      if (!mounted.current) return
      setBusy(false)
      setConfirmInstall(false)
      setActionError(errorText(exc))
    }
  }

  const skip = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setActionError('')
    try {
      await window.exboswitch.skipUpdate()
      onClose()
    } catch (exc) {
      if (!mounted.current) return
      setBusy(false)
      setActionError(errorText(exc))
    }
  }

  const footer = (
    <div className="update-foot">
      <div className="update-foot-left">
        {showRelease && status === 'available' && !update.skipped ? (
          <button
            type="button"
            className="btn btn-ghost btn-compact"
            disabled={busy}
            onClick={() => void skip()}
          >
            Скрыть уведомление
          </button>
        ) : null}
      </div>
      <div className="update-foot-actions">
        {showRelease && status === 'available' ? (
          <>
            <button
              type="button"
              className="btn btn-panel"
              disabled={busy}
              onClick={() => void runCheck()}
            >
              Проверить снова
            </button>
            {canDownload ? (
              <button
                type="button"
                className="btn btn-accent"
                disabled={busy}
                onClick={() => void download()}
              >
                <Icon name="download" size={14} />
                Скачать обновление
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => openExternal('latest', setActionError)}
              >
                <Icon name="external" size={13} />
                Открыть на GitHub
              </button>
            )}
          </>
        ) : null}
        {status === 'downloading' ? (
          <button type="button" className="btn btn-panel" onClick={onClose}>
            Свернуть
          </button>
        ) : null}
        {status === 'ready' ? (
          <>
            <button type="button" className="btn btn-panel" disabled={busy} onClick={onClose}>
              Позже
            </button>
            <button
              type="button"
              className="btn btn-accent"
              disabled={busy}
              onClick={() => setConfirmInstall(true)}
            >
              <Icon name="refresh" size={14} />
              Установить и перезапустить
            </button>
          </>
        ) : null}
        {status === 'installing' ? (
          <button type="button" className="btn btn-accent" disabled>
            <span className="spinner" aria-hidden="true" />
            Перезапуск…
          </button>
        ) : null}
        {!showRelease ? (
          <>
            <button
              type="button"
              className="btn btn-panel"
              onClick={() => openExternal('latest', setActionError)}
            >
              <Icon name="external" size={13} />
              GitHub
            </button>
            <button
              type="button"
              className="btn btn-accent"
              disabled={busy || updateBusy}
              onClick={() => void runCheck()}
            >
              {busy || status === 'checking' ? (
                <span className="spinner" aria-hidden="true" />
              ) : (
                <Icon name="refresh" size={13} />
              )}
              Проверить обновления
            </button>
          </>
        ) : null}
      </div>
    </div>
  )

  return (
    <>
      <Modal
        title={status === 'ready' ? 'Обновление готово' : 'Обновление ExboSwitch'}
        subtitle={`Установлена версия ${update.currentVersion}${
          showRelease ? ` · Доступна версия ${update.latestVersion}` : ''
        }`}
        onClose={onClose}
        width={620}
        className="modal-update"
        footer={footer}
      >
        {showRelease ? (
          <>
            <div className="update-release">
              <div className="update-release-main">
                <span className="update-version-badge">v{update.latestVersion}</span>
                <div className="update-release-text">
                  <div className="update-release-name">
                    {update.releaseName || `ExboSwitch ${update.latestVersion}`}
                  </div>
                  {published ? (
                    <div className="update-release-date">Опубликовано {published}</div>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-panel btn-compact"
                onClick={() => openExternal('latest', setActionError)}
              >
                <Icon name="external" size={12} />
                GitHub
              </button>
            </div>

            {update.notes ? (
              <ReleaseNotes notes={update.notes} />
            ) : (
              <div className="update-notes-empty">В описании релиза нет списка изменений.</div>
            )}

            {status === 'downloading' || status === 'ready' || status === 'installing' ? (
              <div className="update-progress">
                <div className="update-progress-head">
                  <span>
                    {status === 'downloading'
                      ? `Загрузка ExboSwitch.exe… ${percent}%`
                      : status === 'ready'
                        ? 'Файл загружен и проверен по SHA-256'
                        : 'Установка и перезапуск…'}
                  </span>
                  {status === 'downloading' && update.totalBytes > 0 ? (
                    <span className="update-progress-size">
                      {formatBytes(update.downloadedBytes)} / {formatBytes(update.totalBytes)}
                    </span>
                  ) : null}
                </div>
                <div
                  className="update-progress-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={status === 'downloading' ? percent : 100}
                >
                  <div
                    className={`update-progress-fill${status === 'ready' ? ' done' : ''}${
                      status === 'installing' ? ' indeterminate' : ''
                    }`}
                    style={{ width: `${status === 'downloading' ? percent : 100}%` }}
                  />
                </div>
              </div>
            ) : null}

            {!update.installSupported ? (
              <div className="update-note">
                Автоматическая установка доступна только в portable-сборке ExboSwitch.exe.
                Скачайте новую версию со страницы релиза.
              </div>
            ) : !update.downloadAvailable ? (
              <div className="update-note">
                В релизе не найден файл ExboSwitch.exe с контрольной суммой SHA-256 —
                скачайте обновление вручную с GitHub.
              </div>
            ) : (
              <div className="update-note">
                Файл обновления сверяется по SHA-256 из GitHub Release. При установке лаунчер
                заменит ExboSwitch.exe и перезапустится.
              </div>
            )}
          </>
        ) : (
          <div className="update-status-card">
            {status === 'checking' || busy ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <span className={`update-status-dot status-${status}`} aria-hidden="true">
                {status === 'up-to-date' ? <Icon name="check" size={13} /> : <Icon name="info" size={13} />}
              </span>
            )}
            <div className="update-status-text">
              <div className="update-status-title">{updateStatusTitle(update)}</div>
              <div className="update-status-sub">
                {update.lastCheckedAt
                  ? `Последняя проверка: ${formatCheckTime(update.lastCheckedAt)}`
                  : 'Проверка выполняется при запуске и раз в сутки.'}
              </div>
            </div>
          </div>
        )}

        {error ? (
          <div className="update-error" role="alert">
            {error}
          </div>
        ) : null}
      </Modal>

      {confirmInstall ? (
        <ConfirmDialog
          title="Установить обновление?"
          message={`ExboSwitch закроется, заменит ExboSwitch.exe версией ${update.latestVersion} и запустится заново.`}
          confirmLabel="Установить"
          cancelLabel="Отмена"
          onConfirm={() => {
            setConfirmInstall(false)
            void install()
          }}
          onCancel={() => setConfirmInstall(false)}
        />
      ) : null}
    </>
  )
}

const ABOUT_LINKS: Array<{ kind: ExternalLinkKind; label: string; url: string }> = [
  { kind: 'site', label: 'Сайт проекта', url: 'exbo.kolaars.ru' },
  { kind: 'github', label: 'GitHub', url: 'github.com/Kolaars/exbo-switch' },
  { kind: 'releases', label: 'Релизы', url: 'github.com/Kolaars/exbo-switch/releases' },
  { kind: 'issues', label: 'Сообщить о проблеме', url: 'github.com/Kolaars/exbo-switch/issues' }
]

export function AboutModal({
  version,
  update,
  onClose,
  onOpenUpdate
}: {
  version: string
  update: UpdateView
  onClose: () => void
  onOpenUpdate: () => void
}): React.JSX.Element {
  const mounted = useMounted()
  const [checking, setChecking] = useState(false)
  const [linkError, setLinkError] = useState('')
  const checkingNow = checking || update.status === 'checking'
  const hasUpdate = updateHasRelease(update)
  const reportError = (message: string): void => {
    if (mounted.current) setLinkError(message)
  }

  const check = async (): Promise<void> => {
    if (checkingNow) return
    setChecking(true)
    setLinkError('')
    try {
      await window.exboswitch.checkForUpdates()
    } catch (exc) {
      reportError(errorText(exc))
    } finally {
      if (mounted.current) setChecking(false)
    }
  }

  const detail =
    linkError ||
    update.error ||
    (update.lastCheckedAt
      ? `Последняя проверка: ${formatCheckTime(update.lastCheckedAt)}`
      : 'Проверка обновлений ещё не выполнялась.')

  return (
    <Modal title="О программе" onClose={onClose} width={540} className="modal-about">
      <div className="about-hero">
        <img className="about-logo" src="icon.ico" alt="" draggable={false} />
        <div className="about-hero-text">
          <div className="about-name">EXBO SWITCH</div>
          <div className="about-version">Версия {version} · portable · Windows 10/11 x64</div>
        </div>
      </div>

      <p className="about-desc">
        Быстрый лаунчер с несколькими аккаунтами для STALZONE. Официальный лаунчер и файлы игры не
        изменяются.
      </p>

      <div className="about-links">
        {ABOUT_LINKS.map((item) => (
          <button
            key={item.kind}
            type="button"
            className="about-link"
            onClick={() => openExternal(item.kind, reportError)}
          >
            <span className="about-link-icon" aria-hidden="true">
              <Icon name="external" size={13} />
            </span>
            <span className="about-link-text">
              <span className="about-link-label">{item.label}</span>
              <span className="about-link-url">{item.url}</span>
            </span>
          </button>
        ))}
      </div>

      <div className={`about-update${hasUpdate ? ' has-update' : ''}`}>
        <div className="about-update-info">
          <div className="about-update-title">{updateStatusTitle(update)}</div>
          <div className="about-update-sub">{detail}</div>
        </div>
        <div className="about-update-actions">
          {hasUpdate ? (
            <button type="button" className="btn btn-accent btn-compact" onClick={onOpenUpdate}>
              {update.status === 'ready' ? 'Установить' : 'Подробнее'}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-panel btn-compact"
            disabled={checkingNow}
            onClick={() => void check()}
          >
            {checkingNow ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <Icon name="refresh" size={12} />
            )}
            Проверить
          </button>
        </div>
      </div>

      <div className="about-legal">
        © 2026 Kolaars · MIT License · Сборка не подписана кодом, поэтому Windows SmartScreen может
        показать предупреждение.
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
const ENDPOINTS = ['https://launcher.stalcraft.net', 'https://launcher.stalcraftx.ru']
const EMISSION_REGIONS = ['ru', 'eu', 'na', 'sea', 'nea']
const STORM_REGIONS = ['ru', 'eu']
const MEMORY_MIN = 1024
const MEMORY_MAX = 8192
const MEMORY_STEP = 256

interface SettingsForm {
  game_root: string
  launcher_root: string
  endpoint: string
  memory_mb: number
  auto_refresh_on_start: boolean
  close_running: boolean
  confirm_before_close: boolean
  auto_switch_steam: boolean
  stalzone_token: string
  emission_region: string
  emission_enabled: boolean
  emission_notify: boolean
  storm_region: string
  storm_enabled: boolean
  storm_notify: boolean
  auto_check_updates: boolean
}

function initialForm(cfg: Config, installRoot: string): SettingsForm {
  const emissionRegion = (cfg.emission_region || 'ru').trim().toLowerCase()
  const normalizedEmission = EMISSION_REGIONS.includes(emissionRegion) ? emissionRegion : 'ru'
  let stormRegion = String(cfg.storm_region || '')
    .trim()
    .toLowerCase()
  if (!STORM_REGIONS.includes(stormRegion)) stormRegion = normalizedEmission === 'eu' ? 'eu' : 'ru'
  return {
    game_root: cfg.game_root || installRoot || '',
    launcher_root: cfg.launcher_root || '',
    endpoint: cfg.endpoint || ENDPOINTS[0],
    memory_mb: Math.round(Number(cfg.memory_mb || 4096) / MEMORY_STEP) * MEMORY_STEP,
    auto_refresh_on_start: Boolean(cfg.auto_refresh_on_start),
    close_running: !cfg.allow_multiple_instances,
    confirm_before_close: Boolean(cfg.confirm_before_close),
    auto_switch_steam: Boolean(cfg.auto_switch_steam),
    stalzone_token: cfg.stalzone_token || '',
    emission_region: normalizedEmission,
    emission_enabled: Boolean(cfg.emission_enabled),
    emission_notify: Boolean(cfg.emission_notify),
    storm_region: stormRegion,
    storm_enabled: Boolean(cfg.storm_enabled ?? true),
    storm_notify: Boolean(cfg.storm_notify ?? true),
    auto_check_updates: Boolean(cfg.auto_check_updates ?? true)
  }
}

export function SettingsModal({
  config,
  installRoot,
  update: updateView,
  onOpenUpdate,
  onOpenAbout,
  onClose
}: {
  config: Config
  installRoot: string
  update: UpdateView
  onOpenUpdate: () => void
  onOpenAbout: () => void
  onClose: () => void
}): React.JSX.Element {
  const mounted = useMounted()
  const [form, setForm] = useState<SettingsForm>(() => initialForm(config, installRoot))
  const [tokenVisible, setTokenVisible] = useState(false)
  const [hwid, setHwid] = useState(config.hwid || '')
  const [status, setStatus] = useState<LocalStatus | null>(null)
  const [saving, setSaving] = useState(false)
  const [hwidBusy, setHwidBusy] = useState(false)
  const [detecting, setDetecting] = useState(false)
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const updateBusy =
    updateView.status === 'checking' ||
    updateView.status === 'downloading' ||
    updateView.status === 'installing'
  const updateReady = updateHasRelease(updateView)

  const update = useCallback(<K extends keyof SettingsForm>(key: K, value: SettingsForm[K]): void => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }, [])

  const endpointOptions = ((): Array<{ value: string; label: string }> => {
    const list = [...ENDPOINTS]
    if (form.endpoint && !list.includes(form.endpoint)) list.unshift(form.endpoint)
    return list.map((value) => ({ value, label: value }))
  })()

  const browseGame = async (): Promise<void> => {
    try {
      const picked = await window.exboswitch.pickDirectory('Выберите папку STALZONE', form.game_root)
      if (picked) update('game_root', picked)
    } catch (exc) {
      setStatus({ text: errorText(exc), color: P.RED })
    }
  }

  const browseLauncher = async (): Promise<void> => {
    try {
      const picked = await window.exboswitch.pickDirectory(
        'Выберите папку официального лаунчера',
        form.launcher_root
      )
      if (picked) update('launcher_root', picked)
    } catch (exc) {
      setStatus({ text: errorText(exc), color: P.RED })
    }
  }

  const detectGame = async (): Promise<void> => {
    if (detecting) return
    setDetecting(true)
    try {
      const found = await window.exboswitch.detectGameFolder()
      if (!mounted.current) return
      if (found) {
        update('game_root', found)
        setStatus({ text: `Найдено: ${found}`, color: P.GREEN })
      } else {
        setStatus({ text: 'Автоматически найти STALZONE не удалось.', color: P.RED })
      }
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), color: P.RED })
    } finally {
      if (mounted.current) setDetecting(false)
    }
  }

  const recomputeHwid = async (): Promise<void> => {
    if (hwidBusy) return
    setHwidBusy(true)
    setStatus({ text: 'Вычисляю аппаратный ID…', color: P.YELLOW })
    try {
      const result = await window.exboswitch.recomputeHwid()
      if (!mounted.current) return
      setHwid(result.value)
      setStatus({ text: `HWID: ${result.value}`, color: P.GREEN })
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), color: P.RED })
    } finally {
      if (mounted.current) setHwidBusy(false)
    }
  }

  const checkUpdates = async (): Promise<void> => {
    if (checkingUpdates || updateBusy) return
    setCheckingUpdates(true)
    setStatus({ text: 'Проверяю обновления…', color: P.YELLOW })
    try {
      const view = await window.exboswitch.checkForUpdates()
      if (!mounted.current) return
      if (view.status === 'available') {
        setStatus({ text: `Доступно обновление ${view.latestVersion}.`, color: P.YELLOW })
      } else if (view.status === 'up-to-date') {
        setStatus({ text: `Установлена последняя версия ${view.currentVersion}.`, color: P.GREEN })
      } else if (view.status === 'error') {
        setStatus({ text: view.error || 'Не удалось проверить обновления.', color: P.RED })
      } else {
        setStatus({ text: updateStatusTitle(view), color: P.MUTED })
      }
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), color: P.RED })
    } finally {
      if (mounted.current) setCheckingUpdates(false)
    }
  }

  const save = async (): Promise<void> => {
    if (saving) return
    setSaving(true)
    try {
      const input: SettingsInput = {
        game_root: form.game_root.trim(),
        launcher_root: form.launcher_root.trim(),
        endpoint: form.endpoint.trim(),
        memory_mb: Math.round(form.memory_mb / MEMORY_STEP) * MEMORY_STEP,
        auto_refresh_on_start: form.auto_refresh_on_start,
        allow_multiple_instances: !form.close_running,
        confirm_before_close: form.confirm_before_close,
        auto_switch_steam: form.auto_switch_steam,
        stalzone_token: form.stalzone_token.trim(),
        emission_region: form.emission_region,
        emission_enabled: form.emission_enabled,
        emission_notify: form.emission_notify,
        storm_region: form.storm_region,
        storm_enabled: form.storm_enabled,
        storm_notify: form.storm_notify,
        auto_check_updates: form.auto_check_updates
      }
      await window.exboswitch.saveSettings(input)
      if (!mounted.current) return
      onClose()
    } catch (exc) {
      if (!mounted.current) return
      setSaving(false)
      setStatus({ text: errorText(exc), color: P.RED })
    }
  }

  return (
    <Modal
      title="Настройки"
      onClose={onClose}
      width={680}
      className="modal-settings"
      footer={
        <div className="settings-foot">
          <StatusLine status={status} />
          <button
            type="button"
            className="btn btn-accent"
            disabled={saving}
            onClick={() => void save()}
          >
            Сохранить
          </button>
        </div>
      }
    >
      <div className="settings-section">
        <div className="section-label">Игра и запуск</div>

        <Field label="Папка игры STALZONE">
          <div className="input-row">
            <input
              className="input"
              value={form.game_root}
              disabled={saving}
              placeholder="E:\Steam\steamapps\common\STALZONE"
              onChange={(e) => update('game_root', e.target.value)}
            />
            <button
              type="button"
              className="btn btn-panel btn-compact"
              disabled={saving}
              onClick={() => void browseGame()}
            >
              Обзор
            </button>
            <button
              type="button"
              className="btn btn-panel btn-compact"
              disabled={saving || detecting}
              onClick={() => void detectGame()}
            >
              Найти
            </button>
          </div>
        </Field>

        <Field label="Папка официального лаунчера (с bootstrap.jar)">
          <div className="input-row">
            <input
              className="input"
              value={form.launcher_root}
              disabled={saving}
              onChange={(e) => update('launcher_root', e.target.value)}
            />
            <button
              type="button"
              className="btn btn-panel btn-compact"
              disabled={saving}
              onClick={() => void browseLauncher()}
            >
              Обзор
            </button>
          </div>
        </Field>

        <Field label="Размер памяти (МБ)">
          <div className="range-row">
            <input
              className="range"
              type="range"
              min={MEMORY_MIN}
              max={MEMORY_MAX}
              step={MEMORY_STEP}
              value={form.memory_mb}
              disabled={saving}
              onChange={(e) => update('memory_mb', Number(e.target.value))}
            />
            <span className="range-value">{form.memory_mb} MB</span>
          </div>
        </Field>

        <Field label="Адрес API">
          <Select
            value={form.endpoint}
            onChange={(value) => update('endpoint', value)}
            options={endpointOptions}
            disabled={saving}
          />
        </Field>
      </div>

      <div className="settings-section">
        <div className="section-label">Мониторинг событий</div>

        <Field
          label="Токен API STALZONE (статус выброса)"
          hint="Нужен для запроса eapi.stalzone.net/{регион}/emission. Хранится в config.json в открытом виде."
        >
          <div className="input-row">
            <input
              className="input mono"
              type={tokenVisible ? 'text' : 'password'}
              value={form.stalzone_token}
              disabled={saving}
              placeholder="eyJ..."
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => update('stalzone_token', e.target.value)}
            />
            <button
              type="button"
              className="btn btn-panel btn-compact"
              tabIndex={-1}
              onClick={() => setTokenVisible((v) => !v)}
            >
              {tokenVisible ? 'Скрыть' : 'Показать'}
            </button>
          </div>
        </Field>

        <div className="grid-2">
          <Field label="Регион STALZONE (выброс)">
            <Select
              value={form.emission_region}
              onChange={(value) => update('emission_region', value)}
              options={EMISSION_REGIONS.map((region) => ({
                value: region,
                label: region.toUpperCase()
              }))}
              disabled={saving}
            />
          </Field>
          <Field label="Регион снежной бури (сторонний трекер Lunar)">
            <Select
              value={form.storm_region}
              onChange={(value) => update('storm_region', value)}
              options={STORM_REGIONS.map((region) => ({
                value: region,
                label: region.toUpperCase()
              }))}
              disabled={saving}
            />
          </Field>
        </div>
        <div className="field-hint storm-hint">
          Снежная буря — отдельное событие между выбросами (третий регион трекер не отслеживает).
          Токен для неё не нужен.
        </div>
      </div>

      <div className="settings-section">
        <div className="section-label">Поведение и уведомления</div>
        <div className="switch-group">
          <Switch
            checked={form.auto_refresh_on_start}
            disabled={saving}
            onChange={(v) => update('auto_refresh_on_start', v)}
            label="Проверять сохранённые сессии при запуске"
          />
          <Switch
            checked={form.close_running}
            disabled={saving}
            onChange={(v) => update('close_running', v)}
            label="Закрывать запущенную игру при смене аккаунта"
          />
          <Switch
            checked={form.confirm_before_close}
            disabled={saving}
            onChange={(v) => update('confirm_before_close', v)}
            label="Спрашивать перед закрытием игры"
          />
          <Switch
            checked={form.auto_switch_steam}
            disabled={saving}
            onChange={(v) => update('auto_switch_steam', v)}
            label="Автоматически переключать Steam перед игрой"
          />
          <Switch
            checked={form.emission_enabled}
            disabled={saving}
            onChange={(v) => update('emission_enabled', v)}
            label="Следить за выбросом и показывать статус"
          />
          <Switch
            checked={form.emission_notify}
            disabled={saving}
            onChange={(v) => update('emission_notify', v)}
            label="Уведомления Windows о начале и конце выброса"
          />
          <Switch
            checked={form.storm_enabled}
            disabled={saving}
            onChange={(v) => update('storm_enabled', v)}
            label="Следить за снежной бурей и показывать статус"
          />
          <Switch
            checked={form.storm_notify}
            disabled={saving}
            onChange={(v) => update('storm_notify', v)}
            label="Уведомления Windows о начале и конце снежной бури"
          />
        </div>
      </div>

      <div className="settings-section">
        <div className="section-label">Обновления</div>
        <div className="update-settings-row">
          <div className="update-settings-info">
            <div className="update-settings-title">{updateStatusTitle(updateView)}</div>
            <div className="update-settings-sub">
              {updateView.error
                ? updateView.error
                : updateView.lastCheckedAt
                  ? `Проверено: ${formatCheckTime(updateView.lastCheckedAt)}`
                  : `Установлена версия ${updateView.currentVersion}. Проверка выполняется при запуске и раз в сутки.`}
            </div>
          </div>
          <div className="update-settings-actions">
            {updateReady ? (
              <button
                type="button"
                className="btn btn-accent btn-compact"
                disabled={saving}
                onClick={onOpenUpdate}
              >
                {updateView.status === 'downloading'
                  ? 'Загрузка…'
                  : updateView.status === 'ready'
                    ? 'Установить обновление'
                    : `Обновление ${updateView.latestVersion}`}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-panel btn-compact"
              disabled={saving || updateBusy || checkingUpdates}
              onClick={() => void checkUpdates()}
            >
              {updateBusy || checkingUpdates ? (
                <span className="spinner" aria-hidden="true" />
              ) : (
                <Icon name="refresh" size={12} />
              )}
              Проверить
            </button>
            <button
              type="button"
              className="btn btn-panel btn-compact"
              disabled={saving}
              onClick={onOpenAbout}
            >
              О программе
            </button>
          </div>
        </div>
        <div className="switch-group update-switch-group">
          <Switch
            checked={form.auto_check_updates}
            disabled={saving}
            onChange={(v) => update('auto_check_updates', v)}
            label="Проверять обновления автоматически (при запуске и раз в сутки)"
          />
        </div>
      </div>

      <div className="settings-section settings-hwid">
        <div className="hwid-text">
          HWID: {hwid ? `${hwid.slice(0, 16)}…` : 'не вычислен'}
        </div>
        <button
          type="button"
          className="btn btn-panel btn-compact"
          disabled={saving || hwidBusy}
          onClick={() => void recomputeHwid()}
        >
          Пересчитать HWID
        </button>
      </div>
    </Modal>
  )
}
