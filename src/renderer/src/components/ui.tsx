import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'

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
  | 'chevronLeft'
  | 'chevronRight'
  | 'zap'
  | 'trash'
  | 'download'
  | 'upload'
  | 'external'
  | 'info'
  | 'alert'
  | 'check'
  | 'user'
  | 'users'
  | 'search'
  | 'steam'
  | 'windowMinimize'
  | 'windowMaximize'
  | 'windowRestore'
  | 'windowClose'
  | 'calendar'
  | 'gift'
  | 'palette'
  | 'image'
  | 'lock'
  | 'snowflake'
  | 'copy'
  | 'clock'
  | 'star'
  | 'folder'
  | 'sparkles'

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
  chevronLeft: <path d="M14.5 6 9 12l5.5 6" />,
  chevronRight: <path d="M9.5 6 15 12l-5.5 6" />,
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
  upload: (
    <>
      <path d="M12 16V4.5" />
      <path d="M7.2 9 12 4.2 16.8 9" />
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
  alert: (
    <>
      <path d="M12 4 3.2 19.2h17.6L12 4Z" />
      <path d="M12 9.6v4.4" />
      <path d="M12 16.8h.01" />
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
  ),
  windowMinimize: <path d="M5 12h14" />,
  windowMaximize: <rect x="5" y="5" width="14" height="14" rx="1.6" />,
  windowRestore: (
    <>
      <rect x="4.5" y="8" width="11.5" height="11.5" rx="1.6" />
      <path d="M8.5 5.5h9.4A1.6 1.6 0 0 1 19.5 7v9.4" />
    </>
  ),
  windowClose: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 9.8h17M8 3v4M16 3v4" />
    </>
  ),
  gift: (
    <>
      <rect x="3.5" y="8" width="17" height="4" rx="1" />
      <path d="M5 12v7.5h14V12M12 8v11.5" />
      <path d="M12 8c-1.6 0-3.8-.5-3.8-2.3A1.9 1.9 0 0 1 10.1 4C11.7 4 12 6.5 12 8Zm0 0c1.6 0 3.8-.5 3.8-2.3A1.9 1.9 0 0 0 13.9 4C12.3 4 12 6.5 12 8Z" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.9-1.8h1.6a3.9 3.9 0 0 0 3.9-3.9c0-3.9-3.7-6.9-8.4-6.9Z" />
      <circle cx="7.8" cy="11.2" r="1" />
      <circle cx="10.2" cy="7.6" r="1" />
      <circle cx="14.4" cy="7.7" r="1" />
      <circle cx="17" cy="11" r="1" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="M4 17l4.6-4.4a1.5 1.5 0 0 1 2 0L15 17M13.5 14.5l1.8-1.7a1.5 1.5 0 0 1 2 0L20 15.5" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
      <path d="M12 14.5v2.2" />
    </>
  ),
  snowflake: (
    <>
      <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
      <path d="M9.5 4.5 12 6.5l2.5-2M9.5 19.5 12 17.5l2.5 2M5.2 10.4l.2-3.1 3 .6M18.8 13.6l-.2 3.1-3-.6M18.8 10.4l-.2-3.1-3 .6M5.2 13.6l.2 3.1 3-.6" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6.8A1.8 1.8 0 0 0 13.7 5H6.8A1.8 1.8 0 0 0 5 6.8v6.9a1.8 1.8 0 0 0 1.8 1.8h1.7" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 1.8" />
    </>
  ),
  star: (
    <path d="m12 3.6 2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8L3.5 9.8l5.9-.9L12 3.6Z" />
  ),
  folder: (
    <path d="M3.5 7.2A2.2 2.2 0 0 1 5.7 5h3.6l2 2.2h7a2.2 2.2 0 0 1 2.2 2.2v7.4a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2V7.2Z" />
  ),
  sparkles: (
    <>
      <path d="M12 4.2l1.6 4.1 4.1 1.6-4.1 1.6L12 15.6l-1.6-4.1L6.3 9.9l4.1-1.6L12 4.2Z" />
      <path d="M18.5 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z" />
      <path d="M5.5 15.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4Z" />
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

export function Spinner({
  size = 14,
  className
}: {
  size?: number
  className?: string
}): React.JSX.Element {
  return (
    <span
      className={className ? `spinner ${className}` : 'spinner'}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  )
}

// ---------------------------------------------------------------------------
// Tooltips
// ---------------------------------------------------------------------------
interface TipRequest {
  text: string
  x: number
  bottom: number
  top: number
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
      setTip({ text, x: rect.left, bottom: rect.bottom, top: rect.top })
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
export type ModalSize = 'sm' | 'md' | 'lg' | 'xl'

const MODAL_WIDTHS: Record<ModalSize, number> = { sm: 440, md: 640, lg: 760, xl: 920 }

export function Modal({
  title,
  subtitle,
  icon,
  onClose,
  children,
  footer,
  width,
  size,
  closable = true,
  className = ''
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  icon?: IconName
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  /** Explicit pixel width; takes precedence over `size`. */
  width?: number
  size?: ModalSize
  closable?: boolean
  className?: string
}): React.JSX.Element {
  const titleId = useId()
  const subId = useId()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const dialogRef = useRef<HTMLDivElement>(null)
  const resolvedSize: ModalSize = size ?? 'md'

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !closable) return
      if (document.querySelector('.confirm-backdrop')) return
      const modals = document.querySelectorAll('.modal')
      if (modals.length > 1 && modals[modals.length - 1] !== dialogRef.current) return
      event.preventDefault()
      event.stopPropagation()
      closeRef.current()
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [closable])

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && closable) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className={`modal modal-${resolvedSize}${className ? ` ${className}` : ''}`}
        style={width ? { width } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subId : undefined}
        onContextMenu={(e) => e.stopPropagation()}
      >
        <div className={`modal-head${icon ? ' has-icon' : ''}`}>
          {icon ? (
            <span className="modal-head-icon" aria-hidden="true">
              <Icon name={icon} size={18} />
            </span>
          ) : null}
          <div className="modal-title-block">
            <h2 className="modal-title" id={titleId}>
              {title}
            </h2>
            {subtitle ? (
              <p className="modal-sub" id={subId}>
                {subtitle}
              </p>
            ) : null}
          </div>
          {closable ? (
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm modal-close"
              onClick={onClose}
              aria-label="Закрыть"
            >
              <Icon name="close" size={15} />
            </button>
          ) : null}
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body
  )
}

