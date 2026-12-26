/** Pure renderers for the emission (выброс) and snowstorm (буря) status bars.
 *
 * Text, colours and tooltips are ported 1:1 from the Python launcher so the
 * UI keeps the exact wording users are used to.
 */
import { PALETTE as P } from '../shared/palette'
import type { EmissionView, StormView } from '../shared/types'
import type { EmissionData } from './emission'
import { fmtAgo, fmtDuration, fmtDurationLong, formatLocal } from './emission'
import type { StormData } from './storm'
import {
  EMISSION_TO_STORM_SECONDS,
  EMISSION_DURATION_SECONDS,
  PHASE_ACTIVE,
  PHASE_ENDING,
  PHASE_PREPARATION,
  STORM_PHASES,
  estimateNextStart
} from './storm'

export const EMISSION_POLL_SECONDS = 20
export const STORM_POLL_SECONDS = 30 * 60
export const STORM_EXPIRY_GRACE_SECONDS = 2 * 60
export const STORM_PREPARATION_SECONDS = 21
export const EMISSION_POLL_SECONDS_LABEL = fmtDuration(EMISSION_POLL_SECONDS)
export const STORM_POLL_SECONDS_LABEL = fmtDuration(STORM_POLL_SECONDS)

export function diffSeconds(later: Date, earlier: Date): number {
  return (later.getTime() - earlier.getTime()) / 1000
}

export function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000)
}

// ---------------------------------------------------------------------------
// Emission
// ---------------------------------------------------------------------------

export interface EmissionRenderInput {
  enabled: boolean
  token: string
  region: string
  data: EmissionData | null
  error: string
  /** Latest finished emission: [start, end]. */
  previous: [Date | null, Date | null]
}

