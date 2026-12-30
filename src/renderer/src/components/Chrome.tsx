import React, { useCallback, useEffect, useRef, useState } from 'react'
import type {
  AppSnapshot,
  BusyAction,
  EmissionView,
  LogEntry,
  ProfileView,
  SteamDialogState,
  StormView,
  UpdateView
} from '../../../shared/types'
import { rewardById } from '../../../shared/cosmetics'
import { Icon, Tip } from './ui'

// ---------------------------------------------------------------------------
// Unified header: custom title bar + status chips + actions + window controls
// ---------------------------------------------------------------------------
interface UpdatePill {
  label: string
  tone: 'accent' | 'green'
  busy: boolean
  tip: string
}

function updatePillFor(update: UpdateView): UpdatePill | null {
  if (update.status === 'available' && !update.skipped) {
    return {
      label: `Доступно v${update.latestVersion}`,
      tone: 'accent',
      busy: false,
      tip: 'Доступно новое обновление ExboSwitch. Нажмите, чтобы посмотреть изменения.'
    }
  }
  if (update.status === 'downloading') {
    const percent =
      update.totalBytes > 0
        ? Math.min(100, Math.round((update.downloadedBytes / update.totalBytes) * 100))
        : 0
    return {
      label: update.totalBytes > 0 ? `Загрузка ${percent}%` : 'Загрузка…',
      tone: 'accent',
      busy: true,
      tip: 'Идёт загрузка обновления. Нажмите, чтобы открыть подробности.'
    }
  }
  if (update.status === 'ready') {
    return {
      label: 'Обновление готово',
      tone: 'green',
      busy: false,
      tip: 'Обновление загружено и проверено. Нажмите, чтобы установить и перезапустить лаунчер.'
    }
  }
  if (update.status === 'installing') {
    return {
      label: 'Установка…',
      tone: 'green',
      busy: true,
      tip: 'Лаунчер перезапустится автоматически.'
    }
  }
  return null
}

