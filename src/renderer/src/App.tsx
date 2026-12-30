import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AppSnapshot } from '../../shared/types'
import {
  DEFAULT_THEME_ID,
  isCosmeticUnlocked,
  isKnownBackgroundId,
  isKnownSnowfallId,
  parseCustomBackgroundValue,
  themeBackgroundId
} from '../../shared/cosmetics'
import {
  ActionDeck,
  DetailCard,
  LogPanel,
  Sidebar,
  StatusBar,
  StatusTiles,
  TitleBar,
  Wordmark
} from './components/Chrome'
import {
  AboutModal,
  AddAccountModal,
  EditAccountModal,
  HelpModal,
  SettingsModal,
  SteamModal,
  UpdateModal,
  type AppearancePatch
} from './components/Modals'
import { ProfileModal } from './components/ProfileModal'
import { CalendarModal } from './components/CalendarModal'
import { Icon, TooltipProvider } from './components/ui'
import {
  backgroundById,
  loadCustomBackgroundUrl,
  peekCustomBackgroundUrl
} from './backgrounds'
import { applyThemeToDocument, themeById } from './themes'

interface EffectiveAppearance {
  theme: string
  backgroundKey: string
  backgroundImage: string
  backgroundColor: string
  backgroundKind: 'classic' | 'wallpaper' | 'custom'
  bgDim: number
  bgBlur: number
  bgMuted: boolean
  glassPanels: boolean
  snowEffect: string
  frame: string
  title: string
}

function resolveAppearance(
  snapshot: AppSnapshot | null,
  preview: AppearancePatch | null,
  customUrl: { id: string; url: string } | null
): EffectiveAppearance | null {
  if (!snapshot) return null
  const cfg = snapshot.config
  const unlocked = snapshot.cosmetics.unlocked

  const rawTheme = preview?.theme ?? cfg.theme ?? DEFAULT_THEME_ID
  const theme = isCosmeticUnlocked(rawTheme, unlocked) ? themeById(rawTheme).id : DEFAULT_THEME_ID
  const themeDef = themeById(theme)

  const rawBackground = preview?.background ?? cfg.background ?? 'theme'
  let backgroundKey = 'theme'
  let backgroundKind: EffectiveAppearance['backgroundKind'] = 'wallpaper'
  let backgroundImage = ''
  let backgroundColor = themeDef.preview.bg

  const applyBuiltin = (id: string): boolean => {
    const def = backgroundById(id)
    if (!def) return false
    backgroundKey = def.id
    backgroundKind = def.kind
    backgroundImage = def.image
    backgroundColor = def.color
    return true
  }

  const applyThemeBackground = (): void => {
    const fallbackId = themeBackgroundId(theme)
    if (!applyBuiltin(fallbackId)) applyBuiltin('classic')
  }

  const customId = parseCustomBackgroundValue(rawBackground)
  if (rawBackground === 'theme') {
    applyThemeBackground()
  } else if (customId) {
    const exists = cfg.custom_backgrounds.some((entry) => entry.id === customId)
    if (exists) {
      backgroundKey = `custom:${customId}`
      backgroundKind = 'custom'
      backgroundColor = themeDef.preview.bg
      if (customUrl && customUrl.id === customId) {
        backgroundImage = `url("${customUrl.url}")`
      } else {
        applyThemeBackground()
      }
    } else {
      applyThemeBackground()
    }
  } else if (isKnownBackgroundId(rawBackground) && isCosmeticUnlocked(rawBackground, unlocked)) {
    if (!applyBuiltin(rawBackground)) applyThemeBackground()
  } else {
    applyThemeBackground()
  }

  const rawSnow = preview?.snow_effect ?? cfg.snow_effect ?? ''
  const snowEffect =
    isKnownSnowfallId(rawSnow) && isCosmeticUnlocked(rawSnow, unlocked) ? rawSnow : ''
  const rawFrame = preview?.frame ?? snapshot.cosmetics.frame ?? ''
  const frame = rawFrame && isCosmeticUnlocked(rawFrame, unlocked) ? rawFrame : ''
  const rawTitle = preview?.title ?? snapshot.cosmetics.title ?? ''
  const title = rawTitle && isCosmeticUnlocked(rawTitle, unlocked) ? rawTitle : ''

  const bgDim = Math.max(0, Math.min(80, Math.round(preview?.bg_dim ?? cfg.bg_dim ?? 0)))
  const bgBlur = Math.max(0, Math.min(24, Math.round(preview?.bg_blur ?? cfg.bg_blur ?? 0)))

  return {
    theme,
    backgroundKey,
    backgroundImage,
    backgroundColor,
    backgroundKind,
    bgDim,
    bgBlur,
    bgMuted: Boolean(preview?.bg_muted ?? cfg.bg_muted),
    glassPanels: Boolean(preview?.glass_panels ?? cfg.glass_panels),
    snowEffect,
    frame,
    title
  }
}