export function renderEmissionView(input: EmissionRenderInput): EmissionView {
  const { enabled, token, region, data, error, previous } = input
  const cleanToken = (token || '').trim()
  let stateColor: string = P.MUTED
  let detailColor: string = P.MUTED_DARK
  let stateText = '●  ВЫБРОС: ПРОВЕРКА…'
  let detailText = 'Запрашиваю статус у API STALZONE'
  let updatedText = ''
  let updatedColor: string = P.MUTED_DARK
  let barBg: string = P.CARD
  let barBorder: string = P.BORDER
  let tooltip = ''

  const nowDt = data !== null ? data.now() : null
  if (!enabled) {
    stateText = '●  ВЫБРОС: СЛЕЖЕНИЕ ВЫКЛЮЧЕНО'
    detailText = 'Включите слежение в настройках'
    tooltip = 'Слежение за выбросом (бурей) выключено.\nНажмите, чтобы открыть настройки.'
  } else if (!cleanToken) {
    stateColor = P.YELLOW
    stateText = '●  ВЫБРОС: НЕТ ТОКЕНА'
    detailText = 'Укажите токен API STALZONE в настройках'
    tooltip =
      'Токен API STALZONE не указан — статус выброса недоступен.\n' +
      'Нажмите, чтобы открыть настройки.'
  } else if (data === null) {
    if (error) {
      stateColor = P.RED
      updatedColor = P.RED
      stateText = '●  ВЫБРОС: НЕТ СВЯЗИ'
      detailText = 'Не удалось получить статус · нажмите, чтобы повторить'
      updatedText = 'ошибка API'
      tooltip =
        `Не удалось получить статус выброса:\n${error}\n\n` +
        'Нажмите, чтобы повторить запрос.'
    } else {
      tooltip = 'Запрашиваю статус выброса у API STALZONE…'
    }
  } else {
    const now = nowDt as Date
    const regionLabel = region.toUpperCase()
    const [prevStart, prevEnd] = previous
    updatedText = `${regionLabel} · обновлено ${formatLocal(data.reference, { reference: now })}`
    if (data.currentStart !== null) {
      const elapsed = Math.max(0, diffSeconds(now, data.currentStart))
      const started = formatLocal(data.currentStart, { reference: now })
      stateColor = P.ACCENT
      detailColor = P.TEXT
      barBg = P.ACCENT_SOFT
      barBorder = P.ACCENT
      stateText = '⚡  ВЫБРОС ИДЁТ'
      detailText = `уже ${fmtDurationLong(elapsed)} · начался в ${started}`
      const lines = [
        'Выброс (буря) идёт с ' + formatLocal(data.currentStart, { seconds: true, reference: now }) + '.',
        `Длится уже ${fmtDurationLong(elapsed)}.`
      ]
      if (prevStart !== null && prevEnd !== null) {
        const previousDuration = fmtDuration(Math.max(0, diffSeconds(prevEnd, prevStart)))
        lines.push(
          'Предыдущий выброс: ' +
            formatLocal(prevStart, { reference: now }) +
            '–' +
            formatLocal(prevEnd, { reference: now }) +
            ` (${previousDuration}).`
        )
      }
      tooltip = lines.join('\n')
    } else {
      stateColor = P.GREEN
      detailColor = P.MUTED
      stateText = '●  ВЫБРОС НЕ ИДЁТ'
      if (prevEnd !== null) {
        const ago = Math.max(0, diffSeconds(now, prevEnd))
        const duration = prevStart !== null ? Math.max(0, diffSeconds(prevEnd, prevStart)) : null
        const suffix = duration !== null ? ` (длился ${fmtDuration(duration)})` : ''
        detailText = `последний закончился ${fmtAgo(ago)}${suffix}`
        const lines = ['Выброс (буря) сейчас не идёт.']
        if (prevStart !== null) {
          const dur = duration as number
          lines.push(
            'Последний выброс: ' +
              formatLocal(prevStart, { seconds: true, reference: now }) +
              '–' +
              formatLocal(prevEnd, { seconds: true, reference: now }) +
              (duration !== null ? ` (длился ${fmtDuration(dur)}).` : '.')
          )
        } else {
          lines.push(
            'Последний выброс закончился в ' +
              formatLocal(prevEnd, { seconds: true, reference: now }) +
              '.'
          )
        }
        lines.push(`Закончился ${fmtAgo(ago)}.`)
        tooltip = lines.join('\n')
      } else if (prevStart !== null) {
        detailText = 'предыдущий выброс ещё не завершён по данным API'
        tooltip =
          'Выброс сейчас не идёт.\nПоследний известный выброс начался в ' +
          formatLocal(prevStart, { seconds: true, reference: now }) +
          ', время окончания API не сообщает.'
      } else {
        detailText = 'последний выброс неизвестен'
        tooltip = 'Выброс (буря) сейчас не идёт.\nAPI пока не сообщает о прошлых выбросах.'
      }
    }
    tooltip +=
      '\n\nОбновлено: ' +
      formatLocal(data.reference, { seconds: true, reference: now }) +
      ` (регион ${regionLabel}, опрос каждые ${EMISSION_POLL_SECONDS_LABEL}).`
    if (error) {
      updatedColor = P.YELLOW
      updatedText = `⚠ нет связи · ${updatedText}`
      tooltip += `\n\n⚠ Последнее обновление не удалось:\n${error}`
    }
    tooltip += '\nНажмите, чтобы обновить сейчас.'
  }

  return {
    stateText,
    stateColor,
    detailText,
    detailColor,
    updatedText,
    updatedColor,
    barBg,
    barBorder,
    tooltip
  }
}

// ---------------------------------------------------------------------------
// Snowstorm
// ---------------------------------------------------------------------------

export function stormDuration(start: Date | null, end: Date | null): number | null {
  if (start === null || end === null) return null
  const delta = diffSeconds(end, start)
  if (delta > 0 && delta <= 45 * 60) return delta
  return null
}

/** Expected end of the cached active phase, if it is active/ending. */
export function stormActiveEnd(data: StormData): Date | null {
  if (data.phase !== PHASE_ACTIVE && data.phase !== PHASE_ENDING) return null
  let end = data.expectedEndAt
  if (end === null && data.startedAt !== null) {
    end = addSeconds(data.startedAt, 30 * 60 + 40)
  }
  return end
}

/** Cached active phase whose expected end is already well in the past. */
export function stormExpired(data: StormData, nowDt: Date): boolean {
  const end = stormActiveEnd(data)
  return end !== null && nowDt.getTime() >= end.getTime() + STORM_EXPIRY_GRACE_SECONDS * 1000
}

