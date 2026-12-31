import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  CalendarDayStatus,
  CalendarDayView,
  ConfigView,
  CosmeticState,
  RewardsState
} from '../../../shared/types'
import {
  EVENT_DAYS,
  MILESTONE_REWARDS,
  rewardById,
  rewardForDay,
  type RewardKind
} from '../../../shared/cosmetics'
import { backgroundById, backgroundStyle } from '../backgrounds'
import { themeById } from '../themes'
import { Icon, Modal, Spinner, StatusLine, type IconName } from './ui'

const KIND_LABEL: Record<RewardKind, string> = {
  theme: 'Тема оформления',
  frame: 'Рамка аватара',
  title: 'Титул',
  snowfall: 'Снегопад',
  background: 'Фон'
}

const KIND_ICON: Record<RewardKind, IconName> = {
  theme: 'palette',
  frame: 'star',
  title: 'sparkles',
  snowfall: 'snowflake',
  background: 'image'
}

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

const DAY_STATUS_LABEL: Record<CalendarDayStatus, string> = {
  locked: 'закрыто',
  available: 'можно забрать',
  claimed: 'получено'
}

function errorText(exc: unknown): string {
  if (exc instanceof Error && exc.message) return exc.message
  const text = String(exc ?? '')
  return text || 'Неизвестная ошибка'
}

function pluralDays(n: number): string {
  const mod100 = Math.abs(n) % 100
  const mod10 = mod100 % 10
  if (mod100 >= 11 && mod100 <= 14) return 'дней'
  if (mod10 === 1) return 'день'
  if (mod10 >= 2 && mod10 <= 4) return 'дня'
  return 'дней'
}

function formatMskDate(value: string): string {
  const [y, m, d] = value.split('-')
  return [d, m, y].filter(Boolean).join('.')
}

function RewardPreview({
  rewardId,
  kind
}: {
  rewardId: string
  kind: RewardKind
}): React.JSX.Element {
  if (kind === 'theme') {
    const theme = themeById(rewardId)
    const p = theme.preview
    return (
      <div
        className="cal-preview-theme"
        style={{
          background: `linear-gradient(135deg, ${p.bg}, ${p.panel})`,
          borderColor: p.line,
          color: p.text
        }}
        aria-hidden="true"
      >
        <span style={{ background: p.accent }} />
        <span style={{ background: p.panel, color: p.muted }} />
        <span style={{ background: p.bgSoft }} />
      </div>
    )
  }
  if (kind === 'background') {
    const def = backgroundById(rewardId)
    return (
      <div
        className="cal-preview-bg"
        style={def ? backgroundStyle(def) : undefined}
        aria-hidden="true"
      />
    )
  }
  if (kind === 'frame') {
    return (
      <div className="cal-preview-frame" aria-hidden="true">
        <div className="avatar cal-avatar" data-frame={rewardId}>
          ЯВ
        </div>
      </div>
    )
  }
  if (kind === 'title') {
    return (
      <div className="cal-preview-title" aria-hidden="true">
        <span className="detail-title" data-title={rewardId}>
          Легенда января
        </span>
      </div>
    )
  }
  const blizzard = rewardId === 'snow-blizzard'
  return (
    <div
      className={`cal-preview-snow ${blizzard ? 'cal-preview-snow-blizzard' : 'cal-preview-snow-first'}`}
      aria-hidden="true"
    >
      <Icon name={blizzard ? 'sparkles' : 'snowflake'} size={26} />
    </div>
  )
}