type ModalState =
  | { kind: 'add' }
  | { kind: 'edit'; login: string }
  | { kind: 'help' }
  | { kind: 'steam' }
  | { kind: 'profile' }
  | { kind: 'calendar' }
  | { kind: 'settings' }
  | { kind: 'update' }
  | { kind: 'about' }
  | null

type MenuState =
  | { kind: 'profile'; login: string; x: number; y: number }
  | { kind: 'steam'; steamid: string; x: number; y: number }

function errorMessage(exc: unknown): string {
  if (exc instanceof Error && exc.message) return exc.message
  return String(exc ?? 'Неизвестная ошибка')
}

// ---------------------------------------------------------------------------
// Context menu shell (positioning + outside click / Escape)
// ---------------------------------------------------------------------------
function ContextMenu({
  menu,
  onClose,
  children
}: {
  menu: { x: number; y: number }
  onClose: () => void
  children: React.ReactNode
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
      {children}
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

  const [appearancePreview, setAppearancePreview] = useState<AppearancePatch | null>(null)
  const [customBgUrl, setCustomBgUrl] = useState<{ id: string; url: string } | null>(null)

  const notifyError = useCallback((exc: unknown) => {
    setUiError(errorMessage(exc))
  }, [])

  const handlePreviewAppearance = useCallback((patch: AppearancePatch | null) => {
    setAppearancePreview(patch)
  }, [])

  const appearance = useMemo(
    () => resolveAppearance(snapshot, appearancePreview, customBgUrl),
    [snapshot, appearancePreview, customBgUrl]
  )

  useEffect(() => {
    if (!uiError) return
    const timer = window.setTimeout(() => setUiError(''), 5000)
    return () => window.clearTimeout(timer)
  }, [uiError])

  useLayoutEffect(() => {
    if (!appearance) return
    applyThemeToDocument(appearance.theme, { glassPanels: appearance.glassPanels })
  }, [appearance?.theme, appearance?.glassPanels])

  const desiredCustomBgId = useMemo(() => {
    if (!snapshot) return null
    const raw = appearancePreview?.background ?? snapshot.config.background
    const id = parseCustomBackgroundValue(raw)
    if (!id) return null
    if (!snapshot.config.custom_backgrounds.some((entry) => entry.id === id)) return null
    return id
  }, [snapshot, appearancePreview?.background])

  useEffect(() => {
    if (!desiredCustomBgId) return
    let alive = true
    const cached = peekCustomBackgroundUrl(desiredCustomBgId)
    if (cached) {
      setCustomBgUrl({ id: desiredCustomBgId, url: cached })
      return
    }
    void loadCustomBackgroundUrl(desiredCustomBgId)
      .then((url) => {
        if (alive) setCustomBgUrl({ id: desiredCustomBgId, url })
      })
      .catch((exc) => {
        if (alive) notifyError(exc)
      })
    return () => {
      alive = false
    }
  }, [desiredCustomBgId, notifyError])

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

  const closeModal = useCallback(() => {
    setModal(null)
    setAppearancePreview(null)
  }, [])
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

  const handlePlaySteamProfile = useCallback(
    (login: string) => {
      setMenu(null)
      const snap = snapshotRef.current
      if (!snap || snap.busy) return
      void window.exboswitch.playViaSteam(login).catch(notifyError)
    },
    [notifyError]
  )

  const handlePlaySteamAccount = useCallback(
    (steamid: string) => {
      setMenu(null)
      const snap = snapshotRef.current
      if (!snap || snap.busy) return
      void window.exboswitch.playSteamAccount(steamid).catch(notifyError)
    },
    [notifyError]
  )

  const handleSteamSwitch = useCallback(
    (steamid: string) => {
      setMenu(null)
      const snap = snapshotRef.current
      if (!snap || snap.busy) return
      void window.exboswitch.steamSwitch(steamid).catch(notifyError)
    },
    [notifyError]
  )

  const handleSteamOpen = useCallback(() => {
    setMenu(null)
    void window.exboswitch.steamOpenMain().catch(notifyError)
  }, [notifyError])

  const handleSteamManage = useCallback(() => {
    setMenu(null)
    setModal({ kind: 'steam' })
  }, [])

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
    setMenu({ kind: 'profile', login, x, y })
  }, [])

  const handleSteamContextMenu = useCallback((steamid: string, x: number, y: number) => {
    setMenu({ kind: 'steam', steamid, x, y })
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
  if (!snapshot || !appearance) {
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

  const isClassicBackground = appearance.backgroundKind === 'classic'
  const backdropFilterParts: string[] = []
  if (appearance.bgBlur > 0) backdropFilterParts.push(`blur(${appearance.bgBlur}px)`)
  if (isClassicBackground) {
    if (appearance.bgMuted) {
      backdropFilterParts.push('grayscale(0.7)', 'saturate(0.4)', 'brightness(0.5)', 'contrast(1.04)')
    } else {
      backdropFilterParts.push('grayscale(0.45)', 'saturate(0.55)', 'brightness(0.62)', 'contrast(1.04)')
    }
  } else if (appearance.bgMuted) {
    backdropFilterParts.push('saturate(0.5)', 'brightness(0.85)')
  }
  const backdropFilter = backdropFilterParts.length ? backdropFilterParts.join(' ') : undefined
  const backdropInset =
    !isClassicBackground && appearance.bgBlur > 0 ? -(appearance.bgBlur + 2) : undefined

  return (
    <TooltipProvider>
      <div className="app" data-glass={appearance.glassPanels ? 'true' : 'false'}>
        <TitleBar
          snapshot={snapshot}
          onHelp={() => setModal({ kind: 'help' })}
          onSettings={() => setModal({ kind: 'settings' })}
          onCalendar={() => setModal({ kind: 'calendar' })}
          onSteamClick={() => setModal({ kind: 'steam' })}
          onUpdate={() => setModal({ kind: 'update' })}
          onAbout={() => setModal({ kind: 'about' })}
        />

        <div className="main">
          <div className={`hero-bg${isClassicBackground ? ' classic' : ''}`} aria-hidden="true">
            <div
              className={`backdrop-image${isClassicBackground ? ' hero-art' : ''}`}
              style={{
                backgroundImage: appearance.backgroundImage,
                backgroundColor: appearance.backgroundColor,
                filter: backdropFilter,
                inset: backdropInset,
                transform:
                  isClassicBackground && appearance.bgBlur > 0 ? 'scale(1.04)' : undefined
              }}
            />
            {appearance.bgDim > 0 ? (
              <div className="backdrop-dim" style={{ opacity: appearance.bgDim / 100 }} />
            ) : null}
          </div>
          {appearance.snowEffect ? (
            <div className={`snow-layer ${appearance.snowEffect}`} aria-hidden="true" />
          ) : null}
          <Sidebar
            profiles={snapshot.profiles}
            busy={snapshot.busy}
            busyAction={snapshot.busyAction}
            steam={snapshot.steam}
            steamError={snapshot.chips.steam.text.includes('Ошибка')}
            runningViaSteam={snapshot.runningViaSteam}
            runningSteamId={snapshot.runningSteamId}
            busySteamId={snapshot.busySteamId}
            frame={appearance.frame}
            onSelect={handleSelect}
            onPlay={handlePlayProfile}
            onEdit={handleEdit}
            onAdd={handleAdd}
            onImportCurrent={handleImportCurrent}
            onContextMenu={handleContextMenu}
            onSteamPlay={handlePlaySteamAccount}
            onSteamContextMenu={handleSteamContextMenu}
            onSteamManage={handleSteamManage}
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
              <div className="dock">
                <div className="dock-left">
                  <DetailCard
                    profile={selectedProfile}
                    frame={appearance.frame}
                    title={appearance.title}
                    onProfile={handleOpenProfile}
                  />
                  <ActionDeck
                    profile={selectedProfile}
                    busy={snapshot.busy}
                    busyAction={snapshot.busyAction}
                    running={snapshot.runningPid !== null || snapshot.runningViaSteam}
                    onPlay={handlePlaySelected}
                    onRefresh={handleRefreshSelected}
                    onStop={handleStop}
                  />
                </div>
                <div className="dock-divider" aria-hidden="true" />
                <LogPanel logs={snapshot.logs} onClear={handleClearLog} />
              </div>
            </div>
          </main>
        </div>

        <StatusBar snapshot={snapshot} />

        {menu ? (
          <ContextMenu menu={menu} onClose={closeMenu}>
            {menu.kind === 'profile' ? (
              <>
                <button
                  type="button"
                  className="context-item"
                  role="menuitem"
                  disabled={snapshot.busy}
                  onClick={() => handlePlayProfile(menu.login)}
                >
                  <span className="context-icon" aria-hidden="true">
                    <Icon name="play" size={14} />
                  </span>
                  Играть
                </button>
                <button
                  type="button"
                  className="context-item"
                  role="menuitem"
                  disabled={snapshot.busy}
                  onClick={() => handlePlaySteamProfile(menu.login)}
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
                  disabled={snapshot.busy}
                  onClick={() => handleRefreshProfile(menu.login)}
                >
                  <span className="context-icon" aria-hidden="true">
                    <Icon name="refresh" size={14} />
                  </span>
                  Обновить сессию
                </button>
                <button
                  type="button"
                  className="context-item"
                  role="menuitem"
                  onClick={handleOpenProfile}
                >
                  <span className="context-icon" aria-hidden="true">
                    <Icon name="user" size={14} />
                  </span>
                  Профиль персонажа
                </button>
                <div className="context-sep" />
                <button
                  type="button"
                  className="context-item"
                  role="menuitem"
                  onClick={() => handleEdit(menu.login)}
                >
                  <span className="context-icon" aria-hidden="true">
                    <Icon name="edit" size={14} />
                  </span>
                  Изменить / удалить
                </button>
                {snapshot.runningPid !== null || snapshot.runningViaSteam ? (
                  <>
                    <div className="context-sep" />
                    <button
                      type="button"
                      className="context-item context-item-danger"
                      role="menuitem"
                      disabled={snapshot.busy}
                      onClick={() => {
                        setMenu(null)
                        handleStop()
                      }}
                    >
                      <span className="context-icon" aria-hidden="true">
                        <Icon name="stop" size={13} />
                      </span>
                      Остановить игру
                    </button>
                  </>
                ) : null}
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="context-item"
                  role="menuitem"
                  disabled={snapshot.busy}
                  onClick={() => handlePlaySteamAccount(menu.steamid)}
                >
                  <span className="context-icon" aria-hidden="true">
                    <Icon name="play" size={14} />
                  </span>
                  Играть через Steam
                </button>
                <button
                  type="button"
                  className="context-item"
                  role="menuitem"
                  disabled={snapshot.busy || snapshot.steam.activeId === menu.steamid}
                  onClick={() => handleSteamSwitch(menu.steamid)}
                >
                  <span className="context-icon" aria-hidden="true">
                    <Icon name="check" size={14} />
                  </span>
                  Сделать активным
                </button>
                <button
                  type="button"
                  className="context-item"
                  role="menuitem"
                  onClick={handleSteamOpen}
                >
                  <span className="context-icon" aria-hidden="true">
                    <Icon name="external" size={14} />
                  </span>
                  Открыть Steam
                </button>
                <div className="context-sep" />
                <button
                  type="button"
                  className="context-item"
                  role="menuitem"
                  onClick={handleSteamManage}
                >
                  <span className="context-icon" aria-hidden="true">
                    <Icon name="settings" size={14} />
                  </span>
                  Управление Steam…
                </button>
              </>
            )}
          </ContextMenu>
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
        {modal?.kind === 'calendar' ? (
          <CalendarModal
            rewards={snapshot.rewards}
            cosmetics={snapshot.cosmetics}
            config={snapshot.config}
            onClose={closeModal}
          />
        ) : null}
        {modal?.kind === 'settings' ? (
          <SettingsModal
            config={snapshot.config}
            cosmetics={snapshot.cosmetics}
            installRoot={snapshot.install?.root ?? ''}
            update={snapshot.update}
            onPreviewAppearance={handlePreviewAppearance}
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