/** Phase to show, advanced locally between rare tracker polls. */
export function stormDisplayPhase(data: StormData, nowDt: Date): string | null {
  const phase = data.phase
  if (phase === PHASE_PREPARATION) {
    const start = data.startedAt
    if (start !== null && nowDt.getTime() >= start.getTime() + STORM_PREPARATION_SECONDS * 1000) {
      return PHASE_ACTIVE
    }
    return phase
  }
  if (phase === PHASE_ACTIVE || phase === PHASE_ENDING) {
    if (stormExpired(data, nowDt)) return null
  }
  return phase
}

/** Last storm end/start: tracker data, or locally observed if newer. */
export function stormLastEnd(
  data: StormData,
  localEnd: [Date, Date | null] | null
): [Date | null, Date | null] {
  let apiEnd: Date | null = data.lastEndedAt
  let apiStart: Date | null = data.lastStartedAt
  if (stormExpired(data, data.now())) {
    const expiredEnd = stormActiveEnd(data)
    if (expiredEnd !== null && (apiEnd === null || expiredEnd.getTime() > apiEnd.getTime())) {
      apiEnd = expiredEnd
      apiStart = data.startedAt || apiStart
    }
  }
  const local = localEnd
  if (local === null) return [apiEnd, apiStart]
  const [localEndAt, localStart] = local
  if (apiEnd === null || diffSeconds(localEndAt, apiEnd) > 30) {
    return [localEndAt, localStart || apiStart]
  }
  if (
    stormDuration(apiStart, apiEnd) === null &&
    localStart !== null &&
    Math.abs(diffSeconds(apiEnd, localEndAt)) <= 120
  ) {
    return [apiEnd, localStart]
  }
  return [apiEnd, apiStart]
}

export interface StormRenderInput {
  enabled: boolean
  region: string
  data: StormData | null
  error: string
  /** [end, start] of the latest storm, already resolved via stormLastEnd(). */
  lastEnd: [Date | null, Date | null]
  emissionStart: Date | null
  seenStart: Date | null
}

