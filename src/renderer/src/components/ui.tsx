import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------
export type IconName =
  | 'play'
  | 'stop'
  | 'refresh'
  | 'edit'
  | 'settings'
  | 'help'
  | 'close'
  | 'plus'
  | 'chevronDown'
  | 'zap'
  | 'trash'
  | 'download'
  | 'external'
  | 'info'
  | 'check'
  | 'user'
  | 'users'
  | 'search'
  | 'steam'

const ICON_PATHS: Record<IconName, React.ReactNode> = {
  play: <path d="M8 5.4v13.2a.6.6 0 0 0 .93.5l10.3-6.6a.6.6 0 0 0 0-1L8.93 4.9A.6.6 0 0 0 8 5.4Z" />,
  stop: <rect x="6.75" y="6.75" width="10.5" height="10.5" rx="2" />,
  refresh: (
    <>
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
      <path d="M8 16H3v5" />
    </>
  ),
  edit: (
    <>
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
      <path d="M14.5 5.5l3 3" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9" />
      <path d="M17 7h3" />
      <circle cx="15" cy="7" r="2" />
      <path d="M4 17h3" />
      <path d="M11 17h9" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.7 9.2a2.4 2.4 0 1 1 4 1.9c-.9.7-1.7 1.2-1.7 2.4" />
      <path d="M12 16.8h.01" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  zap: <path d="M13 2.5 5 13.5h6l-1 8 9-11.5h-6l1-7.5Z" />,
  trash: (
    <>
      <path d="M3.5 6.5h17" />
      <path d="M8.5 6.5V4.8A1.3 1.3 0 0 1 9.8 3.5h4.4a1.3 1.3 0 0 1 1.3 1.3v1.7" />
      <path d="M6.2 6.5l.8 12.1a2 2 0 0 0 2 1.9h6a2 2 0 0 0 2-1.9l.8-12.1" />
      <path d="M10 10.8v5.8M14 10.8v5.8" />
    </>
  ),
  download: (
    <>
      <path d="M12 3.5v11.5" />
      <path d="M7.2 10.2 12 15l4.8-4.8" />
      <path d="M4 17.5v1.8A1.2 1.2 0 0 0 5.2 20.5h13.6A1.2 1.2 0 0 0 20 19.3v-1.8" />
    </>
  ),
  external: (
    <>
      <path d="M14 4h6v6" />
      <path d="M20 4l-8.8 8.8" />
      <path d="M18 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5.5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11.2v5" />
      <path d="M12 7.9h.01" />
    </>
  ),
  check: <path d="M4.5 12.5 9.5 17.5 19.5 6.8" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.8 19.5a6.2 6.2 0 0 1 12.4 0" />
      <path d="M16 4.9a3.4 3.4 0 0 1 0 6.4" />
      <path d="M17.6 14.4a5.6 5.6 0 0 1 3.6 5.1" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  steam: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="15.7" cy="8.6" r="2.1" />
      <circle cx="9.2" cy="13.9" r="2.5" />
      <path d="M7.1 12.6 4.6 11.5" />
      <path d="M11.4 12.4 14 10.1" />
    </>
  )
}

export function Icon({
  name,
  size = 16,
  strokeWidth = 1.8,
  className
}: {
  name: IconName
  size?: number
  strokeWidth?: number
  className?: string
}): React.JSX.Element {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[name]}
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Tooltips
// ---------------------------------------------------------------------------
interface TipRequest {
  text: string
  x: number
  y: number
  top: number
  bottom: number
}

interface TooltipApi {
  show(text: string, el: HTMLElement): void
  hide(): void
}

const TooltipContext = createContext<TooltipApi>({ show: () => undefined, hide: () => undefined })

function TooltipBubble({ tip }: { tip: TipRequest }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const margin = 8
    let left = tip.x
    if (left + rect.width > window.innerWidth - margin) left = window.innerWidth - rect.width - margin
    if (left < margin) left = margin
    let top = tip.bottom + 8
    if (top + rect.height > window.innerHeight - margin) {
      top = tip.top - rect.height - 8
    }
    if (top < margin) top = margin
    setPos({ left, top })
  }, [tip])

  return (
    <div ref={ref} className="tooltip" style={{ left: pos.left, top: pos.top }} role="tooltip">
      {tip.text}
    </div>
  )
}

