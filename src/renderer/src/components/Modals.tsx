import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ConfigView,
  CosmeticState,
  CurrentExboInfo,
  ExternalLinkKind,
  ProfileView,
  SettingsInput,
  SteamChoice,
  SteamDialogState,
  UpdateView
} from '../../../shared/types'
import {
  CLASSIC_BACKGROUND_ID,
  DEFAULT_THEME_ID,
  FRAME_REWARDS,
  SNOWFALL_REWARDS,
  TITLE_REWARDS,
  customBackgroundValue,
  isCosmeticUnlocked,
  parseCustomBackgroundValue,
  rewardUnlockLabel
} from '../../../shared/cosmetics'
import {
  BACKGROUNDS,
  MAX_BACKGROUND_SOURCE_BYTES,
  MAX_CUSTOM_BACKGROUND_COUNT,
  backgroundById,
  invalidateCustomBackgroundUrl,
  loadCustomBackgroundUrl,
  peekCustomBackgroundUrl,
  prepareBackgroundJpeg
} from '../backgrounds'
import { THEMES, themeById, type ThemeDef } from '../themes'
import {
  ConfirmDialog,
  Field,
  Icon,
  Modal,
  Select,
  Spinner,
  StatusLine,
  Switch,
  type StatusTone
} from './ui'

interface LocalStatus {
  text: string
  tone: StatusTone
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

const ADD_TABS: Array<{ id: AddTab; label: string }> = [
  { id: 'current', label: 'Текущий лаунчер' },
  { id: 'password', label: 'Вход по паролю' },
  { id: 'session', label: 'Импорт сессии' }
]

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

  const switchTab = (next: AddTab): void => {
    if (working) return
    setTab(next)
    setStatus(null)
  }