export function TitleBar({
  snapshot,
  onHelp,
  onSettings,
  onCalendar,
  onSteamClick,
  onUpdate,
  onAbout
}: {
  snapshot: AppSnapshot
  onHelp: () => void
  onSettings: () => void
  onCalendar: () => void
  onSteamClick: () => void
  onUpdate: () => void
  onAbout: () => void
}): React.JSX.Element {
  const { chips, version } = snapshot
  const updatePill = updatePillFor(snapshot.update)
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    let alive = true
    window.exboswitch
      .isWindowMaximized()
      .then((value) => {
        if (alive) setMaximized(value)
      })
      .catch(() => undefined)
    const off = window.exboswitch.onWindowMaximized((value) => setMaximized(value))
    return () => {
      alive = false
      off()
    }
  }, [])

  const toggleMaximize = useCallback(() => {
    void window.exboswitch
      .windowToggleMaximize()
      .then((value) => setMaximized(value))
      .catch(() => undefined)
  }, [])

  const handleDoubleClick = (event: React.MouseEvent<HTMLElement>): void => {
    const target = event.target as HTMLElement | null
    if (target?.closest('button, a, input, select, textarea, [data-no-drag]')) return
    toggleMaximize()
  }

  return (
    <header className="titlebar" onDoubleClick={handleDoubleClick}>
      <div className="brand">
        <img className="brand-logo" src="icon.ico" alt="" draggable={false} />
        <span className="brand-name">EXBO Switch</span>
        <button
          type="button"
          className="version-pill"
          onClick={onAbout}
          title="О программе"
          aria-label={`О программе ExboSwitch ${version}`}
        >
          v{version}
        </button>
        {updatePill ? (
          <Tip text={updatePill.tip}>
            <button
              type="button"
              className={`update-pill update-pill-${updatePill.tone}${
                updatePill.busy ? ' update-pill-busy' : ''
              }`}
              onClick={onUpdate}
            >
              {updatePill.busy ? (
                <span className="spinner update-pill-spinner" aria-hidden="true" />
              ) : (
                <Icon name="download" size={12} />
              )}
              <span>{updatePill.label}</span>
            </button>
          </Tip>
        ) : null}
      </div>

      <div className="top-chips">
        <Tip text="Установка STALZONE найдена и готова к запуску.">
          <div className="chip">
            <span className="chip-dot" style={{ background: chips.game.color }} />
            {chips.game.text.replace(/^●\s+/, '')}
          </div>
        </Tip>
        <Tip text="Аппаратный ID компьютера для входа в EXBO. Пересчитывается в настройках.">
          <div className="chip">
            <span className="chip-dot" style={{ background: chips.hwid.color }} />
            {chips.hwid.text.replace(/^●\s+/, '')}
          </div>
        </Tip>
        <Tip text="Steam-аккаунты: переключение, привязка и добавление нового аккаунта.">
          <button type="button" className="chip chip-btn" onClick={onSteamClick}>
            <span className="chip-dot" style={{ background: chips.steam.color }} />
            {chips.steam.text.replace(/^●\s+/, '')}
          </button>
        </Tip>
      </div>

      <div className="top-actions">
        <Tip
          text={
            snapshot.rewards.availableDay
              ? `Календарь «Январская вахта»: доступна награда за ${snapshot.rewards.availableDay} января.`
              : 'Календарь «Январская вахта»: ежедневные награды с 1 по 31 января 2027.'
          }
        >
          <button
            type="button"
            className="btn btn-ghost btn-sm top-btn top-btn-calendar"
            onClick={onCalendar}
          >
            <Icon name="calendar" size={15} />
            <span className="top-btn-label">Календарь</span>
            {snapshot.rewards.availableDay ? (
              <span className="top-btn-dot" aria-label="Есть доступная награда" />
            ) : null}
          </button>
        </Tip>
        <Tip text="Как пользоваться лаунчером: 4 шага и горячие клавиши.">
          <button type="button" className="btn btn-ghost btn-sm top-btn" onClick={onHelp}>
            <Icon name="help" size={15} />
            <span className="top-btn-label">Помощь</span>
          </button>
        </Tip>
        <Tip text="Настройки: папка игры, память, API, выброс, снежная буря, Steam и уведомления.">
          <button type="button" className="btn btn-ghost btn-sm top-btn" onClick={onSettings}>
            <Icon name="settings" size={15} />
            <span className="top-btn-label">Настройки</span>
          </button>
        </Tip>
      </div>

      <div className="window-controls" data-no-drag>
        <button
          type="button"
          className="window-btn"
          onClick={() => void window.exboswitch.windowMinimize().catch(() => undefined)}
          aria-label="Свернуть окно"
          title="Свернуть"
        >
          <Icon name="windowMinimize" size={15} />
        </button>
        <button
          type="button"
          className="window-btn"
          onClick={toggleMaximize}
          aria-label={maximized ? 'Восстановить окно' : 'Развернуть окно'}
          title={maximized ? 'Восстановить' : 'Развернуть'}
        >
          <Icon name={maximized ? 'windowRestore' : 'windowMaximize'} size={14} />
        </button>
        <button
          type="button"
          className="window-btn close"
          onClick={() => void window.exboswitch.windowClose().catch(() => undefined)}
          aria-label="Закрыть окно"
          title="Закрыть"
        >
          <Icon name="windowClose" size={15} />
        </button>
      </div>
    </header>
  )
}

// ---------------------------------------------------------------------------
// Status tiles (emission / storm)
// ---------------------------------------------------------------------------
function StatusTile({
  view,
  onClick,
  tip
}: {
  view: EmissionView | StormView
  onClick: () => void
  tip: string
}): React.JSX.Element {
  const style = {
    '--tile-bg': view.barBg,
    '--tile-border': view.barBorder,
    '--tile-state': view.stateColor,
    '--tile-detail': view.detailColor,
    '--tile-updated': view.updatedColor
  } as React.CSSProperties
  return (
    <Tip text={view.tooltip || tip} block>
      <button type="button" className="status-tile" style={style} onClick={onClick}>
        <div className="tile-head">
          <span className="tile-state">{view.stateText}</span>
          <span className="tile-updated">{view.updatedText}</span>
          <span className="tile-refresh" aria-hidden="true">
            <Icon name="refresh" size={13} />
          </span>
        </div>
        <div className="tile-detail">{view.detailText}</div>
      </button>
    </Tip>
  )
}