export function CalendarModal({
  rewards,
  cosmetics,
  config,
  onClose
}: {
  rewards: RewardsState
  cosmetics: CosmeticState
  config: ConfigView
  onClose: () => void
}): React.JSX.Element {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const calendar = rewards.calendar
  const [selectedDay, setSelectedDay] = useState<number | null>(null)
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null)
  const [claimSuccess, setClaimSuccess] = useState<string | null>(null)
  const [syncedOnce, setSyncedOnce] = useState(false)

  const initialAvailable = useMemo(() => {
    if (!calendar) return null
    return calendar.days.find((day) => day.status === 'available')?.day ?? null
  }, [calendar])

  useEffect(() => {
    if (selectedDay !== null) return
    if (initialAvailable !== null) {
      setSelectedDay(initialAvailable)
      return
    }
    if (calendar) {
      const claimed = calendar.days.filter((day) => day.status === 'claimed')
      setSelectedDay(claimed.length ? claimed[claimed.length - 1].day : 1)
    }
  }, [calendar, initialAvailable, selectedDay])

  const sync = useCallback(async (): Promise<void> => {
    try {
      await window.exboswitch.rewardsSync()
      if (mounted.current) setNotice(null)
      setSyncedOnce(true)
    } catch (exc) {
      if (mounted.current) setNotice({ text: errorText(exc), tone: 'error' })
    }
  }, [])

  useEffect(() => {
    if (syncedOnce) return
    if (!calendar || rewards.stale) void sync()
  }, [calendar, rewards.stale, sync, syncedOnce])

  const claim = async (day: number): Promise<void> => {
    setNotice(null)
    setClaimSuccess(null)
    try {
      await window.exboswitch.rewardsClaim(day)
      if (mounted.current) {
        setSelectedDay(day)
        const reward = rewardForDay(day)
        setClaimSuccess(
          `Награда «${reward?.name ?? `день ${day}`}» получена! Её можно применить сейчас или позже в настройках «Внешний вид».`
        )
      }
    } catch (exc) {
      if (mounted.current) setNotice({ text: errorText(exc), tone: 'error' })
    }
  }

  const apply = async (rewardId: string): Promise<void> => {
    setNotice(null)
    try {
      await window.exboswitch.rewardsApply(rewardId)
      if (mounted.current) setNotice({ text: 'Награда применена.', tone: 'ok' })
    } catch (exc) {
      if (mounted.current) setNotice({ text: errorText(exc), tone: 'error' })
    }
  }

  const linkSteam = async (): Promise<void> => {
    setNotice(null)
    setClaimSuccess(null)
    try {
      await window.exboswitch.rewardsLinkSteam()
      if (mounted.current) {
        setNotice({
          text: 'Steam привязан. Прогресс календаря сохранён за Steam-аккаунтом.',
          tone: 'ok'
        })
      }
    } catch (exc) {
      if (mounted.current) setNotice({ text: errorText(exc), tone: 'error' })
    }
  }

  const selected: CalendarDayView | null = useMemo(() => {
    if (!calendar || selectedDay === null) return null
    return calendar.days.find((day) => day.day === selectedDay) ?? null
  }, [calendar, selectedDay])

  const firstWeekday = 4
  const cells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: EVENT_DAYS }, (_, index) => index + 1)
  ]
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: Array<Array<number | null>> = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))

  const reward = selected ? rewardById(selected.reward_id) : null
  const busy =
    rewards.syncing ||
    rewards.claimingDay !== null ||
    Boolean(rewards.applyingId) ||
    rewards.linkingSteam
  const phase = calendar?.phase ?? null
  const steamLinked = calendar?.steam?.linked === true
  const steamId = calendar?.steam?.steam_id ?? null

  const isApplied = (rewardId: string, kind: RewardKind): boolean => {
    if (kind === 'theme') return config.theme === rewardId && config.background === 'theme'
    if (kind === 'background') return config.background === rewardId
    if (kind === 'snowfall') return config.snow_effect === rewardId
    if (kind === 'frame') return cosmetics.frame === rewardId
    if (kind === 'title') return cosmetics.title === rewardId
    return false
  }

  const detailStatus = (): string => {
    if (!selected) return ''
    if (selected.status === 'claimed') return 'Награда получена'
    if (selected.status === 'available') return 'Можно забрать сегодня'
    if (phase === 'before') return 'Вахта начнётся 1 января 2027 в 00:00 МСК'
    if (phase === 'ended') return 'Вахта завершена — награда больше недоступна'
    return `Награда откроется ${selected.day} января в 00:00 МСК`
  }

  const claimDate = (() => {
    if (!selected?.claimed_at) return ''
    const date = new Date(selected.claimed_at)
    if (!Number.isFinite(date.getTime())) return ''
    return date.toLocaleDateString('ru-RU')
  })()

  const footer = (
    <div className="cal-footer">
      <StatusLine status={notice ? { text: notice.text, tone: notice.tone } : null} />
      <div className="cal-footer-actions">
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={sync}>
          {rewards.syncing ? <Spinner size={12} /> : <Icon name="refresh" size={12} />}
          Обновить
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
          Закрыть
        </button>
      </div>
    </div>
  )

  return (
    <Modal
      title="Январская вахта"
      subtitle="Ежедневные награды с 1 по 31 января 2027 · время МСК"
      icon="calendar"
      size="xl"
      onClose={onClose}
      className="modal-calendar"
      footer={footer}
    >
      <div className="cal-head">
        <div className="cal-progress">
          <span className="cal-progress-value">
            {calendar ? calendar.progress.claimed : 0}
            <span> / {EVENT_DAYS}</span>
          </span>
          <span className="cal-progress-label">дней закрыто</span>
        </div>
        <div className="cal-server">
          {calendar ? (
            <>
              <Icon name="clock" size={13} />
              {formatMskDate(calendar.now.date_msk)} · {calendar.now.time_msk} МСК
            </>
          ) : (
            'Календарь ещё не загружен'
          )}
        </div>
        {rewards.syncing ? (
          <span className="cal-sync">
            <Spinner size={12} /> Синхронизация…
          </span>
        ) : null}
      </div>

      <div className="cal-steam">
        <div className="cal-steam-info">
          <Icon name="steam" size={14} />
          {steamLinked ? (
            <span>Steam привязан{steamId ? ` · ${steamId}` : ''}</span>
          ) : (
            <span>
              Календарь привязан к этому устройству. Привяжите Steam, чтобы сохранить прогресс
              за Steam-аккаунтом.
            </span>
          )}
        </div>
        {!steamLinked ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={() => void linkSteam()}
          >
            {rewards.linkingSteam ? (
              <Spinner size={12} />
            ) : (
              <Icon name="steam" size={13} />
            )}
            {rewards.linkingSteam ? 'Ожидаем Steam…' : 'Привязать Steam'}
          </button>
        ) : null}
      </div>

      {rewards.linkingSteam ? (
        <div className="cal-note">
          Откройте браузер и подтвердите вход в Steam — после этого окно вернётся в лаунчер
          автоматически.
        </div>
      ) : null}

      {rewards.offline || rewards.error ? (
        <div className="cal-banner" role="status">
          <Icon name="alert" size={14} />
          <span>
            {rewards.error ||
              'Нет связи с сервером наград. Забрать награду можно только онлайн; полученные награды применяются из кэша.'}
          </span>
        </div>
      ) : null}

      {claimSuccess ? (
        <div className="cal-banner cal-banner-success" role="status" aria-live="polite">
          <Icon name="check" size={14} />
          <span>{claimSuccess}</span>
        </div>
      ) : null}

      {!calendar && rewards.syncing ? (
        <div className="cal-loading">
          <Spinner size={16} /> Загружаю календарь…
        </div>
      ) : !calendar ? (
        <div className="cal-empty">
          <div className="cal-empty-title">Календарь пока недоступен</div>
          <p>Проверьте подключение к интернету и попробуйте обновить.</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={sync}>
            Повторить
          </button>
        </div>
      ) : (
        <>
          {phase === 'before' ? (
            <div className="cal-note">
              Вахта ещё не началась: первая награда откроется 1 января 2027 в 00:00 МСК.
            </div>
          ) : phase === 'ended' ? (
            <div className="cal-note">Вахта завершена 31 января 2027. Спасибо за участие!</div>
          ) : null}

          <div className="cal-layout">
            <div className="cal-grid-wrap">
              <div className="cal-weekdays" aria-hidden="true">
                {WEEKDAYS.map((day) => (
                  <span key={day}>{day}</span>
                ))}
              </div>
              <div className="cal-grid">
                {weeks.map((week, wi) => (
                  <React.Fragment key={wi}>
                    {week.map((day, di) => {
                      if (day === null) {
                        return <span key={`empty-${wi}-${di}`} className="cal-cell-empty" />
                      }
                      const item = calendar.days.find((entry) => entry.day === day)
                      const status = item?.status ?? 'locked'
                      const isSelected = selectedDay === day
                      return (
                        <button
                          key={day}
                          type="button"
                          className={`cal-day cal-day-${status}${isSelected ? ' cal-day-selected' : ''}`}
                          aria-pressed={isSelected}
                          aria-label={`День ${day}: ${item?.title ?? ''}, ${DAY_STATUS_LABEL[status]}`}
                          onClick={() => {
                            setSelectedDay(day)
                            setClaimSuccess(null)
                          }}
                        >
                          <span className="cal-day-number">{day}</span>
                          <span className="cal-day-mark" aria-hidden="true">
                            {status === 'claimed' ? (
                              <Icon name="check" size={12} />
                            ) : status === 'available' ? (
                              <Icon name="gift" size={12} />
                            ) : (
                              <Icon name="lock" size={11} />
                            )}
                          </span>
                        </button>
                      )
                    })}
                  </React.Fragment>
                ))}
              </div>

              <div className="cal-milestones">
                {MILESTONE_REWARDS.map((milestone) => {
                  const view = calendar.milestones.find(
                    (entry) => entry.threshold === milestone.milestone
                  )
                  const achieved = Boolean(view?.achieved)
                  const applied = isApplied(milestone.id, milestone.kind)
                  return (
                    <div
                      key={milestone.id}
                      className={`cal-milestone${achieved ? ' cal-milestone-done' : ''}`}
                    >
                      <Icon name={achieved ? 'check' : 'lock'} size={12} />
                      <span>
                        {milestone.milestone} {pluralDays(milestone.milestone as number)} —{' '}
                        {milestone.name}
                      </span>
                      {achieved ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs cal-milestone-apply"
                          disabled={busy || applied}
                          onClick={() => void apply(milestone.id)}
                        >
                          {rewards.applyingId === milestone.id ? (
                            <Spinner size={10} />
                          ) : (
                            <Icon name={KIND_ICON[milestone.kind]} size={11} />
                          )}
                          {applied ? 'Применено' : 'Применить'}
                        </button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>

            <aside className="cal-detail">
              {selected && reward ? (
                <>
                  <div className="cal-detail-label">
                    День {selected.day} · {KIND_LABEL[reward.kind]}
                  </div>
                  <h3 className="cal-detail-title">{reward.name}</h3>
                  <RewardPreview rewardId={reward.id} kind={reward.kind} />
                  <p className="cal-detail-desc">{reward.description}</p>
                  <div className={`cal-detail-status cal-status-${selected.status}`}>
                    <Icon
                      name={
                        selected.status === 'claimed'
                          ? 'check'
                          : selected.status === 'available'
                            ? 'gift'
                            : 'lock'
                      }
                      size={12}
                    />
                    {detailStatus()}
                    {claimDate ? ` · ${claimDate}` : ''}
                  </div>

                  {selected.status === 'available' ? (
                    <button
                      type="button"
                      className="btn btn-primary cal-claim-btn"
                      disabled={busy}
                      onClick={() => void claim(selected.day)}
                    >
                      {rewards.claimingDay === selected.day ? (
                        <Spinner size={12} />
                      ) : (
                        <Icon name="gift" size={14} />
                      )}
                      Забрать награду
                    </button>
                  ) : null}

                  {selected.status === 'claimed' ? (
                    <button
                      type="button"
                      className={
                        isApplied(reward.id, reward.kind)
                          ? 'btn btn-secondary cal-claim-btn'
                          : 'btn btn-primary cal-claim-btn'
                      }
                      disabled={busy || isApplied(reward.id, reward.kind)}
                      onClick={() => void apply(reward.id)}
                    >
                      {rewards.applyingId === reward.id ? (
                        <Spinner size={12} />
                      ) : (
                        <Icon name={KIND_ICON[reward.kind]} size={14} />
                      )}
                      {isApplied(reward.id, reward.kind) ? 'Применено' : 'Применить'}
                    </button>
                  ) : null}

                  {selected.status === 'locked' ? (
                    <p className="cal-detail-hint">
                      {phase === 'before'
                        ? 'Дождитесь начала вахты — награды откроются по одной каждый день января.'
                        : phase === 'ended'
                          ? 'Пропущенную после окончания вахты награду забрать нельзя.'
                          : 'Эта награда ещё закрыта. Загляните в календарь в день открытия.'}
                    </p>
                  ) : null}
                </>
              ) : (
                <div className="cal-detail-empty">Выберите день в календаре</div>
              )}
            </aside>
          </div>
        </>
      )}
    </Modal>
  )
}