export function TooltipProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [tip, setTip] = useState<TipRequest | null>(null)
  const timer = useRef<number | null>(null)

  const hide = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    setTip(null)
  }, [])

  const show = useCallback((text: string, el: HTMLElement) => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    if (!text) {
      setTip(null)
      return
    }
    timer.current = window.setTimeout(() => {
      timer.current = null
      const rect = el.getBoundingClientRect()
      setTip({ text, x: rect.left, y: rect.bottom, top: rect.top, bottom: rect.bottom })
    }, 280)
  }, [])

  useEffect(() => () => hide(), [hide])

  const api = useMemo(() => ({ show, hide }), [show, hide])

  return (
    <TooltipContext.Provider value={api}>
      {children}
      {tip ? <TooltipBubble tip={tip} /> : null}
    </TooltipContext.Provider>
  )
}

export function Tip({
  text,
  children,
  block
}: {
  text?: string
  children: React.ReactNode
  block?: boolean
}): React.JSX.Element {
  const api = useContext(TooltipContext)
  if (!text) return <>{children}</>
  return (
    <span
      className={block ? 'tip-wrap block' : 'tip-wrap'}
      onMouseEnter={(e) => api.show(text, e.currentTarget)}
      onMouseLeave={() => api.hide()}
      onMouseDown={() => api.hide()}
    >
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Modal sheet
// ---------------------------------------------------------------------------
export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 640,
  closable = true,
  className = ''
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  width?: number
  closable?: boolean
  className?: string
}): React.JSX.Element {
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && closable) {
        event.preventDefault()
        event.stopPropagation()
        closeRef.current()
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [closable])

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && closable) onClose()
      }}
    >
      <div
        className={`modal ${className}`}
        style={{ width }}
        role="dialog"
        aria-modal="true"
        onContextMenu={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div className="modal-title-block">
            <h2 className="modal-title">{title}</h2>
            {subtitle ? <p className="modal-sub">{subtitle}</p> : null}
          </div>
          {closable ? (
            <button type="button" className="modal-close" onClick={onClose} aria-label="Закрыть">
              <Icon name="close" size={15} />
            </button>
          ) : null}
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  )
}

/** Small in-app confirmation sheet rendered above a modal. */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Да',
  cancelLabel = 'Нет',
  onConfirm,
  onCancel
}: {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
}): React.JSX.Element {
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancelRef.current()
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [])
  return (
    <div
      className="confirm-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      <div className="confirm-box" role="alertdialog" aria-modal="true">
        <div className="confirm-title">{title}</div>
        <div className="confirm-text">{message}</div>
        <div className="confirm-actions">
          <button type="button" className="btn btn-panel" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className="btn btn-accent" onClick={onConfirm} autoFocus>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------
export function Switch({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: React.ReactNode
  disabled?: boolean
}): React.JSX.Element {
  return (
    <label className={`switch${disabled ? ' disabled' : ''}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="switch-track">
        <span className="switch-thumb" />
      </span>
      <span className="switch-text">{label}</span>
    </label>
  )
}

export function Field({
  label,
  hint,
  children
}: {
  label: React.ReactNode
  hint?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="field">
      <div className="field-label">{label}</div>
      {children}
      {hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  )
}

export function Select({
  value,
  onChange,
  options,
  disabled
}: {
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
  disabled?: boolean
}): React.JSX.Element {
  return (
    <div className="select-wrap">
      <select
        className="input select"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <span className="select-caret" aria-hidden="true">
        <Icon name="chevronDown" size={14} />
      </span>
    </div>
  )
}

export function StatusLine({
  status
}: {
  status: { text: string; color: string } | null
}): React.JSX.Element {
  return (
    <div className="dialog-status" style={{ color: status?.color || '#6c6f78' }}>
      {status?.text || '\u00a0'}
    </div>
  )
}