export function renderStormView(input: StormRenderInput): StormView {
  const { enabled, region, data, error, lastEnd, emissionStart, seenStart } = input
  const regionLabel = region.toUpperCase()
  let stateColor: string = P.MUTED
  let detailColor: string = P.MUTED_DARK
  let stateText = '❄  БУРЯ: ПРОВЕРКА…'
  let detailText = 'Запрашиваю статус у трекера lunar-zone.ru'
  let updatedText = ''
  let updatedColor: string = P.MUTED_DARK
  let barBg: string = P.CARD
  let barBorder: string = P.BORDER
  let tooltip = ''

  const nowDt = data !== null ? data.now() : null
  if (!enabled) {
    stateText = '❄  БУРЯ: СЛЕЖЕНИЕ ВЫКЛЮЧЕНО'
    detailText = 'Включите слежение за бурей в настройках'
    tooltip =
      'Слежение за снежной бурей выключено.\nНажмите, чтобы открыть настройки.'
  } else if (data === null) {
    if (error) {
      stateColor = P.RED
      updatedColor = P.RED
      stateText = '❄  БУРЯ: НЕТ СВЯЗИ'
      detailText = 'Не удалось получить статус · нажмите, чтобы повторить'
      updatedText = 'ошибка трекера'
      tooltip =
        `Не удалось получить статус снежной бури:\n${error}\n\n` +
        'Нажмите, чтобы повторить запрос.'
    } else {
      tooltip = 'Запрашиваю статус снежной бури у трекера lunar-zone.ru…'
    }
  } else {
    const now = nowDt as Date
    const live = data.hasData
    const phase = stormDisplayPhase(data, now)
    const [effEnd, effStart] = lastEnd
    const lastDuration = stormDuration(effStart, effEnd)
    const estimate = estimateNextStart(effEnd, emissionStart)
    const estSeconds =
      estimate !== null && estimate.getTime() > now.getTime() ? diffSeconds(estimate, now) : null
    let lastLine = ''
    if (effEnd !== null) {
      const ago = Math.max(0, diffSeconds(now, effEnd))
      if (lastDuration !== null && effStart !== null) {
        lastLine =
          'Последняя буря: ' +
          formatLocal(effStart, { seconds: true, reference: now }) +
          '–' +
          formatLocal(effEnd, { seconds: true, reference: now }) +
          ` (длилась ${fmtDuration(lastDuration)}), ` +
          `закончилась ${fmtAgo(ago)}.`
      } else {
        lastLine =
          'Последняя буря закончилась в ' +
          formatLocal(effEnd, { seconds: true, reference: now }) +
          ` (${fmtAgo(ago)}).`
      }
    }

    if (!live) {
      stateColor = P.YELLOW
      detailColor = P.MUTED
      stateText = '❄  БУРЯ: НЕТ СВЕЖИХ ДАННЫХ'
      const lines = [
        'Трекер lunar-zone.ru сейчас не передаёт свежий статус ' +
          '(наблюдатель за игрой не в сети).'
      ]
      if (effEnd !== null) {
        const ago = Math.max(0, diffSeconds(now, effEnd))
        detailText = `последняя закончилась ${fmtAgo(ago)}`
        if (estSeconds !== null) {
          detailText += ` · следующая ~через ${fmtDuration(estSeconds)}`
        } else if (estimate !== null) {
          detailText += ' · ориентир уже прошёл'
        }
      } else {
        detailText = 'трекер не передаёт свежие данные'
      }
      if (lastLine) lines.push(lastLine)
      if (estSeconds !== null && estimate !== null) {
        const when = formatLocal(estimate, { reference: now })
        lines.push(
          `Ориентир по расписанию: следующая ~в ${when} ` +
            `(через ${fmtDuration(estSeconds)}). ` +
            'Выброс может сдвинуть время.'
        )
      } else if (estimate !== null) {
        const when = formatLocal(estimate, { reference: now })
        lines.push(
          `Ориентир по расписанию был на ${when} — время прошло, ` +
            'ждём свежих данных трекера.'
        )
      }
      if (data.updatedAt !== null) {
        lines.push(
          'Трекер последний раз обновлялся в ' +
            formatLocal(data.updatedAt, { seconds: true, reference: now }) +
            '.'
        )
      }
      tooltip = lines.join('\n')
      updatedText = `${regionLabel} · нет свежих данных`
      updatedColor = P.YELLOW
    } else {
      let regionNote: string
      if (data.agentLive) {
        regionNote = ''
      } else if (phase !== null && STORM_PHASES.includes(phase)) {
        regionNote = ' · не подтверждено'
      } else {
        regionNote = ' · прогноз'
      }
      updatedText =
        `${regionLabel} · обновлено ${formatLocal(data.reference, { reference: now })}` +
        regionNote

      if (phase === PHASE_PREPARATION) {
        const start = data.startedAt || data.lastStartedAt || now
        const elapsed = Math.max(0, diffSeconds(now, start))
        const left = Math.max(0, 20 - elapsed)
        stateColor = P.YELLOW
        detailColor = P.TEXT
        barBg = P.YELLOW_SOFT
        barBorder = P.YELLOW
        stateText = '❄  БУРЯ ПРИБЛИЖАЕТСЯ'
        if (left >= 1) {
          detailText = `начнётся через ${Math.round(left)} с · успейте укрыться`
        } else {
          detailText = 'начнётся с секунды на секунду'
        }
        const lines = [
          'Снежная буря приближается: нарастание метели.',
          'Нарастание началось в ' +
            formatLocal(start, { seconds: true, reference: now }) +
            '.'
        ]
        if (left >= 1) lines.push(`Активная фаза начнётся через ${Math.round(left)} с.`)
        lines.push('Активная фаза длится ~30 минут, затем ~20 с затухания.')
        if (lastLine) lines.push(lastLine)
        tooltip = lines.join('\n')
      } else if (phase === PHASE_ACTIVE) {
        const start = data.startedAt || data.lastStartedAt || now
        const elapsed = Math.max(0, diffSeconds(now, start))
        stateColor = P.ICE
        detailColor = P.TEXT
        barBg = P.ICE_SOFT
        barBorder = P.ICE
        stateText = '❄  СНЕЖНАЯ БУРЯ ИДЁТ'
        const end = data.expectedEndAt
        if (end !== null && end.getTime() > now.getTime()) {
          detailText =
            `уже ${fmtDurationLong(elapsed)} · ` +
            `закончится ~в ${formatLocal(end, { reference: now })}`
        } else {
          detailText =
            `уже ${fmtDurationLong(elapsed)} · ` +
            `началась в ${formatLocal(start, { reference: now })}`
        }
        const lines = [
          'Снежная буря идёт с ' + formatLocal(start, { seconds: true, reference: now }) + '.',
          `Длится уже ${fmtDurationLong(elapsed)}.`
        ]
        if (end !== null) {
          if (end.getTime() > now.getTime()) {
            const left = diffSeconds(end, now)
            lines.push(
              'Ожидаемое окончание: в ' +
                formatLocal(end, { seconds: true, reference: now }) +
                ` (через ${fmtDuration(left)}).`
            )
          } else {
            lines.push('Ожидаемое окончание уже прошло — ждём подтверждения.')
          }
        }
        if (data.probabilityPercent !== null) {
          lines.push(`Вероятность по прогнозу: ${data.probabilityPercent}%.`)
        }
        if (lastLine) lines.push(lastLine)
        tooltip = lines.join('\n')
      } else if (phase === PHASE_ENDING) {
        stateColor = P.GREEN
        detailColor = P.TEXT
        barBg = P.GREEN_SOFT
        barBorder = P.GREEN
        stateText = '❄  БУРЯ СТИХАЕТ'
        const end = data.expectedEndAt
        if (end !== null && end.getTime() > now.getTime()) {
          const left = diffSeconds(end, now)
          detailText = `закончится через ${Math.max(1, Math.round(left))} с`
        } else {
          detailText = 'закончится с секунды на секунду'
        }
        const start = data.startedAt || seenStart
        const lines = ['Снежная буря стихает: затухание метели.']
        if (end !== null && end.getTime() > now.getTime()) {
          const left = diffSeconds(end, now)
          lines.push(
            'Ожидаемое окончание: в ' +
              formatLocal(end, { seconds: true, reference: now }) +
              ` (через ${Math.max(1, Math.round(left))} с).`
          )
        }
        if (start !== null) {
          const elapsed = Math.max(0, diffSeconds(now, start))
          lines.push(`Буря идёт уже ${fmtDurationLong(elapsed)}.`)
        }
        if (lastLine) lines.push(lastLine)
        tooltip = lines.join('\n')
      } else if (data.expectedEndAt !== null && data.expectedEndAt.getTime() > now.getTime()) {
        const end = data.expectedEndAt
        const left = diffSeconds(end, now)
        stateColor = P.YELLOW
        detailColor = P.TEXT
        stateText = '❄  БУРЯ: СТАТУС НЕ ПОДТВЕРЖДЁН'
        detailText =
          `расчётное окончание через ${fmtDuration(left)} · ` +
          'ждём подтверждения'
        const lines = [
          'Трекер ещё не подтвердил окончание снежной бури.',
          'Расчётное окончание: в ' +
            formatLocal(end, { seconds: true, reference: now }) +
            ` (через ${fmtDuration(left)}).`
        ]
        if (lastLine) lines.push(lastLine)
        tooltip = lines.join('\n')
      } else if (data.waitingForUpdate) {
        stateColor = P.YELLOW
        detailColor = P.MUTED
        stateText = '❄  БУРЯ: ЖДЁМ ОБНОВЛЕНИЯ'
        detailText = 'трекер ждёт свежих данных от наблюдателя'
        const lines = [
          'Трекер снежной бури ждёт обновления от наблюдателя ' +
            'за игрой.'
        ]
        if (lastLine) lines.push(lastLine)
        tooltip = lines.join('\n')
      } else {
        const forecast = data.forecastAt
        const window = data.nextWindow
        stateColor = P.GREEN
        detailColor = P.MUTED
        stateText = '❄  БУРЯ НЕ ИДЁТ'
        const lines = ['Снежная буря сейчас не идёт.']
        if (forecast !== null && forecast.getTime() > now.getTime()) {
          const left = diffSeconds(forecast, now)
          const when = formatLocal(forecast, { reference: now })
          detailText = `следующая ~в ${when} · через ${fmtDuration(left)}`
          lines.push(
            `Следующая буря ожидается в ${when} ` + `(через ${fmtDuration(left)}).`
          )
          if (data.probabilityPercent !== null) {
            lines.push(`Вероятность по прогнозу: ${data.probabilityPercent}%.`)
          }
        } else if (forecast !== null) {
          const when = formatLocal(forecast, { reference: now })
          detailText = `ожидалась в ${when} · ждём подтверждения начала`
          lines.push(
            `Прогноз обещал начало в ${when}, ` + 'трекер ещё не подтвердил его.'
          )
          if (data.probabilityPercent !== null) {
            lines.push(`Вероятность по прогнозу: ${data.probabilityPercent}%.`)
          }
        } else if (window !== null && window[1].getTime() > now.getTime()) {
          const wStart = formatLocal(window[0], { reference: now })
          const wEnd = formatLocal(window[1], { reference: now })
          if (window[0].getTime() > now.getTime()) {
            const left = diffSeconds(window[0], now)
            detailText = `окно ${wStart}–${wEnd} · ` + `через ${fmtDuration(left)}`
            lines.push(
              `Ориентировочное окно следующей бури: ` +
                `${wStart}–${wEnd} ` +
                `(через ${fmtDuration(left)}).`
            )
          } else {
            detailText =
              `окно ${wStart}–${wEnd} уже началось · ` + 'ждём подтверждения'
            lines.push(
              `Ориентировочное окно следующей бури ` + `${wStart}–${wEnd} уже началось.`
            )
          }
        } else {
          if (effEnd !== null) {
            const ago = Math.max(0, diffSeconds(now, effEnd))
            detailText = `последняя закончилась ${fmtAgo(ago)}`
            if (estSeconds !== null) {
              detailText += ` · следующая ~через ` + `${fmtDuration(estSeconds)}`
            }
          } else {
            detailText = 'следующая пока неизвестна'
          }
          if (estSeconds !== null && estimate !== null) {
            const when = formatLocal(estimate, { reference: now })
            lines.push(
              `Ориентир по расписанию: следующая ~в ${when} ` +
                `(через ${fmtDuration(estSeconds)}). ` +
                'Выброс может сдвинуть время.'
            )
          } else if (estimate !== null) {
            const when = formatLocal(estimate, { reference: now })
            lines.push(
              `Ориентир по расписанию был на ${when} — ` +
                'время прошло, ждём свежих данных трекера.'
            )
          }
        }
        if (lastLine) lines.push(lastLine)
        tooltip = lines.join('\n')
      }
    }

    tooltip +=
      '\n\nОбновлено: ' +
      formatLocal(data.reference, { seconds: true, reference: now }) +
      ` (регион ${regionLabel}, опрос каждые ${STORM_POLL_SECONDS_LABEL}).`
    if (live) {
      tooltip +=
        '\nИсточник — сторонний трекер lunar-zone.ru ' +
        '(не официальное API STALZONE).'
      if (!data.agentLive) {
        if (phase !== null && STORM_PHASES.includes(phase)) {
          tooltip +=
            '\nФаза не подтверждена свежими данными наблюдателя — ' +
            'показана по последнему расчёту трекера.'
        } else {
          tooltip +=
            '\nСвежих данных наблюдателя нет — показан расчётный ' +
            'прогноз трекера, а не подтверждённая фаза.'
        }
      }
    } else {
      tooltip +=
        '\nДанные стороннего трекера lunar-zone.ru, ' +
        'не официального API STALZONE.'
    }
    if (error) {
      updatedColor = P.YELLOW
      updatedText = `⚠ нет связи · ${updatedText}`
      tooltip += `\n\n⚠ Последнее обновление не удалось:\n${error}`
    }
    tooltip += '\nНажмите, чтобы обновить сейчас.'
  }

  return {
    stateText,
    stateColor,
    detailText,
    detailColor,
    updatedText,
    updatedColor,
    barBg,
    barBorder,
    tooltip
  }
}

// Keep imports explicit for tree-shaking/tests.
export { EMISSION_DURATION_SECONDS, EMISSION_TO_STORM_SECONDS }
