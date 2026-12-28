import React, { useEffect, useRef } from 'react'
import type {
  AppSnapshot,
  BusyAction,
  EmissionView,
  LogEntry,
  ProfileView,
  StormView,
  UpdateView
} from '../../../shared/types'
import { Icon, Tip } from './ui'

// ---------------------------------------------------------------------------
// Top bar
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

export function TopBar({
  snapshot,
  onHelp,
  onSettings,
  onSteamClick,
  onUpdate,
  onAbout
}: {
  snapshot: AppSnapshot
  onHelp: () => void
  onSettings: () => void
  onSteamClick: () => void
  onUpdate: () => void
  onAbout: () => void
}): React.JSX.Element {
  const { chips, version } = snapshot
  const updatePill = updatePillFor(snapshot.update)
  return (
    <header className="topbar">
      <div className="brand">
        <img className="brand-logo" src="icon.ico" alt="" draggable={false} />
        <span className="brand-name">EXBO SWITCH</span>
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
        <Tip text="Как пользоваться лаунчером: 4 шага и горячие клавиши.">
          <button type="button" className="btn btn-ghost top-btn" onClick={onHelp}>
            <span className="top-btn-icon" aria-hidden="true">
              <Icon name="help" size={14} />
            </span>
            <span className="top-btn-label">Помощь</span>
          </button>
        </Tip>
        <Tip text="Настройки: папка игры, память, API, выброс, снежная буря, Steam и уведомления.">
          <button type="button" className="btn btn-ghost top-btn" onClick={onSettings}>
            <span className="top-btn-icon" aria-hidden="true">
              <Icon name="settings" size={14} />
            </span>
            <span className="top-btn-label">Настройки</span>
          </button>
        </Tip>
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
  onSelect,
  onPlay,
  onEdit,
  onAdd,
  onImportCurrent,
  onContextMenu
}: {
  profiles: ProfileView[]
  busy: boolean
  onSelect: (login: string) => void
  onPlay: (login: string) => void
  onEdit: (login: string) => void
  onAdd: () => void
  onImportCurrent: () => void
  onContextMenu: (login: string, x: number, y: number) => void
}): React.JSX.Element {
  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <div className="sidebar-title">
          <span>Аккаунты</span>
          {profiles.length ? <span className="sidebar-count">{profiles.length}</span> : null}
        </div>
        <button type="button" className="btn btn-add" onClick={onAdd}>
          <Icon name="plus" size={13} />
          <span>Добавить</span>
        </button>
      </div>

      <div className="account-list">
        {profiles.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">
              <Icon name="zap" size={17} />
            </div>
            <div className="empty-title">Пока нет аккаунтов</div>
            <p className="empty-text">
              Импортируйте аккаунт, под которым уже вошли в официальный лаунчер, или добавьте его
              по паролю. Игра и установка Steam останутся общими.
            </p>
            <button type="button" className="btn btn-accent btn-block" onClick={onImportCurrent}>
              Импортировать текущий
            </button>
            <button type="button" className="btn btn-panel btn-block" onClick={onAdd}>
              Добавить аккаунт
            </button>
          </div>
        ) : (
          profiles.map((profile) => {
            const { status } = profile
            return (
              <div
                key={profile.login}
                className={`account-card${profile.selected ? ' selected' : ''}`}
                onClick={() => onSelect(profile.login)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  onContextMenu(profile.login, e.clientX, e.clientY)
                }}
              >
                <div className={`avatar${profile.selected ? ' avatar-active' : ''}`}>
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
                    {status.text}
                  </div>
                </div>
                <div className="account-side">
                  <div className="account-actions">
                    <Tip
                      text={
                        profile.running
                          ? `Игра запущена под аккаунтом ${profile.login}.`
                          : `Запустить игру под аккаунтом ${profile.login}.`
                      }
                    >
                      <button
                        type="button"
                        className={`btn-card-play${profile.running ? ' running' : ''}${
                          profile.selected && !profile.running ? ' selected' : ''
                        }`}
                        disabled={busy}
                        aria-label={`Играть под аккаунтом ${profile.login}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onPlay(profile.login)
                        }}
                      >
                        <Icon name="play" size={13} />
                      </button>
                    </Tip>
                    <Tip text="Изменить аккаунт: пароль, Steam, удаление.">
                      <button
                        type="button"
                        className="btn-card-edit"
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
    </aside>
  )
}

// ---------------------------------------------------------------------------
// Detail card + action deck
// ---------------------------------------------------------------------------
export function DetailCard({
  profile,
  onProfile
}: {
  profile: ProfileView | null
  onProfile: () => void
}): React.JSX.Element {
  const profileButton = (
    <Tip text="Профиль персонажа STALZONE: клан, достижения и статистика. Нужен токен API в настройках.">
      <button type="button" className="btn btn-panel detail-profile-btn" onClick={onProfile}>
        <Icon name="user" size={13} />
        <span>Профиль</span>
      </button>
    </Tip>
  )
  if (!profile) {
    return (
      <div className="detail-card detail-empty">
        <div className="detail-main">
          <div className="avatar avatar-lg avatar-idle">?</div>
          <div className="detail-info">
            <div className="detail-name">Аккаунт не выбран</div>
            <div className="detail-login">Добавьте аккаунт или выберите его слева.</div>
            <div className="detail-meta">&nbsp;</div>
            <div className="detail-hint">Совет: нажмите «Добавить», чтобы начать.</div>
          </div>
          {profileButton}
        </div>
      </div>
    )
  }
  return (
    <div className="detail-card">
      <div className="detail-main">
        <div className="avatar avatar-lg avatar-active">{profile.initials}</div>
        <div className="detail-info">
          <div className="detail-top">
            <div className="detail-names">
              <div className="detail-name">{profile.name}</div>
              <div className="detail-login">{profile.login}</div>
            </div>
            <Tip text={profile.last_error || profile.status.text}>
              <span
                className="badge badge-lg"
                style={{ color: profile.status.color, background: profile.status.bg }}
              >
                <span className="badge-dot" style={{ background: profile.status.color }} />
                {profile.status.text}
              </span>
            </Tip>
          </div>
          <div className="detail-meta">{profile.meta.join('   ·   ')}</div>
          <div className="detail-hint" style={{ color: profile.hintColor }}>
            {profile.hint}
          </div>
        </div>
        {profileButton}
      </div>
    </div>
  )
}

export function ActionDeck({
  profile,
  busy,
  busyAction,
  installReady,
  running,
  runningViaSteam,
  onPlay,
  onPlaySteam,
  onRefresh,
  onStop
}: {
  profile: ProfileView | null
  busy: boolean
  busyAction: BusyAction
  installReady: boolean
  running: boolean
  runningViaSteam: boolean
  onPlay: () => void
  onPlaySteam: () => void
  onRefresh: () => void
  onStop: () => void
}): React.JSX.Element {
  const playDisabled = !profile || busy
  const steamDisabled = !profile || busy
  const refreshDisabled = !profile || busy
  const exboBusy = busy && busyAction !== 'steam'
  const steamBusy = busy && busyAction === 'steam'
  let note = 'Сессия обновится автоматически при запуске'
  if (running) {
    note = runningViaSteam ? 'Игра запущена через Steam' : 'Игра запущена через EXBO'
  }
  return (
    <div className="actions">
      <div className="play-row">
        <button
          type="button"
          className={`play-btn${playDisabled ? ' disabled' : ''}`}
          disabled={playDisabled}
          onClick={onPlay}
        >
          {exboBusy ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Запускаю…
            </>
          ) : (
            <>
              <Icon name="play" size={17} />
              Играть
            </>
          )}
        </button>
        <Tip text="Запустить STALZONE через Steam под привязанным к профилю или активным Steam-аккаунтом. Вход EXBO не требуется.">
          <button
            type="button"
            className={`steam-play-btn${steamDisabled ? ' disabled' : ''}`}
            disabled={steamDisabled}
            onClick={onPlaySteam}
          >
            {steamBusy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Запускаю…
              </>
            ) : (
              <>
                <Icon name="steam" size={16} />
                Играть через Steam
              </>
            )}
          </button>
        </Tip>
      </div>
      <div className="actions-row">
        <button
          type="button"
          className="btn btn-panel action-secondary"
          disabled={refreshDisabled}
          onClick={onRefresh}
        >
          <Icon name="refresh" size={14} />
          Обновить сессию
        </button>
        <button
          type="button"
          className={`btn action-stop${running ? ' active' : ''}`}
          disabled={!installReady}
          onClick={onStop}
        >
          <Icon name="stop" size={12} />
          Остановить игру
        </button>
      </div>
      <div className="actions-note">{note}</div>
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
        <button type="button" className="log-clear" onClick={onClear}>
          Очистить
        </button>
      </div>
      <div className="log-body" ref={bodyRef}>
        {logs.length === 0 ? (
          <div className="log-empty">Журнал пуст.</div>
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
        Enter — играть&nbsp;&nbsp;·&nbsp;&nbsp;F5 — обновить сессию&nbsp;&nbsp;·&nbsp;&nbsp;Ctrl+N —
        добавить аккаунт
      </span>
      <span className="statusbar-spacer" />
      <span className="statusbar-endpoint" title={snapshot.config.endpoint}>
        {snapshot.endpointLabel}
      </span>
      <span className="statusbar-version">v{snapshot.version}</span>
    </footer>
  )
}