export function StatusTiles({
  emission,
  storm,
  onEmissionClick,
  onStormClick
}: {
  emission: EmissionView
  storm: StormView
  onEmissionClick: () => void
  onStormClick: () => void
}): React.JSX.Element {
  return (
    <div className="status-tiles">
      <StatusTile
        view={emission}
        onClick={onEmissionClick}
        tip="Статус выброса в STALZONE. Нажмите, чтобы обновить данные."
      />
      <StatusTile
        view={storm}
        onClick={onStormClick}
        tip="Статус снежной бури. Нажмите, чтобы обновить данные."
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Wordmark (typographic lockup over the hero art)
// ---------------------------------------------------------------------------
export function Wordmark(): React.JSX.Element {
  return (
    <div className="wordmark" aria-hidden="true">
      <div className="wordmark-row">
        <span className="wordmark-title">STALZONE</span>
        <span className="wordmark-slashes">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div className="wordmark-tag">
        Выберите аккаунт и нажмите «Играть» — сессия обновится автоматически
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------
export function Sidebar({
  profiles,
  busy,
  busyAction,
  steam,
  steamError,
  runningViaSteam,
  runningSteamId,
  busySteamId,
  frame,
  onSelect,
  onPlay,
  onEdit,
  onAdd,
  onImportCurrent,
  onContextMenu,
  onSteamPlay,
  onSteamContextMenu,
  onSteamManage
}: {
  profiles: ProfileView[]
  busy: boolean
  busyAction: BusyAction
  steam: SteamDialogState
  steamError: boolean
  runningViaSteam: boolean
  runningSteamId: string
  busySteamId: string
  frame: string
  onSelect: (login: string) => void
  onPlay: (login: string) => void
  onEdit: (login: string) => void
  onAdd: () => void
  onImportCurrent: () => void
  onContextMenu: (login: string, x: number, y: number) => void
  onSteamPlay: (steamid: string) => void
  onSteamContextMenu: (steamid: string, x: number, y: number) => void
  onSteamManage: () => void
}): React.JSX.Element {
  return (
    <aside className="sidebar">
      <div className="sidebar-scroll">
        <section className="sidebar-section">
          <div className="sidebar-head">
            <div className="sidebar-title">
              <span>Аккаунты EXBO</span>
              {profiles.length ? <span className="sidebar-count">{profiles.length}</span> : null}
            </div>
            <Tip text="Добавить EXBO-аккаунт: из лаунчера, по паролю или импортом сессии.">
              <button
                type="button"
                className="btn btn-secondary btn-xs sidebar-add"
                onClick={onAdd}
              >
                <Icon name="plus" size={13} />
                <span>Добавить</span>
              </button>
            </Tip>
          </div>

          <div className="account-list">
            {profiles.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">
                  <Icon name="zap" size={17} />
                </div>
                <div className="empty-title">Пока нет аккаунтов</div>
                <p className="empty-text">
                  Импортируйте аккаунт, под которым уже вошли в официальный лаунчер, или добавьте
                  его по паролю.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm btn-block"
                  onClick={onImportCurrent}
                >
                  Импортировать текущий
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-block"
                  onClick={onAdd}
                >
                  Добавить аккаунт
                </button>
              </div>
            ) : (
              profiles.map((profile) => {
                const { status } = profile
                const isBusy = busy && busyAction === 'exbo' && profile.selected
                return (
                  <div
                    key={profile.login}
                    className={`account-card${profile.selected ? ' selected' : ''}${
                      profile.running ? ' running' : ''
                    }`}
                    onClick={() => onSelect(profile.login)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      onContextMenu(profile.login, e.clientX, e.clientY)
                    }}
                  >
                    <div
                      className={`avatar${profile.selected ? ' avatar-active' : ''}`}
                      data-frame={frame || undefined}
                    >
                      {profile.initials}
                    </div>
                    <div className="account-main">
                      <div className="account-head">
                        <span className="account-name" title={profile.name}>
                          {profile.name}
                        </span>
                        <span className="account-login" title={profile.login}>
                          {profile.login}
                        </span>
                      </div>
                      <div
                        className="account-status"
                        style={{ color: status.color }}
                        title={profile.last_error || status.text}
                      >
                        <span
                          className="account-status-dot"
                          style={{ background: status.color }}
                        />
                        <span className="account-status-text">{status.text}</span>
                      </div>
                    </div>
                    <div className="account-side">
                      <div className="account-actions">
                        <Tip
                          text={
                            isBusy
                              ? 'Запуск…'
                              : profile.running
                                ? `Игра запущена под аккаунтом ${profile.login}.`
                                : `Запустить игру под аккаунтом ${profile.login}.`
                          }
                        >
                          <button
                            type="button"
                            className={`btn btn-ghost btn-icon btn-sm card-action card-play${
                              profile.running ? ' running' : ''
                            }`}
                            disabled={busy}
                            aria-label={
                              profile.running
                                ? `Игра запущена под аккаунтом ${profile.login}`
                                : `Играть под аккаунтом ${profile.login}`
                            }
                            onClick={(e) => {
                              e.stopPropagation()
                              onPlay(profile.login)
                            }}
                          >
                            {isBusy ? (
                              <span className="spinner spinner-sm" aria-hidden="true" />
                            ) : (
                              <Icon name="play" size={13} />
                            )}
                          </button>
                        </Tip>
                        <Tip text="Изменить аккаунт: пароль, Steam, удаление.">
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon btn-sm card-action card-edit"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation()
                              onEdit(profile.login)
                            }}
                            aria-label="Изменить аккаунт"
                          >
                            <Icon name="edit" size={13} />
                          </button>
                        </Tip>
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </section>

        <section className="sidebar-section sidebar-steam">
          <div className="sidebar-head">
            <div className="sidebar-title">
              <Icon name="steam" size={13} />
              <span>Steam</span>
              {steam.available && steam.accounts.length ? (
                <span className="sidebar-count">{steam.accounts.length}</span>
              ) : null}
            </div>
            <Tip text="Управление Steam: список аккаунтов, переключение, вход и запуск Steam.">
              <button
                type="button"
                className="btn btn-secondary btn-xs sidebar-steam-manage"
                onClick={onSteamManage}
              >
                <span>Управление Steam</span>
              </button>
            </Tip>
          </div>

          <div className="account-list">
            {steamError ? (
              <div className="steam-empty">
                <div className="steam-empty-title">Не удалось прочитать Steam</div>
                <div className="steam-empty-text">
                  Откройте «Управление Steam» и попробуйте обновить список.
                </div>
              </div>
            ) : !steam.available ? (
              <div className="steam-empty">
                <div className="steam-empty-title">Steam не найден</div>
                <div className="steam-empty-text">
                  Установите и запустите Steam, чтобы играть через Steam-аккаунты.
                </div>
              </div>
            ) : steam.accounts.length === 0 ? (
              <div className="steam-empty">
                <div className="steam-empty-title">Нет сохранённых аккаунтов</div>
                <div className="steam-empty-text">
                  Войдите в Steam, чтобы аккаунт появился здесь.
                </div>
              </div>
            ) : (
              steam.accounts.map((account) => {
                const isActive = account.steamid === steam.activeId
                const isRunning = runningViaSteam && runningSteamId === account.steamid
                const isBusy = busy && busyAction === 'steam' && busySteamId === account.steamid
                return (
                  <div
                    key={account.steamid}
                    className={`account-card steam-card${isActive ? ' active' : ''}${
                      isRunning ? ' running' : ''
                    }`}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      onSteamContextMenu(account.steamid, e.clientX, e.clientY)
                    }}
                  >
                    <div
                      className={`avatar avatar-steam${isActive ? ' avatar-active' : ''}`}
                      data-frame={frame || undefined}
                    >
                      {account.initials}
                    </div>
                    <div className="account-main">
                      <div className="account-head">
                        <span className="account-name" title={account.display_name}>
                          {account.display_name}
                        </span>
                        {isActive ? <span className="account-tag">активный</span> : null}
                      </div>
                      <div className="account-sub">
                        <span className="account-login" title={account.account_name}>
                          {account.account_name}
                        </span>
                        {isRunning ? (
                          <span className="account-running">
                            <span className="account-status-dot" />
                            запущен
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="account-side">
                      <div className="account-actions">
                        <Tip
                          text={
                            isBusy
                              ? 'Запуск через Steam…'
                              : isRunning
                                ? `STALZONE запущена через Steam под аккаунтом ${account.label}.`
                                : `Запустить STALZONE через Steam под аккаунтом ${account.label}${
                                    isActive ? '' : ' (Steam будет переключён)'
                                  }.`
                          }
                        >
                          <button
                            type="button"
                            className={`btn btn-ghost btn-icon btn-sm card-action card-play${
                              isRunning ? ' running' : ''
                            }`}
                            disabled={busy}
                            aria-label={`Играть через Steam под аккаунтом ${account.display_name}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              onSteamPlay(account.steamid)
                            }}
                          >
                            {isBusy ? (
                              <span className="spinner spinner-sm" aria-hidden="true" />
                            ) : (
                              <Icon name="play" size={13} />
                            )}
                          </button>
                        </Tip>
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </section>
      </div>
    </aside>
  )
}

// ---------------------------------------------------------------------------
// Detail card + action deck
// ---------------------------------------------------------------------------
export function DetailCard({
  profile,
  frame,
  title,
  onProfile
}: {
  profile: ProfileView | null
  frame: string
  title: string
  onProfile: () => void
}): React.JSX.Element {
  const titleReward = title ? rewardById(title) : undefined
  const profileButton = (
    <Tip text="Профиль персонажа STALZONE: клан, достижения и статистика. Нужен токен API в настройках.">
      <button
        type="button"
        className="btn btn-secondary btn-sm detail-profile-btn"
        onClick={onProfile}
      >
        <Icon name="user" size={13} />
        <span>Профиль</span>
      </button>
    </Tip>
  )
  if (!profile) {
    return (
      <div className="detail-card detail-empty">
        <div className="avatar avatar-lg avatar-idle detail-avatar">?</div>
        <div className="detail-top">
          <div className="detail-names">
            <span className="detail-name">Аккаунт не выбран</span>
          </div>
        </div>
        <div className="detail-action">{profileButton}</div>
        <div className="detail-meta detail-meta-muted">
          Добавьте аккаунт или выберите его слева.
        </div>
        <div className="detail-hint">Совет: нажмите «Добавить», чтобы начать.</div>
      </div>
    )
  }
  return (
    <div className="detail-card">
      <div
        className="avatar avatar-lg avatar-active detail-avatar"
        data-frame={frame || undefined}
      >
        {profile.initials}
      </div>
      <div className="detail-top">
        <div className="detail-names">
          <span className="detail-name" title={profile.name}>
            {profile.name}
          </span>
          {titleReward ? (
            <span
              className="detail-title"
              data-title={titleReward.id}
              title={`Титул «${titleReward.name}»`}
            >
              {titleReward.name}
            </span>
          ) : null}
          <span className="detail-login" title={profile.login}>
            {profile.login}
          </span>
        </div>
        <Tip text={profile.last_error || profile.status.text}>
          <span
            className="badge detail-badge"
            style={{ color: profile.status.color, background: profile.status.bg }}
          >
            <span className="badge-dot" style={{ background: profile.status.color }} />
            {profile.status.text}
          </span>
        </Tip>
      </div>
      <div className="detail-action">{profileButton}</div>
      {profile.meta.length ? (
        <div className="detail-meta">
          {profile.meta.map((item, index) => (
            <span key={index} className="detail-meta-item">
              {item}
            </span>
          ))}
        </div>
      ) : null}
      <div className="detail-hint" style={{ color: profile.hintColor }}>
        {profile.hint}
      </div>
    </div>
  )
}

export function ActionDeck({
  profile,
  busy,
  busyAction,
  running,
  onPlay,
  onRefresh,
  onStop
}: {
  profile: ProfileView | null
  busy: boolean
  busyAction: BusyAction
  running: boolean
  onPlay: () => void
  onRefresh: () => void
  onStop: () => void
}): React.JSX.Element {
  const playDisabled = !profile || busy
  const refreshDisabled = !profile || busy
  const stopDisabled = !running || busy
  const exboBusy = busy && busyAction === 'exbo'
  return (
    <div className="actions">
      <button
        type="button"
        className="btn btn-primary btn-lg dock-play"
        disabled={playDisabled}
        onClick={onPlay}
      >
        {exboBusy ? (
          <>
            <span className="spinner spinner-sm" aria-hidden="true" />
            Запускаю…
          </>
        ) : (
          <>
            <Icon name="play" size={16} />
            Играть
          </>
        )}
      </button>
      <div className="actions-row">
        <button
          type="button"
          className="btn btn-secondary btn-lg dock-action"
          disabled={refreshDisabled}
          onClick={onRefresh}
        >
          <Icon name="refresh" size={14} />
          <span>Обновить сессию</span>
        </button>
        <button
          type="button"
          className="btn btn-danger btn-lg dock-action dock-stop"
          disabled={stopDisabled}
          title={running ? 'Закрыть запущенную игру' : 'Игра не запущена'}
          onClick={onStop}
        >
          <Icon name="stop" size={12} />
          <span>Остановить игру</span>
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Log panel
// ---------------------------------------------------------------------------
export function LogPanel({
  logs,
  onClear
}: {
  logs: LogEntry[]
  onClear: () => void
}): React.JSX.Element {
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [logs])

  return (
    <div className="log-panel">
      <div className="log-head">
        <span className="log-title">Журнал</span>
        {logs.length ? <span className="log-count">{logs.length}</span> : null}
        <button
          type="button"
          className="btn btn-ghost btn-xs log-clear"
          disabled={logs.length === 0}
          onClick={onClear}
        >
          Очистить
        </button>
      </div>
      <div className="log-body" ref={bodyRef}>
        {logs.length === 0 ? (
          <div className="log-empty">
            Журнал пуст — здесь появятся события запуска и обновлений.
          </div>
        ) : (
          logs.map((entry) => (
            <div key={entry.id} className={`log-line log-${entry.level}`}>
              <span className="log-time">{entry.time}</span>
              <span className="log-prefix">{entry.prefix.trim()}</span>
              <span className="log-message">{entry.message}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Footer status bar
// ---------------------------------------------------------------------------
export function StatusBar({ snapshot }: { snapshot: AppSnapshot }): React.JSX.Element {
  return (
    <footer className="statusbar">
      <span className="statusbar-state" style={{ color: snapshot.statusColor }}>
        {snapshot.statusText || 'Готово'}
      </span>
      <span className="statusbar-hints">
        Enter — играть&nbsp;&nbsp;·&nbsp;&nbsp;F5 — обновить
      </span>
      <span className="statusbar-spacer" />
      <span className="statusbar-endpoint" title={snapshot.config.endpoint}>
        {snapshot.endpointLabel}
      </span>
      <span className="statusbar-version">v{snapshot.version}</span>
    </footer>
  )
}