/** Small in-app confirmation sheet rendered above a modal. */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Да',
  cancelLabel = 'Нет',
  danger = false,
  icon,
  onConfirm,
  onCancel
}: {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  icon?: IconName
  onConfirm: () => void
  onCancel: () => void
}): React.JSX.Element {
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel
  const boxRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      const boxes = document.querySelectorAll('.confirm-box')
      if (boxes.length > 1 && boxes[boxes.length - 1] !== boxRef.current) return
      event.preventDefault()
      event.stopPropagation()
      cancelRef.current()
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [])
  return createPortal(
    <div
      className="confirm-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      <div
        ref={boxRef}
        className={`confirm-box${danger ? ' confirm-danger' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="confirm-head">
          <span
            className={`confirm-icon${danger ? ' danger' : ''}`}
            aria-hidden="true"
          >
            <Icon name={icon ?? (danger ? 'alert' : 'info')} size={17} />
          </span>
          <div className="confirm-title" id={titleId}>
            {title}
          </div>
        </div>
        <div className="confirm-text">{message}</div>
        <div className="confirm-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            autoFocus={danger}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            autoFocus={!danger}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: React.ReactNode
  description?: React.ReactNode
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
      <span className="switch-text-wrap">
        <span className="switch-text">{label}</span>
        {description ? <span className="switch-desc">{description}</span> : null}
      </span>
    </label>
  )
}

export function Field({
  label,
  hint,
  error,
  className = '',
  children
}: {
  label: React.ReactNode
  hint?: React.ReactNode
  error?: React.ReactNode
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className={`field${className ? ` ${className}` : ''}`}>
      <div className="field-label">{label}</div>
      {children}
      {error ? <div className="field-error">{error}</div> : null}
      {hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  )
}

export function Select({
  value,
  onChange,
  options,
  disabled,
  ariaLabel
}: {
  value: string
  onChange: (value: string) => void
  options: Array<{ value: string; label: string }>
  disabled?: boolean
  ariaLabel?: string
}): React.JSX.Element {
  return (
    <div className="select-wrap">
      <select
        className="input select"
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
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

export type StatusTone = 'muted' | 'info' | 'warn' | 'ok' | 'error'

export function StatusLine({
  status,
  className = ''
}: {
  status: { text: string; tone?: StatusTone; color?: string } | null
  className?: string
}): React.JSX.Element {
  const text = status?.text ?? ''
  const lacksTone = !status?.tone && !status?.color
  return (
    <div
      className={[
        'dialog-status',
        text ? 'has-status' : '',
        status?.tone ? `tone-${status.tone}` : lacksTone && text ? 'tone-error' : '',
        className
      ]
        .filter(Boolean)
        .join(' ')}
      style={status?.color ? { color: status.color } : undefined}
      role="status"
      aria-live="polite"
    >
      {text || '\u00a0'}
    </div>
  )
}