  const run = async (kind: AddTab): Promise<void> => {
    if (working) return
    let workingText = 'Проверяю сессию…'
    if (kind === 'current') {
      if (info && !info.ok) {
        setStatus({ text: info.error || 'Аккаунт не найден.', tone: 'error' })
        return
      }
      workingText = 'Проверяю текущую сессию…'
    } else if (kind === 'password') {
      if (!login.trim() || !password) {
        setStatus({ text: 'Введите логин и пароль.', tone: 'error' })
        return
      }
      workingText = 'Выполняю вход…'
    } else {
      if (!sessionLogin.trim() || !sessionToken.trim()) {
        setStatus({ text: 'Введите логин и сессию.', tone: 'error' })
        return
      }
    }
    setWorking(true)
    setStatus({ text: workingText, tone: 'warn' })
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
      setStatus({ text: errorText(exc), tone: 'error' })
    }
  }

  const infoText = ((): string => {
    if (info === null) return 'Читаю реестр официального лаунчера…'
    if (!info.ok) return `Аккаунт не найден.\n${info.error || ''}`.trimEnd()
    const suffix = info.exists ? '\nУже есть в списке (будет обновлён).' : ''
    return `Логин:  ${info.login}\nСессия: ${info.sessionShort}${suffix}`
  })()

  const primaryLabel =
    tab === 'current'
      ? 'Импортировать аккаунт'
      : tab === 'password'
        ? 'Войти и добавить'
        : 'Проверить и добавить'

  return (
    <Modal
      title="Добавьте EXBO-аккаунт"
      subtitle="Все аккаунты используют одну установку Steam. Пароль необязателен и хранится только в зашифрованном виде."
      icon="user"
      size="md"
      onClose={onClose}
      className="modal-add"
      footer={
        <>
          <StatusLine status={status} />
          <button type="button" className="btn btn-secondary" disabled={working} onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className={`btn btn-primary${working ? ' busy' : ''}`}
            disabled={working}
            onClick={() => void run(tab)}
          >
            {working ? <Spinner size={14} /> : null}
            {primaryLabel}
          </button>
        </>
      }
    >
      <div className="tabs" role="tablist" aria-label="Способ добавления аккаунта">
        {ADD_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tab${tab === item.id ? ' active' : ''}`}
            disabled={working}
            onClick={() => switchTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'current' ? (
        <div className="tab-panel" role="tabpanel">
          <div className="tab-title">Импортировать аккаунт, под которым вы уже вошли</div>
          <p className="tab-text">
            Лаунчер прочитает EXBO_LOGIN и EXBO_SESSION из реестра официального лаунчера. Сам
            официальный лаунчер не изменяется.
          </p>
          <div className="info-box">{infoText}</div>
        </div>
      ) : null}

      {tab === 'password' ? (
        <form
          className="tab-panel"
          role="tabpanel"
          onSubmit={(e) => {
            e.preventDefault()
            void run('password')
          }}
        >
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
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
                className="btn btn-secondary"
                tabIndex={-1}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? 'Скрыть' : 'Показать'}
              </button>
            </div>
          </Field>
          <div className="tab-switch">
            <Switch
              checked={remember}
              disabled={working}
              onChange={setRemember}
              label="Запомнить пароль (шифрование Windows DPAPI)"
            />
          </div>
          <p className="field-hint tab-hint">
            Для аккаунтов с Google Authenticator или подтверждением по почте используйте импорт из
            официального лаунчера.
          </p>
        </form>
      ) : null}

      {tab === 'session' ? (
        <form
          className="tab-panel"
          role="tabpanel"
          onSubmit={(e) => {
            e.preventDefault()
            void run('session')
          }}
        >
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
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
        </form>
      ) : null}

      <Field
        className="steam-field"
        label="Steam-аккаунт"
        hint="Привязка необязательна — её можно изменить позже в редактировании профиля."
      >
        <Select
          value={steamValue}
          onChange={setSteamValue}
          ariaLabel="Steam-аккаунт"
          options={choices.map((choice) => ({ value: choice.value, label: choice.label }))}
          disabled={working}
        />
      </Field>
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
  const [confirmRemove, setConfirmRemove] = useState(false)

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
      setStatus({
        text: 'Введите пароль, чтобы включить «Запомнить пароль».',
        tone: 'error'
      })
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
      setStatus({ text: errorText(exc), tone: 'error' })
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
      setStatus({ text: errorText(exc), tone: 'error' })
    }
  }

  return (
    <>
      <Modal
        title={profile.name}
        subtitle={profile.login}
        icon="edit"
        size="md"
        onClose={onClose}
        className="modal-edit"
        footer={
          <>
            <button
              type="button"
              className="btn btn-danger"
              disabled={working}
              onClick={() => setConfirmRemove(true)}
            >
              <Icon name="trash" size={14} />
              Удалить
            </button>
            <StatusLine status={status} />
            <button
              type="button"
              className={`btn btn-primary${working ? ' busy' : ''}`}
              disabled={working}
              onClick={() => void save()}
            >
              {working ? <Spinner size={14} /> : null}
              Сохранить
            </button>
          </>
        }
      >
        <Field label="Новый пароль (необязательно)">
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
            ariaLabel="Steam-аккаунт"
            options={
              choices.length
                ? choices.map((choice) => ({ value: choice.value, label: choice.label }))
                : [{ value: '', label: 'Не привязывать Steam-аккаунт' }]
            }
          />
        </Field>
      </Modal>

      {confirmRemove ? (
        <ConfirmDialog
          title="Удалить аккаунт?"
          message={`Профиль ${profile.name} (${profile.login}) будет удалён с этого компьютера. Сохранённая сессия и пароль будут стёрты.`}
          confirmLabel="Удалить"
          cancelLabel="Отмена"
          danger
          icon="trash"
          onCancel={() => setConfirmRemove(false)}
          onConfirm={() => {
            setConfirmRemove(false)
            void remove()
          }}
        />
      ) : null}
    </>
  )
}

// ---------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------
const HELP_STEPS: Array<[string, string]> = [
  [
    'Добавьте EXBO-аккаунт',
    'Нажмите «+ Добавить аккаунт» в сайдбаре. Импортируйте текущий аккаунт из официального лаунчера, войдите по паролю или вставьте готовую сессию.'
  ],
  [
    'Выберите аккаунт',
    'Слева показаны все EXBO-аккаунты и сохранённые Steam-аккаунты. Нажмите на карточку — в нижнем доке появятся сведения о сессии, действия и журнал.'
  ],
  [
    'Нажмите «Играть»',
    'Лаунчер обновит сессию, при необходимости переключит Steam и запустит STALZONE. Повторный вход не нужен, а запущенный клиент закроется, если это включено в настройках.'
  ],
  [
    'Steam-аккаунты',
    'Сохранённые Steam-аккаунты находятся в разделе «Steam» слева. Кнопка запуска на карточке запускает игру под этим Steam-аккаунтом, а «Управление Steam» открывает окно для переключения, входа и привязки к EXBO-профилю.'
  ],
  [
    'Профиль STALZONE',
    'Кнопка «Профиль» в карточке аккаунта загружает персонажа, клан и статистику через официальный API. Для этого нужен токен API STALZONE в настройках.'
  ],
  [
    'Темы и фоны',
    'В «Настройки → Внешний вид» выбираются тема и фон, а также свой фон (JPG, PNG, WebP или BMP до 25 МБ). Свой фон обрабатывается и хранится только на этом компьютере.'
  ],
  [
    'Календарь «Январская вахта»',
    'С 1 по 31 января 2027 года по московскому времени открываются ежедневные награды: темы, фоны, рамки, титулы и снегопады. Забрать день можно онлайн, а полученная косметика работает и без сети.'
  ]
]

const HELP_SHORTCUTS: Array<{ label: string; keys: string[] }> = [
  { label: 'Играть выбранным аккаунтом', keys: ['Enter'] },
  { label: 'Обновить сессию', keys: ['F5'] },
  { label: 'Добавить аккаунт', keys: ['Ctrl', 'N'] },
  { label: 'Закрыть окно или меню', keys: ['Esc'] }
]

const HELP_NOTES: string[] = [
  'Пароли и сессии EXBO хранятся зашифрованными через Windows DPAPI и не покидают этот компьютер.',
  'Свой фон обрабатывается локально (до 2560×1440, без EXIF/GPS) и никуда не загружается.',
  'Календарь наград отправляет на rewards.kolaars.ru анонимный идентификатор устройства — без почты и EXBO-сессии; SteamID64 передаётся только при нажатии «Привязать Steam».'
]

export function HelpModal({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <Modal
      title="Как пользоваться"
      subtitle="Основы работы, горячие клавиши и приватность"
      icon="help"
      size="lg"
      onClose={onClose}
      className="modal-help"
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Понятно
          </button>
        </>
      }
    >
      <div className="help-steps">
        {HELP_STEPS.map(([title, text], index) => (
          <div className="help-step" key={title}>
            <span className="help-step-num" aria-hidden="true">
              {index + 1}
            </span>
            <div className="help-step-body">
              <div className="help-step-title">{title}</div>
              <div className="help-step-text">{text}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="help-section-title">Горячие клавиши</div>
      <div className="help-shortcuts">
        {HELP_SHORTCUTS.map((item) => (
          <div className="help-shortcut" key={item.label}>
            <span>{item.label}</span>
            <span className="help-keys">
              {item.keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </span>
          </div>
        ))}
      </div>

      <div className="help-notes">
        {HELP_NOTES.map((note) => (
          <div className="help-note" key={note}>
            <Icon name="info" size={13} />
            <span>{note}</span>
          </div>
        ))}
      </div>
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
        if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
      }
    },
    [mounted]
  )

  useEffect(() => {
    void reload()
  }, [reload])

  const accounts = state?.accounts ?? []
  const activeId = state?.activeId ?? ''
  const available = state?.available ?? false
  const selectedAccount = accounts.find((account) => account.steamid === selectedId) ?? null

  const switchAccount = async (): Promise<void> => {
    if (!selectedAccount || busy) return
    const account = selectedAccount
    setBusy(true)
    setStatus({ text: `Переключаю Steam на ${account.label}…`, tone: 'warn' })
    try {
      await window.exboswitch.steamSwitch(account.steamid)
      if (!mounted.current) return
      setStatus({ text: `Steam переключён на ${account.label}.`, tone: 'ok' })
      await reload(account.steamid)
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const prepareLogin = async (): Promise<void> => {
    setConfirmAdd(false)
    if (busy) return
    setBusy(true)
    setStatus({ text: 'Перезапускаю Steam на экране входа…', tone: 'warn' })
    try {
      await window.exboswitch.steamPrepareLogin()
      if (!mounted.current) return
      setStatus({
        text: 'Войдите в Steam, затем нажмите «Обновить». Новый аккаунт появится в списке.',
        tone: 'warn'
      })
      await reload()
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  const openSteam = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setStatus({ text: 'Открываю Steam…', tone: 'warn' })
    try {
      await window.exboswitch.steamOpenMain()
      if (!mounted.current) return
      setStatus({ text: 'Окно Steam открыто.', tone: 'ok' })
      await reload()
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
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
      setStatus({ text: result.message, tone: 'ok' })
      await reload(selectedAccount.steamid)
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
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
    <>
      <Modal
        title="Steam-аккаунты"
        subtitle="Выберите, под каким сохранённым аккаунтом входить в Steam. Сохранённые аккаунты переключаются без пароля; для нового нужен один обычный вход в Steam."
        icon="steam"
        size="md"
        onClose={onClose}
        className="modal-steam"
        footer={
          <>
            <StatusLine status={status} />
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Закрыть
            </button>
          </>
        }
      >
        <div className="steam-list" role="listbox" aria-label="Сохранённые Steam-аккаунты">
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
                  role="option"
                  aria-selected={isSelected}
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
                  {isActive ? <span className="steam-tag active">активный</span> : null}
                </button>
              )
            })
          )}
        </div>

        <div className="steam-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!selectedAccount || busy || !available}
            onClick={() => void switchAccount()}
          >
            Переключить
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy || !available}
            onClick={() => setConfirmAdd(true)}
          >
            <Icon name="plus" size={13} />
            Добавить аккаунт…
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy || !available}
            onClick={() => void refresh()}
          >
            <Icon name="refresh" size={12} />
            Обновить
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy || !available}
            onClick={() => void openSteam()}
          >
            <Icon name="external" size={12} />
            Открыть Steam
          </button>
        </div>

        <button
          type="button"
          className="link-btn"
          disabled={!linkEnabled || busy}
          onClick={() => void link()}
        >
          <Icon name="steam" size={14} />
          {linkLabel}
        </button>
        <div className="field-hint steam-hint">
          Запустить STALZONE через Steam можно кнопкой запуска на карточке Steam-аккаунта в левой
          панели: при необходимости лаунчер сам переключит Steam. Вход EXBO для этого не нужен.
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
    </>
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
            className="btn btn-ghost"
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
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void runCheck()}
            >
              Проверить снова
            </button>
            {canDownload ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void download()}
              >
                <Icon name="download" size={14} />
                Скачать обновление
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openExternal('latest', setActionError)}
              >
                <Icon name="external" size={13} />
                Открыть на GitHub
              </button>
            )}
          </>
        ) : null}
        {status === 'downloading' ? (
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Свернуть
          </button>
        ) : null}
        {status === 'ready' ? (
          <>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
              Позже
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => setConfirmInstall(true)}
            >
              <Icon name="refresh" size={14} />
              Установить и перезапустить
            </button>
          </>
        ) : null}
        {status === 'installing' ? (
          <button type="button" className="btn btn-primary" disabled>
            <Spinner size={14} />
            Перезапуск…
          </button>
        ) : null}
        {!showRelease ? (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => openExternal('latest', setActionError)}
            >
              <Icon name="external" size={13} />
              GitHub
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || updateBusy}
              onClick={() => void runCheck()}
            >
              {busy || status === 'checking' ? (
                <Spinner size={14} />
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
        icon={status === 'ready' ? 'check' : 'download'}
        size="md"
        onClose={onClose}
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
                className="btn btn-secondary btn-sm"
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
              <Spinner size={18} />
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
    <Modal
      title="О программе"
      icon="info"
      size="md"
      onClose={onClose}
      className="modal-about"
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Закрыть
          </button>
        </>
      }
    >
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
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenUpdate}>
              {update.status === 'ready' ? 'Установить' : 'Подробнее'}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={checkingNow}
            onClick={() => void check()}
          >
            {checkingNow ? <Spinner size={12} /> : <Icon name="refresh" size={12} />}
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
export interface AppearancePatch {
  theme?: string
  background?: string
  bg_dim?: number
  bg_blur?: number
  bg_muted?: boolean
  glass_panels?: boolean
  snow_effect?: string
  frame?: string
  title?: string
}

function useCustomBackgroundUrl(id: string | null): string {
  const [state, setState] = useState<{ id: string; url: string } | null>(() => {
    if (!id) return null
    const cached = peekCustomBackgroundUrl(id)
    return cached ? { id, url: cached } : null
  })

  useEffect(() => {
    if (!id) {
      setState(null)
      return
    }
    let alive = true
    const cached = peekCustomBackgroundUrl(id)
    if (cached) {
      setState({ id, url: cached })
      return
    }
    void loadCustomBackgroundUrl(id)
      .then((url) => {
        if (alive) setState({ id, url })
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [id])

  return state && state.id === id ? state.url : ''
}

function ThemeCardSwatch({ theme }: { theme: ThemeDef }): React.JSX.Element {
  const def = backgroundById(theme.backgroundId)
  return (
    <span
      className="theme-card-swatch"
      style={
        {
          backgroundImage: def
            ? `linear-gradient(180deg, ${theme.preview.bg}00 0%, ${theme.preview.bgSoft}dd 100%), ${def.preview}`
            : `linear-gradient(135deg, ${theme.preview.bg} 0%, ${theme.preview.bgSoft} 55%, ${theme.preview.panel} 100%)`,
          backgroundSize: def ? 'cover, cover' : undefined,
          backgroundPosition: def ? 'center, center' : undefined,
          backgroundColor: theme.preview.bg,
          '--theme-line': theme.preview.line
        } as React.CSSProperties
      }
    >
      <span className="theme-card-accent" style={{ background: theme.preview.accent }} />
      <span className="theme-card-line" />
      <span className="theme-card-line short" />
    </span>
  )
}

function CustomBackgroundThumb({ id }: { id: string }): React.JSX.Element {
  const url = useCustomBackgroundUrl(id)
  return (
    <span
      className="bg-card-thumb"
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
    >
      {url ? null : <Icon name="image" size={16} />}
    </span>
  )
}

function backgroundDisplayName(name: string): string {
  const base = String(name || '')
    .replace(/\.[^.]+$/, '')
    .trim()
  return base || 'Мой фон'
}

function previewFilter(blur: number, muted: boolean): string | undefined {
  const parts: string[] = []
  if (blur > 0) parts.push(`blur(${blur}px)`)
  if (muted) parts.push('saturate(0.5)', 'brightness(0.85)')
  return parts.length ? parts.join(' ') : undefined
}

function AppearancePreviewTile({
  themeId,
  backgroundImage,
  backgroundColor,
  bgDim,
  bgBlur,
  bgMuted,
  snow,
  frame,
  title,
  caption
}: {
  themeId: string
  backgroundImage: string
  backgroundColor: string
  bgDim: number
  bgBlur: number
  bgMuted: boolean
  snow: string
  frame: string
  title: string
  caption: string
}): React.JSX.Element {
  const titleReward = title ? TITLE_REWARDS.find((reward) => reward.id === title) : undefined
  return (
    <div className="appearance-preview" data-theme={themeId}>
      <div
        className="appearance-preview-bg"
        style={{
          backgroundImage: backgroundImage || undefined,
          backgroundColor,
          filter: previewFilter(bgBlur, bgMuted)
        }}
      />
      <div className="appearance-preview-dim" style={{ opacity: bgDim / 100 }} />
      <div className="appearance-preview-scrim" />
      <div className="appearance-preview-content">
        <div className="appearance-preview-top">
          <span className="appearance-preview-caption">{caption}</span>
          {snow ? <Icon name="snowflake" size={13} /> : null}
        </div>
        <div className="appearance-preview-panel">
          <span
            className="avatar avatar-sm avatar-active"
            data-frame={frame || undefined}
          >
            Д
          </span>
          <div className="appearance-preview-names">
            <span className="appearance-preview-name">Демо-аккаунт</span>
            {titleReward ? (
              <span className="detail-title" data-title={titleReward.id}>
                {titleReward.name}
              </span>
            ) : null}
          </div>
        </div>
        <div className="appearance-preview-dock" />
      </div>
    </div>
  )
}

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
  clear_stalzone_token: boolean
  emission_region: string
  emission_enabled: boolean
  emission_notify: boolean
  storm_region: string
  storm_enabled: boolean
  storm_notify: boolean
  auto_check_updates: boolean
  theme: string
  background: string
  bg_dim: number
  bg_blur: number
  bg_muted: boolean
  glass_panels: boolean
  snow_effect: string
  frame: string
  title: string
}

function initialForm(cfg: ConfigView, installRoot: string, cosmetics: CosmeticState): SettingsForm {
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
    stalzone_token: '',
    clear_stalzone_token: false,
    emission_region: normalizedEmission,
    emission_enabled: Boolean(cfg.emission_enabled),
    emission_notify: Boolean(cfg.emission_notify),
    storm_region: stormRegion,
    storm_enabled: Boolean(cfg.storm_enabled ?? true),
    storm_notify: Boolean(cfg.storm_notify ?? true),
    auto_check_updates: Boolean(cfg.auto_check_updates ?? true),
    theme: cfg.theme || DEFAULT_THEME_ID,
    background: cfg.background || 'theme',
    bg_dim: Math.max(0, Math.min(80, Math.round(Number(cfg.bg_dim || 0)))),
    bg_blur: Math.max(0, Math.min(24, Math.round(Number(cfg.bg_blur || 0)))),
    bg_muted: Boolean(cfg.bg_muted),
    glass_panels: Boolean(cfg.glass_panels),
    snow_effect: cfg.snow_effect || '',
    frame: cosmetics.frame || '',
    title: cosmetics.title || ''
  }
}

export function SettingsModal({
  config,
  cosmetics,
  installRoot,
  update: updateView,
  onPreviewAppearance,
  onOpenUpdate,
  onOpenAbout,
  onClose
}: {
  config: ConfigView
  cosmetics: CosmeticState
  installRoot: string
  update: UpdateView
  onPreviewAppearance: (patch: AppearancePatch | null) => void
  onOpenUpdate: () => void
  onOpenAbout: () => void
  onClose: () => void
}): React.JSX.Element {
  const mounted = useMounted()
  const initial = useMemo(
    () => initialForm(config, installRoot, cosmetics),
    [config, installRoot, cosmetics]
  )
  const [form, setForm] = useState<SettingsForm>(() =>
    initialForm(config, installRoot, cosmetics)
  )
  const [tokenVisible, setTokenVisible] = useState(false)
  const [hwid, setHwid] = useState(config.hwid || '')
  const [status, setStatus] = useState<LocalStatus | null>(null)
  const [saving, setSaving] = useState(false)
  const [hwidBusy, setHwidBusy] = useState(false)
  const [detecting, setDetecting] = useState(false)
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const [gameError, setGameError] = useState('')
  const [customBackgrounds, setCustomBackgrounds] = useState(config.custom_backgrounds)
  const [bgBusy, setBgBusy] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const updateBusy =
    updateView.status === 'checking' ||
    updateView.status === 'downloading' ||
    updateView.status === 'installing'
  const updateReady = updateHasRelease(updateView)
  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(initial), [form, initial])
  const unlocked = useMemo(() => new Set(cosmetics.unlocked), [cosmetics.unlocked])

  useEffect(() => {
    setCustomBackgrounds((prev) =>
      JSON.stringify(prev) === JSON.stringify(config.custom_backgrounds)
        ? prev
        : config.custom_backgrounds
    )
  }, [config.custom_backgrounds])

  useEffect(() => {
    onPreviewAppearance({
      theme: form.theme,
      background: form.background,
      bg_dim: form.bg_dim,
      bg_blur: form.bg_blur,
      bg_muted: form.bg_muted,
      glass_panels: form.glass_panels,
      snow_effect: form.snow_effect,
      frame: form.frame,
      title: form.title
    })
  }, [
    form.theme,
    form.background,
    form.bg_dim,
    form.bg_blur,
    form.bg_muted,
    form.glass_panels,
    form.snow_effect,
    form.frame,
    form.title,
    onPreviewAppearance
  ])

  useEffect(() => {
    return () => onPreviewAppearance(null)
  }, [onPreviewAppearance])

  const update = useCallback(<K extends keyof SettingsForm>(key: K, value: SettingsForm[K]): void => {
    setForm((prev) => ({ ...prev, [key]: value }))
    if (key === 'game_root') setGameError('')
  }, [])

  const reset = (): void => {
    if (saving) return
    setForm(initial)
    setGameError('')
    setStatus(null)
  }

  const resetToTheme = (): void => {
    if (saving) return
    setForm((prev) => ({
      ...prev,
      background: 'theme',
      bg_dim: 0,
      bg_blur: 0,
      bg_muted: false,
      glass_panels: false
    }))
  }

  const importBackground = async (name: string, bytes: Uint8Array): Promise<void> => {
    if (saving || bgBusy) return
    if (customBackgrounds.length >= MAX_CUSTOM_BACKGROUND_COUNT) {
      setStatus({
        text: `Можно хранить не больше ${MAX_CUSTOM_BACKGROUND_COUNT} своих фонов. Удалите один из существующих.`,
        tone: 'error'
      })
      return
    }
    setBgBusy(true)
    setStatus({ text: 'Обрабатываю изображение…', tone: 'warn' })
    try {
      const prepared = await prepareBackgroundJpeg({ bytes })
      const entries = await window.exboswitch.saveBackground({
        name: backgroundDisplayName(name),
        bytes: prepared.bytes,
        suggested_dim: prepared.suggested_dim
      })
      if (!mounted.current) return
      setCustomBackgrounds(entries)
      const added = entries[entries.length - 1]
      if (added) {
        setForm((prev) => ({
          ...prev,
          background: customBackgroundValue(added.id),
          bg_dim: added.suggested_dim,
          bg_blur: 0
        }))
        setStatus({ text: `Фон «${added.name}» добавлен.`, tone: 'ok' })
      }
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
    } finally {
      if (mounted.current) setBgBusy(false)
    }
  }

  const pickBackground = async (): Promise<void> => {
    if (saving || bgBusy) return
    if (customBackgrounds.length >= MAX_CUSTOM_BACKGROUND_COUNT) {
      setStatus({
        text: `Можно хранить не больше ${MAX_CUSTOM_BACKGROUND_COUNT} своих фонов. Удалите один из существующих.`,
        tone: 'error'
      })
      return
    }
    try {
      const picked = await window.exboswitch.pickBackgroundImage()
      if (!picked) return
      await importBackground(picked.name, picked.bytes)
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
    }
  }

  const deleteCustomBackground = async (id: string): Promise<void> => {
    if (saving || bgBusy) return
    setBgBusy(true)
    try {
      const entries = await window.exboswitch.deleteBackground(id)
      if (!mounted.current) return
      invalidateCustomBackgroundUrl(id)
      setCustomBackgrounds(entries)
      const value = customBackgroundValue(id)
      setForm((prev) => (prev.background === value ? { ...prev, background: 'theme' } : prev))
      setStatus({ text: 'Свой фон удалён.', tone: 'ok' })
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
    } finally {
      if (mounted.current) setBgBusy(false)
    }
  }

  const handleBackgroundDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setDragOver(false)
    if (saving || bgBusy) return
    const file = event.dataTransfer.files?.[0]
    if (!file) return
    if (file.size > MAX_BACKGROUND_SOURCE_BYTES) {
      setStatus({ text: 'Файл слишком большой: максимум 25 МБ.', tone: 'error' })
      return
    }
    void file
      .arrayBuffer()
      .then((buffer) => importBackground(file.name, new Uint8Array(buffer)))
      .catch((exc) => {
        if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
      })
  }

  const previewTheme = themeById(form.theme)
  const previewCustomId = parseCustomBackgroundValue(form.background)
  const previewCustomUrl = useCustomBackgroundUrl(previewCustomId)
  const previewBg = useMemo(() => {
    if (form.background === 'theme') {
      const def = backgroundById(previewTheme.backgroundId)
      return {
        image: def?.preview || '',
        color: def?.color || previewTheme.preview.bg,
        label: def?.name || 'фон темы'
      }
    }
    if (previewCustomId) {
      const entry = customBackgrounds.find((item) => item.id === previewCustomId)
      return {
        image: previewCustomUrl ? `url("${previewCustomUrl}")` : '',
        color: previewTheme.preview.bg,
        label: entry?.name || 'Свой фон'
      }
    }
    const def = backgroundById(form.background)
    return {
      image: def?.preview || '',
      color: def?.color || previewTheme.preview.bg,
      label: def?.name || 'Фон'
    }
  }, [form.background, previewTheme, previewCustomId, previewCustomUrl, customBackgrounds])

  const themeBackgroundPreview = backgroundById(
    themeById(form.theme).backgroundId
  )
  const unlockedBackgrounds = useMemo(
    () =>
      BACKGROUNDS.filter(
        (def) =>
          def.id === CLASSIC_BACKGROUND_ID || isCosmeticUnlocked(def.id, unlocked)
      ),
    [unlocked]
  )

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
      setStatus({ text: errorText(exc), tone: 'error' })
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
      setStatus({ text: errorText(exc), tone: 'error' })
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
        setStatus({ text: `Найдено: ${found}`, tone: 'ok' })
      } else {
        setStatus({ text: 'Автоматически найти STALZONE не удалось.', tone: 'error' })
      }
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
    } finally {
      if (mounted.current) setDetecting(false)
    }
  }

  const recomputeHwid = async (): Promise<void> => {
    if (hwidBusy) return
    setHwidBusy(true)
    setStatus({ text: 'Вычисляю аппаратный ID…', tone: 'warn' })
    try {
      const result = await window.exboswitch.recomputeHwid()
      if (!mounted.current) return
      setHwid(result.value)
      setStatus({ text: `HWID: ${result.value}`, tone: 'ok' })
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
    } finally {
      if (mounted.current) setHwidBusy(false)
    }
  }

  const checkUpdates = async (): Promise<void> => {
    if (checkingUpdates || updateBusy) return
    setCheckingUpdates(true)
    setStatus({ text: 'Проверяю обновления…', tone: 'warn' })
    try {
      const view = await window.exboswitch.checkForUpdates()
      if (!mounted.current) return
      if (view.status === 'available') {
        setStatus({ text: `Доступно обновление ${view.latestVersion}.`, tone: 'warn' })
      } else if (view.status === 'up-to-date') {
        setStatus({ text: `Установлена последняя версия ${view.currentVersion}.`, tone: 'ok' })
      } else if (view.status === 'error') {
        setStatus({ text: view.error || 'Не удалось проверить обновления.', tone: 'error' })
      } else {
        setStatus({ text: updateStatusTitle(view), tone: 'muted' })
      }
    } catch (exc) {
      if (mounted.current) setStatus({ text: errorText(exc), tone: 'error' })
    } finally {
      if (mounted.current) setCheckingUpdates(false)
    }
  }

  const save = async (): Promise<void> => {
    if (saving) return
    setSaving(true)
    setGameError('')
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
        stalzone_token: form.clear_stalzone_token ? '' : form.stalzone_token.trim(),
        clear_stalzone_token: form.clear_stalzone_token,
        emission_region: form.emission_region,
        emission_enabled: form.emission_enabled,
        emission_notify: form.emission_notify,
        storm_region: form.storm_region,
        storm_enabled: form.storm_enabled,
        storm_notify: form.storm_notify,
        auto_check_updates: form.auto_check_updates,
        theme: form.theme,
        background: form.background,
        bg_dim: form.bg_dim,
        bg_blur: form.bg_blur,
        bg_muted: form.bg_muted,
        glass_panels: form.glass_panels,
        snow_effect: form.snow_effect,
        frame: form.frame,
        title: form.title
      }
      await window.exboswitch.saveSettings(input)
      if (!mounted.current) return
      onClose()
    } catch (exc) {
      if (!mounted.current) return
      const message = errorText(exc)
      setSaving(false)
      setStatus({ text: message, tone: 'error' })
      if (/stalzone|папк|bin_ru|assets/i.test(message)) setGameError(message)
    }
  }

  return (
    <Modal
      title="Настройки"
      subtitle="Запуск игры, Steam, мониторинг событий, внешний вид и обновления"
      icon="settings"
      size="lg"
      onClose={onClose}
      className="modal-settings"
      footer={
        <>
          <StatusLine status={status} />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={saving || !dirty}
            onClick={reset}
          >
            Сбросить
          </button>
          <button
            type="button"
            className={`btn btn-primary${saving ? ' busy' : ''}`}
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? <Spinner size={14} /> : null}
            Сохранить
          </button>
        </>
      }
    >
      <div className="settings-section">
        <div className="section-label">
          <Icon name="palette" size={13} />
          Внешний вид
        </div>

        <AppearancePreviewTile
          themeId={form.theme}
          backgroundImage={previewBg.image}
          backgroundColor={previewBg.color}
          bgDim={form.bg_dim}
          bgBlur={form.bg_blur}
          bgMuted={form.bg_muted}
          snow={form.snow_effect}
          frame={form.frame}
          title={form.title}
          caption={`${previewTheme.name} · ${previewBg.label}`}
        />

        <div className="appearance-block">
          <div className="appearance-block-head">
            <span className="appearance-block-title">Тема оформления</span>
            <span className="appearance-block-hint">{previewTheme.name}</span>
          </div>
          <div className="theme-grid" role="group" aria-label="Тема оформления">
            {THEMES.map((theme) => {
              const locked = !isCosmeticUnlocked(theme.id, unlocked)
              const selected = form.theme === theme.id
              return (
                <button
                  key={theme.id}
                  type="button"
                  className={`theme-card${selected ? ' selected' : ''}`}
                  disabled={saving || locked}
                  aria-pressed={selected}
                  title={
                    locked ? 'Откроется в календаре «Январская вахта»' : theme.description
                  }
                  onClick={() => update('theme', theme.id)}
                >
                  <ThemeCardSwatch theme={theme} />
                  <span className="theme-card-row">
                    <span className="theme-card-name">{theme.name}</span>
                    {locked ? (
                      <span className="theme-card-lock" aria-hidden="true">
                        <Icon name="lock" size={11} />
                      </span>
                    ) : selected ? (
                      <span className="theme-card-check" aria-hidden="true">
                        <Icon name="check" size={12} />
                      </span>
                    ) : null}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="appearance-block">
          <div className="appearance-block-head">
            <span className="appearance-block-title">Фон</span>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              disabled={saving}
              onClick={resetToTheme}
            >
              Сбросить к теме
            </button>
          </div>
          <div className="bg-grid" role="group" aria-label="Фон">
            <button
              type="button"
              className={`bg-card${form.background === 'theme' ? ' selected' : ''}`}
              disabled={saving}
              aria-pressed={form.background === 'theme'}
              title="Фон выбранной темы"
              onClick={() => update('background', 'theme')}
            >
              <span
                className="bg-card-thumb"
                style={
                  themeBackgroundPreview
                    ? {
                        backgroundImage: themeBackgroundPreview.preview,
                        backgroundColor: themeBackgroundPreview.color
                      }
                    : undefined
                }
              >
                {form.background === 'theme' ? (
                  <span className="bg-card-badge">Тема</span>
                ) : null}
              </span>
              <span className="bg-card-name">Как в теме</span>
            </button>
            {unlockedBackgrounds.map((def) => {
              const selected = form.background === def.id
              return (
                <button
                  key={def.id}
                  type="button"
                  className={`bg-card${selected ? ' selected' : ''}`}
                  disabled={saving}
                  aria-pressed={selected}
                  title={def.description}
                  onClick={() => update('background', def.id)}
                >
                  <span
                    className="bg-card-thumb"
                    style={{
                      backgroundImage: def.preview,
                      backgroundColor: def.color
                    }}
                  />
                  <span className="bg-card-name">{def.name}</span>
                </button>
              )
            })}
            {customBackgrounds.map((entry) => {
              const value = customBackgroundValue(entry.id)
              const selected = form.background === value
              return (
                <div className="bg-card-wrap" key={entry.id}>
                  <button
                    type="button"
                    className={`bg-card${selected ? ' selected' : ''}`}
                    disabled={saving}
                    aria-pressed={selected}
                    title={`${entry.name} · ${entry.width}×${entry.height}`}
                    onClick={() => update('background', value)}
                  >
                    <CustomBackgroundThumb id={entry.id} />
                    <span className="bg-card-name">{entry.name}</span>
                  </button>
                  <button
                    type="button"
                    className="bg-card-delete"
                    disabled={saving || bgBusy}
                    aria-label={`Удалить фон ${entry.name}`}
                    title="Удалить свой фон"
                    onClick={(e) => {
                      e.stopPropagation()
                      void deleteCustomBackground(entry.id)
                    }}
                  >
                    <Icon name="trash" size={12} />
                  </button>
                </div>
              )
            })}
          </div>

          <div
            className={`bg-drop${dragOver ? ' over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              if (!saving && !bgBusy) setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleBackgroundDrop}
          >
            <div className="bg-drop-text">
              Свой фон: JPG, PNG, WebP или BMP до 25 МБ. Перетащите файл сюда или выберите на
              диске. Хранится локально, до {MAX_CUSTOM_BACKGROUND_COUNT} изображений.
            </div>
            <button
              type="button"
              className={`btn btn-secondary btn-sm${bgBusy ? ' busy' : ''}`}
              disabled={
                saving || bgBusy || customBackgrounds.length >= MAX_CUSTOM_BACKGROUND_COUNT
              }
              onClick={() => void pickBackground()}
            >
              {bgBusy ? <Spinner size={12} /> : <Icon name="upload" size={12} />}
              Загрузить
            </button>
          </div>
        </div>

        <div className="appearance-sliders">
          <Field label="Затемнение фона">
            <div className="range-row">
              <input
                className="range"
                type="range"
                aria-label="Затемнение фона"
                min={0}
                max={80}
                step={1}
                value={form.bg_dim}
                disabled={saving}
                onChange={(e) => update('bg_dim', Number(e.target.value))}
              />
              <span className="range-value">{form.bg_dim}%</span>
            </div>
          </Field>
          <Field label="Размытие фона">
            <div className="range-row">
              <input
                className="range"
                type="range"
                aria-label="Размытие фона"
                min={0}
                max={24}
                step={1}
                value={form.bg_blur}
                disabled={saving}
                onChange={(e) => update('bg_blur', Number(e.target.value))}
              />
              <span className="range-value">{form.bg_blur} px</span>
            </div>
          </Field>
        </div>

        <div className="switch-group">
          <Switch
            checked={form.bg_muted}
            disabled={saving}
            onChange={(v) => update('bg_muted', v)}
            label="Приглушить цвета фона"
          />
          <Switch
            checked={form.glass_panels}
            disabled={saving}
            onChange={(v) => update('glass_panels', v)}
            label="Стеклянные панели"
            description="Боковая панель, док и модалки становятся полупрозрачными с размытием фона."
          />
        </div>

        <div className="appearance-block">
          <div className="appearance-block-head">
            <span className="appearance-block-title">Рамка аватара</span>
          </div>
          <div className="appearance-picker" role="group" aria-label="Рамка аватара">
            <button
              type="button"
              className={`appearance-chip${form.frame === '' ? ' selected' : ''}`}
              disabled={saving}
              aria-pressed={form.frame === ''}
              onClick={() => update('frame', '')}
            >
              <span className="appearance-chip-icon">
                <Icon name="user" size={13} />
              </span>
              <span className="appearance-chip-label">Без рамки</span>
            </button>
            {FRAME_REWARDS.map((reward) => {
              const locked = !isCosmeticUnlocked(reward.id, unlocked)
              const selected = form.frame === reward.id
              return (
                <button
                  key={reward.id}
                  type="button"
                  className={`appearance-chip${selected ? ' selected' : ''}`}
                  disabled={saving || locked}
                  aria-pressed={selected}
                  title={
                    locked
                      ? `Откроется в календаре: ${rewardUnlockLabel(reward)}`
                      : reward.description
                  }
                  onClick={() => update('frame', reward.id)}
                >
                  <span className="avatar avatar-sm avatar-active" data-frame={reward.id}>
                    А
                  </span>
                  <span className="appearance-chip-label">{reward.name}</span>
                  {locked ? (
                    <span className="appearance-chip-icon" aria-hidden="true">
                      <Icon name="lock" size={11} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>

        <div className="appearance-block">
          <div className="appearance-block-head">
            <span className="appearance-block-title">Титул</span>
          </div>
          <div className="appearance-picker" role="group" aria-label="Титул">
            <button
              type="button"
              className={`appearance-chip${form.title === '' ? ' selected' : ''}`}
              disabled={saving}
              aria-pressed={form.title === ''}
              onClick={() => update('title', '')}
            >
              <span className="appearance-chip-icon">
                <Icon name="star" size={13} />
              </span>
              <span className="appearance-chip-label">Без титула</span>
            </button>
            {TITLE_REWARDS.map((reward) => {
              const locked = !isCosmeticUnlocked(reward.id, unlocked)
              const selected = form.title === reward.id
              return (
                <button
                  key={reward.id}
                  type="button"
                  className={`appearance-chip${selected ? ' selected' : ''}`}
                  disabled={saving || locked}
                  aria-pressed={selected}
                  title={
                    locked
                      ? `Откроется в календаре: ${rewardUnlockLabel(reward)}`
                      : reward.description
                  }
                  onClick={() => update('title', reward.id)}
                >
                  <span className="detail-title" data-title={reward.id}>
                    {reward.name}
                  </span>
                  {locked ? (
                    <span className="appearance-chip-icon" aria-hidden="true">
                      <Icon name="lock" size={11} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>

        <div className="appearance-block">
          <div className="appearance-block-head">
            <span className="appearance-block-title">Снегопад</span>
          </div>
          <div className="appearance-picker" role="group" aria-label="Снегопад">
            <button
              type="button"
              className={`appearance-chip${form.snow_effect === '' ? ' selected' : ''}`}
              disabled={saving}
              aria-pressed={form.snow_effect === ''}
              onClick={() => update('snow_effect', '')}
            >
              <span className="appearance-chip-icon">
                <Icon name="snowflake" size={13} />
              </span>
              <span className="appearance-chip-label">Без снега</span>
            </button>
            {SNOWFALL_REWARDS.map((reward) => {
              const locked = !isCosmeticUnlocked(reward.id, unlocked)
              const selected = form.snow_effect === reward.id
              return (
                <button
                  key={reward.id}
                  type="button"
                  className={`appearance-chip${selected ? ' selected' : ''}`}
                  disabled={saving || locked}
                  aria-pressed={selected}
                  title={
                    locked
                      ? `Откроется в календаре: ${rewardUnlockLabel(reward)}`
                      : reward.description
                  }
                  onClick={() => update('snow_effect', reward.id)}
                >
                  <span className="appearance-chip-icon">
                    <Icon name="snowflake" size={13} />
                  </span>
                  <span className="appearance-chip-label">{reward.name}</span>
                  {locked ? (
                    <span className="appearance-chip-icon" aria-hidden="true">
                      <Icon name="lock" size={11} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>

        <p className="field-hint section-hint">
          Косметика открывается в календаре «Январская вахта». Заблокированные награды
          отмечены замком и не применяются.
        </p>
      </div>

      <div className="settings-section">
        <div className="section-label">
          <Icon name="folder" size={13} />
          Игра и запуск
        </div>

        <Field label="Папка игры STALZONE" error={gameError || undefined}>
          <div className="input-row">
            <input
              className="input"
              value={form.game_root}
              disabled={saving}
              aria-invalid={Boolean(gameError)}
              placeholder="E:\Steam\steamapps\common\STALZONE"
              onChange={(e) => update('game_root', e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary"
              disabled={saving}
              onClick={() => void browseGame()}
            >
              Обзор
            </button>
            <button
              type="button"
              className={`btn btn-secondary${detecting ? ' busy' : ''}`}
              disabled={saving || detecting}
              onClick={() => void detectGame()}
            >
              {detecting ? <Spinner size={13} /> : null}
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
              className="btn btn-secondary"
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
              aria-label="Размер памяти (МБ)"
              min={MEMORY_MIN}
              max={MEMORY_MAX}
              step={MEMORY_STEP}
              value={form.memory_mb}
              disabled={saving}
              onChange={(e) => update('memory_mb', Number(e.target.value))}
            />
            <span className="range-value">{form.memory_mb} МБ</span>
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
        </div>
      </div>

      <div className="settings-section">
        <div className="section-label">
          <Icon name="steam" size={13} />
          Steam
        </div>
        <div className="switch-group">
          <Switch
            checked={form.auto_switch_steam}
            disabled={saving}
            onChange={(v) => update('auto_switch_steam', v)}
            label="Автоматически переключать Steam перед игрой"
            description="Если Steam открыт под другим аккаунтом, лаунчер переключит его перед запуском."
          />
        </div>
        <p className="field-hint section-hint">
          Сохранённые Steam-аккаунты показаны в разделе «Steam» слева: кнопка запуска на карточке
          запускает STALZONE через Steam. Переключение, вход и привязка к EXBO-профилю — в окне
          «Управление Steam» (чип Steam в шапке или кнопка в сайдбаре).
        </p>
      </div>

      <div className="settings-section">
        <div className="section-label">
          <Icon name="zap" size={13} />
          STALZONE и мониторинг
        </div>

        <Field
          label="Токен API STALZONE (статус выброса)"
          hint={
            config.has_stalzone_token
              ? 'Нужен для запроса eapi.stalzone.net/{регион}/emission и профиля персонажа. Токен хранится в защищённом хранилище Windows (DPAPI) и не показывается повторно.'
              : 'Нужен для запроса eapi.stalzone.net/{регион}/emission и профиля персонажа. Токен хранится в защищённом хранилище Windows (DPAPI).'
          }
        >
          <div className="input-row">
            <input
              className="input mono"
              type={tokenVisible ? 'text' : 'password'}
              value={form.stalzone_token}
              disabled={saving || form.clear_stalzone_token}
              placeholder={
                form.clear_stalzone_token
                  ? 'Токен будет удалён при сохранении'
                  : config.has_stalzone_token
                    ? 'Токен сохранён — введите новый, чтобы заменить'
                    : 'eyJ...'
              }
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => update('stalzone_token', e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary"
              tabIndex={-1}
              onClick={() => setTokenVisible((v) => !v)}
            >
              {tokenVisible ? 'Скрыть' : 'Показать'}
            </button>
            {config.has_stalzone_token ? (
              <button
                type="button"
                className="btn btn-danger"
                tabIndex={-1}
                disabled={saving}
                onClick={() => {
                  update('stalzone_token', '')
                  update('clear_stalzone_token', !form.clear_stalzone_token)
                }}
              >
                {form.clear_stalzone_token ? 'Оставить токен' : 'Удалить токен'}
              </button>
            ) : null}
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
          <Field label="Регион снежной бури (Lunar)">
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

        <div className="switch-group">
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
        <div className="section-label">
          <Icon name="download" size={13} />
          Обновления
        </div>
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
                className="btn btn-primary btn-sm"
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
              className="btn btn-secondary btn-sm"
              disabled={saving || updateBusy || checkingUpdates}
              onClick={() => void checkUpdates()}
            >
              {updateBusy || checkingUpdates ? (
                <Spinner size={12} />
              ) : (
                <Icon name="refresh" size={12} />
              )}
              Проверить
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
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
        <div className="hwid-text">HWID: {hwid ? `${hwid.slice(0, 16)}…` : 'не вычислен'}</div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={saving || hwidBusy}
          onClick={() => void recomputeHwid()}
        >
          {hwidBusy ? <Spinner size={12} /> : null}
          Пересчитать HWID
        </button>
      </div>
    </Modal>
  )
}
