import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AppSnapshot } from '../../shared/types'
import {
  ActionDeck,
  DetailCard,
  LogPanel,
  Sidebar,
  StatusBar,
  StatusTiles,
  TopBar,
  Wordmark
} from './components/Chrome'
import {
  AboutModal,
  AddAccountModal,
  EditAccountModal,
  HelpModal,
  SettingsModal,
  SteamModal,
  UpdateModal
} from './components/Modals'
import { ProfileModal } from './components/ProfileModal'
import { Icon, TooltipProvider } from './components/ui'
import heroArt from './assets/hero_art.jpg'

type ModalState =
  | { kind: 'add' }
  | { kind: 'edit'; login: string }
  | { kind: 'help' }
  | { kind: 'steam' }
  | { kind: 'profile' }
  | { kind: 'settings' }
  | { kind: 'update' }
  | { kind: 'about' }
  | null

interface MenuState {
  login: string
  x: number
  y: number
}

function errorMessage(exc: unknown): string {
  if (exc instanceof Error && exc.message) return exc.message
  return String(exc ?? 'Неизвестная ошибка')
}

// ---------------------------------------------------------------------------
// Account context menu
// ---------------------------------------------------------------------------
function ContextMenu({
  menu,
  busy,
  onPlay,
  onPlaySteam,
  onRefresh,
  onProfile,
  onEdit,
  onClose
}: {
  menu: MenuState
  busy: boolean
  onPlay: () => void
  onPlaySteam: () => void
  onRefresh: () => void
  onProfile: () => void
  onEdit: () => void
  onClose: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: menu.x, top: menu.y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const margin = 8
    let left = menu.x
    let top = menu.y
    if (left + rect.width > window.innerWidth - margin) left = window.innerWidth - rect.width - margin
    if (top + rect.height > window.innerHeight - margin) top = window.innerHeight - rect.height - margin
    setPos({ left: Math.max(margin, left), top: Math.max(margin, top) })
  }, [menu.x, menu.y])

  useEffect(() => {
    const onDown = (event: MouseEvent): void => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className="context-menu"
      style={{ left: pos.left, top: pos.top }}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      <button type="button" className="context-item" role="menuitem" disabled={busy} onClick={onPlay}>
        <span className="context-icon" aria-hidden="true">
          <Icon name="play" size={14} />
        </span>
        Играть
      </button>
      <button
        type="button"
        className="context-item"
        role="menuitem"
        disabled={busy}
        onClick={onPlaySteam}
      >
        <span className="context-icon" aria-hidden="true">
          <Icon name="steam" size={14} />
        </span>
        Играть через Steam
      </button>
      <button
        type="button"
        className="context-item"
        role="menuitem"
        disabled={busy}
        onClick={onRefresh}
      >
        <span className="context-icon" aria-hidden="true">
          <Icon name="refresh" size={14} />
        </span>
        Обновить сессию
      </button>
      <button type="button" className="context-item" role="menuitem" onClick={onProfile}>
        <span className="context-icon" aria-hidden="true">
          <Icon name="user" size={14} />
        </span>
        Профиль персонажа
      </button>
      <div className="context-sep" />
      <button type="button" className="context-item" role="menuitem" onClick={onEdit}>
        <span className="context-icon" aria-hidden="true">
          <Icon name="edit" size={14} />
        </span>
        Изменить / удалить
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
export default function App(): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null)
  const [fatal, setFatal] = useState('')
  const [modal, setModal] = useState<ModalState>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [uiError, setUiError] = useState('')

  const snapshotRef = useRef<AppSnapshot | null>(null)
  const modalRef = useRef<ModalState>(null)
  const menuRef = useRef<MenuState | null>(null)
  snapshotRef.current = snapshot
  modalRef.current = modal
  menuRef.current = menu

  const notifyError = useCallback((exc: unknown) => {
    setUiError(errorMessage(exc))
  }, [])

  useEffect(() => {
    if (!uiError) return
    const timer = window.setTimeout(() => setUiError(''), 5000)
    return () => window.clearTimeout(timer)
  }, [uiError])

  // Initial snapshot + push updates
  useEffect(() => {
    let alive = true
    const off = window.exboswitch.onState((next) => {
      if (!alive) return
      setSnapshot(next)
      setFatal('')
    })
    void window.exboswitch
      .getSnapshot()
      .then((next) => {
        if (alive) setSnapshot(next)
      })
      .catch((exc) => {
        if (alive) setFatal(errorMessage(exc))
      })
    return () => {
      alive = false
      off()
    }
  }, [])

  const closeModal = useCallback(() => setModal(null), [])
  const closeMenu = useCallback(() => setMenu(null), [])

  // Main-process shortcuts (F5 is intercepted in main before reload)
  useEffect(() => {
    return window.exboswitch.onShortcut((name) => {
      if (name !== 'refresh') return
      if (modalRef.current || menuRef.current) return
      const snap = snapshotRef.current
      if (!snap || snap.busy || !snap.selectedLogin) return
      void window.exboswitch.refreshSelected().catch(notifyError)
    })
  }, [notifyError])

  // Renderer keyboard shortcuts
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (modal || menu) return
      const target = event.target as HTMLElement | null
      const typing =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      if (event.key === 'F5') {
        event.preventDefault()
        if (!typing && snapshot && !snapshot.busy && snapshot.selectedLogin) {
          void window.exboswitch.refreshSelected().catch(notifyError)
        }
        return
      }
      if (typing || event.repeat) return
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.code === 'KeyN') {
        event.preventDefault()
        setModal({ kind: 'add' })
        return
      }
      if (
        event.key === 'Enter' &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.shiftKey
      ) {
        const tag = target?.tagName
        if (tag === 'BUTTON' || tag === 'A') return
        if (snapshot && !snapshot.busy && snapshot.selectedLogin) {
          event.preventDefault()
          void window.exboswitch.playSelected().catch(notifyError)
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [modal, menu, snapshot, notifyError])

  const handlePlaySelected = useCallback(() => {
    const snap = snapshotRef.current
    if (!snap || snap.busy || !snap.selectedLogin) return
    void window.exboswitch.playSelected().catch(notifyError)
  }, [notifyError])

  const handleRefreshSelected = useCallback(() => {
    const snap = snapshotRef.current
    if (!snap || snap.busy || !snap.selectedLogin) return
    void window.exboswitch.refreshSelected().catch(notifyError)
  }, [notifyError])

  const handleStop = useCallback(() => {
    void window.exboswitch.stopGame().catch(notifyError)
  }, [notifyError])

  const handleSelect = useCallback(
    (login: string) => {
      void window.exboswitch.selectProfile(login).catch(notifyError)
    },
    [notifyError]
  )

  const handlePlayProfile = useCallback(
    (login: string) => {
      setMenu(null)
      const snap = snapshotRef.current
      if (!snap || snap.busy) return
      void window.exboswitch.playProfile(login).catch(notifyError)
    },
    [notifyError]
  )

  const handlePlaySteamSelected = useCallback(() => {
    const snap = snapshotRef.current
    if (!snap || snap.busy || !snap.selectedLogin) return
    void window.exboswitch.playViaSteam(snap.selectedLogin).catch(notifyError)
  }, [notifyError])

  const handlePlaySteamProfile = useCallback(
    (login: string) => {
      setMenu(null)
      const snap = snapshotRef.current
      if (!snap || snap.busy) return
      void window.exboswitch.playViaSteam(login).catch(notifyError)
    },
    [notifyError]
  )

  const handleRefreshProfile = useCallback(
    (login: string) => {
      setMenu(null)
      const snap = snapshotRef.current
      if (!snap || snap.busy) return
      void window.exboswitch.selectProfile(login).catch(() => undefined)
      void window.exboswitch.refreshProfile(login).catch(notifyError)
    },
    [notifyError]
  )

  const handleEdit = useCallback((login: string) => {
    setMenu(null)
    setModal({ kind: 'edit', login })
  }, [])

  const handleOpenProfile = useCallback(() => {
    setMenu(null)
    setModal({ kind: 'profile' })
  }, [])

  const handleAdd = useCallback(() => setModal({ kind: 'add' }), [])
  const handleImportCurrent = useCallback(() => {
    void window.exboswitch.importCurrentAccount().catch(notifyError)
  }, [notifyError])
  const handleClearLog = useCallback(() => {
    void window.exboswitch.clearLog().catch(notifyError)
  }, [notifyError])

  const handleContextMenu = useCallback((login: string, x: number, y: number) => {
    setMenu({ login, x, y })
  }, [])

  const handleEmissionClick = useCallback(async (): Promise<void> => {
    try {
      const result = await window.exboswitch.refreshEmission()
      if (result.openSettings) setModal({ kind: 'settings' })
    } catch (exc) {
      notifyError(exc)
    }
  }, [notifyError])

  const handleStormClick = useCallback(async (): Promise<void> => {
    try {
      const result = await window.exboswitch.refreshStorm()
      if (result.openSettings) setModal({ kind: 'settings' })
    } catch (exc) {
      notifyError(exc)
    }
  }, [notifyError])

  // Loading / fatal states
  if (!snapshot) {
    return (
      <div className="splash">
        <img src="icon.ico" alt="" draggable={false} />
        <div className="splash-title">EXBO SWITCH</div>
        <div className="splash-sub">{fatal || 'Загрузка лаунчера…'}</div>
      </div>
    )
  }

  const selectedProfile =
    snapshot.profiles.find((profile) => profile.selected) ??
    snapshot.profiles.find((profile) => profile.login === snapshot.selectedLogin) ??
    null
  const editProfile =
    modal?.kind === 'edit'
      ? snapshot.profiles.find((profile) => profile.login === modal.login) ?? null
      : null

  return (
    <TooltipProvider>
      <div className="app">
        <TopBar
          snapshot={snapshot}
          onHelp={() => setModal({ kind: 'help' })}
          onSettings={() => setModal({ kind: 'settings' })}
          onSteamClick={() => setModal({ kind: 'steam' })}
          onUpdate={() => setModal({ kind: 'update' })}
          onAbout={() => setModal({ kind: 'about' })}
        />

        <div className="main">
          <div className="hero-bg" aria-hidden="true">
            <div className="hero-art" style={{ backgroundImage: `url(${heroArt})` }} />
          </div>
          <Sidebar
            profiles={snapshot.profiles}
            busy={snapshot.busy}
            onSelect={handleSelect}
            onPlay={handlePlayProfile}
            onEdit={handleEdit}
            onAdd={handleAdd}
            onImportCurrent={handleImportCurrent}
            onContextMenu={handleContextMenu}
          />
          <main className="hero">
            <div className="hero-inner">
              <StatusTiles
                emission={snapshot.emission}
                storm={snapshot.storm}
                onEmissionClick={() => void handleEmissionClick()}
                onStormClick={() => void handleStormClick()}
              />
              <Wordmark />
              <div className="hero-grow" />
              <DetailCard profile={selectedProfile} onProfile={handleOpenProfile} />
              <div className="deck">
                <div className="deck-left">
                  <ActionDeck
                    profile={selectedProfile}
                    busy={snapshot.busy}
                    busyAction={snapshot.busyAction}
                    installReady={snapshot.install !== null}
                    running={snapshot.runningPid !== null || snapshot.runningViaSteam}
                    runningViaSteam={snapshot.runningViaSteam}
                    onPlay={handlePlaySelected}
                    onPlaySteam={handlePlaySteamSelected}
                    onRefresh={handleRefreshSelected}
                    onStop={handleStop}
                  />
                </div>
                <LogPanel logs={snapshot.logs} onClear={handleClearLog} />
              </div>
            </div>
          </main>
        </div>

        <StatusBar snapshot={snapshot} />

        {menu ? (
          <ContextMenu
            menu={menu}
            busy={snapshot.busy}
            onPlay={() => handlePlayProfile(menu.login)}
            onPlaySteam={() => handlePlaySteamProfile(menu.login)}
            onRefresh={() => handleRefreshProfile(menu.login)}
            onProfile={handleOpenProfile}
            onEdit={() => handleEdit(menu.login)}
            onClose={closeMenu}
          />
        ) : null}

        {modal?.kind === 'add' ? (
          <AddAccountModal onClose={closeModal} onDone={closeModal} />
        ) : null}
        {modal?.kind === 'edit' && editProfile ? (
          <EditAccountModal profile={editProfile} onClose={closeModal} />
        ) : null}
        {modal?.kind === 'help' ? <HelpModal onClose={closeModal} /> : null}
        {modal?.kind === 'steam' ? (
          <SteamModal selectedProfile={selectedProfile} onClose={closeModal} />
        ) : null}
        {modal?.kind === 'profile' ? (
          <ProfileModal
            config={snapshot.config}
            onClose={closeModal}
            onOpenSettings={() => setModal({ kind: 'settings' })}
          />
        ) : null}
        {modal?.kind === 'settings' ? (
          <SettingsModal
            config={snapshot.config}
            installRoot={snapshot.install?.root ?? ''}
            update={snapshot.update}
            onOpenUpdate={() => setModal({ kind: 'update' })}
            onOpenAbout={() => setModal({ kind: 'about' })}
            onClose={closeModal}
          />
        ) : null}
        {modal?.kind === 'update' ? (
          <UpdateModal update={snapshot.update} onClose={closeModal} />
        ) : null}
        {modal?.kind === 'about' ? (
          <AboutModal
            version={snapshot.version}
            update={snapshot.update}
            onClose={closeModal}
            onOpenUpdate={() => setModal({ kind: 'update' })}
          />
        ) : null}

        {uiError ? (
          <div className="ui-toast" role="alert" onClick={() => setUiError('')}>
            {uiError}
          </div>
        ) : null}
      </div>
    </TooltipProvider>
  )
}
