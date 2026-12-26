import { describe, expect, it } from 'vitest'
import { PALETTE as P } from '../src/shared/palette'
import { EmissionData, fmtDurationLong, formatLocal, monotonicSeconds } from '../src/main/emission'
import {
  EMISSION_POLL_SECONDS,
  STORM_EXPIRY_GRACE_SECONDS,
  addSeconds,
  diffSeconds,
  renderEmissionView,
  renderStormView,
  stormActiveEnd,
  stormDisplayPhase,
  stormDuration,
  stormExpired,
  stormLastEnd
} from '../src/main/status-bars'
import type { EmissionRenderInput, StormRenderInput } from '../src/main/status-bars'
import {
  PHASE_ACTIVE,
  PHASE_ENDING,
  PHASE_PREPARATION,
  STORM_TOTAL_SECONDS,
  StormData
} from '../src/main/storm'

// Local-time reference so formatLocal() stays on the same calendar day.
const REF = new Date(2026, 11, 26, 12, 0, 0)
const at = (seconds: number): Date => addSeconds(REF, seconds)

function emissionData(init: Partial<ConstructorParameters<typeof EmissionData>[0]> = {}): EmissionData {
  return new EmissionData({
    reference: REF,
    monotonic: monotonicSeconds(),
    ...init
  })
}

function stormData(init: Partial<StormData> = {}): StormData {
  return new StormData({
    region: 'ru',
    hasData: true,
    agentLive: true,
    fresh: true,
    agentOnline: true,
    gameConnected: true,
    known: true,
    reference: REF,
    monotonic: monotonicSeconds(),
    ...init
  })
}

function emissionInput(overrides: Partial<EmissionRenderInput> = {}): EmissionRenderInput {
  return {
    enabled: true,
    token: 'token',
    region: 'ru',
    data: null,
    error: '',
    previous: [null, null],
    ...overrides
  }
}

function stormInput(overrides: Partial<StormRenderInput> = {}): StormRenderInput {
  return {
    enabled: true,
    region: 'ru',
    data: null,
    error: '',
    lastEnd: [null, null],
    emissionStart: null,
    seenStart: null,
    ...overrides
  }
}

describe('renderEmissionView — non-data states', () => {
  it('shows disabled and missing-token states', () => {
    const disabled = renderEmissionView(emissionInput({ enabled: false, token: '' }))
    expect(disabled).toMatchObject({
      stateText: '●  ВЫБРОС: СЛЕЖЕНИЕ ВЫКЛЮЧЕНО',
      stateColor: P.MUTED,
      detailText: 'Включите слежение в настройках',
      detailColor: P.MUTED_DARK,
      updatedText: '',
      updatedColor: P.MUTED_DARK,
      barBg: P.CARD,
      barBorder: P.BORDER,
      tooltip: 'Слежение за выбросом (бурей) выключено.\nНажмите, чтобы открыть настройки.'
    })

    const noToken = renderEmissionView(emissionInput({ token: '   ' }))
    expect(noToken).toMatchObject({
      stateText: '●  ВЫБРОС: НЕТ ТОКЕНА',
      stateColor: P.YELLOW,
      detailText: 'Укажите токен API STALZONE в настройках',
      tooltip:
        'Токен API STALZONE не указан — статус выброса недоступен.\n' +
        'Нажмите, чтобы открыть настройки.'
    })
  })

  it('shows loading before the first response', () => {
    const view = renderEmissionView(emissionInput())
    expect(view).toMatchObject({
      stateText: '●  ВЫБРОС: ПРОВЕРКА…',
      stateColor: P.MUTED,
      detailText: 'Запрашиваю статус у API STALZONE',
      detailColor: P.MUTED_DARK,
      updatedText: '',
      tooltip: 'Запрашиваю статус выброса у API STALZONE…'
    })
  })

  it('shows a connection error when no cached data exists', () => {
    const view = renderEmissionView(emissionInput({ error: 'HTTP 500' }))
    expect(view).toMatchObject({
      stateText: '●  ВЫБРОС: НЕТ СВЯЗИ',
      stateColor: P.RED,
      detailText: 'Не удалось получить статус · нажмите, чтобы повторить',
      updatedText: 'ошибка API',
      updatedColor: P.RED,
      tooltip:
        'Не удалось получить статус выброса:\nHTTP 500\n\n' +
        'Нажмите, чтобы повторить запрос.'
    })
  })
})

describe('renderEmissionView — with data', () => {
  it('renders an active emission with timer, previous emission and tooltip', () => {
    const currentStart = at(-125)
    const previousStart = at(-2 * 3600)
    const previousEnd = at(-2 * 3600 + 240)
    const data = emissionData({ currentStart, previousStart, previousEnd })
    const now = data.now()

    const view = renderEmissionView(
      emissionInput({ region: 'eu', data, previous: [previousStart, previousEnd] })
    )
    expect(view.stateText).toBe('⚡  ВЫБРОС ИДЁТ')
    expect(view.stateColor).toBe(P.ACCENT)
    expect(view.detailColor).toBe(P.TEXT)
    expect(view.barBg).toBe(P.ACCENT_SOFT)
    expect(view.barBorder).toBe(P.ACCENT)
    expect(view.detailText).toBe(
      `уже 2 мин 5 с · начался в ${formatLocal(currentStart, { reference: now })}`
    )
    expect(view.updatedText).toBe(`EU · обновлено ${formatLocal(REF, { reference: now })}`)
    expect(view.updatedColor).toBe(P.MUTED_DARK)
    expect(view.tooltip).toContain(
      `Выброс (буря) идёт с ${formatLocal(currentStart, { seconds: true, reference: now })}.`
    )
    expect(view.tooltip).toContain('Длится уже 2 мин 5 с.')
    expect(view.tooltip).toContain(
      `Предыдущий выброс: ${formatLocal(previousStart, { reference: now })}–${formatLocal(previousEnd, { reference: now })} (4 мин).`
    )
    expect(view.tooltip).toContain(
      `Обновлено: ${formatLocal(REF, { seconds: true, reference: now })} (регион EU, опрос каждые 20 с).`
    )
    expect(view.tooltip).toContain('Нажмите, чтобы обновить сейчас.')
  })

  it('omits the previous emission line when there is no previous data', () => {
    const data = emissionData({ currentStart: at(-30) })
    const view = renderEmissionView(emissionInput({ data }))
    expect(view.stateText).toBe('⚡  ВЫБРОС ИДЁТ')
    expect(view.detailText).toContain('уже 30 с')
    expect(view.tooltip).not.toContain('Предыдущий выброс')
  })

  it('renders an idle status with a finished previous emission', () => {
    const previousStart = at(-2 * 3600)
    const previousEnd = at(-117 * 60)
    const data = emissionData({ previousStart, previousEnd })
    const now = data.now()

    const view = renderEmissionView(
      emissionInput({ data, previous: [previousStart, previousEnd] })
    )
    expect(view).toMatchObject({
      stateText: '●  ВЫБРОС НЕ ИДЁТ',
      stateColor: P.GREEN,
      detailColor: P.MUTED,
      barBg: P.CARD,
      barBorder: P.BORDER
    })
    expect(view.detailText).toBe('последний закончился 1 ч 57 мин назад (длился 3 мин)')
    expect(view.updatedText).toBe(`RU · обновлено ${formatLocal(REF, { reference: now })}`)
    expect(view.tooltip).toContain('Выброс (буря) сейчас не идёт.')
    expect(view.tooltip).toContain(
      `Последний выброс: ${formatLocal(previousStart, { seconds: true, reference: now })}–${formatLocal(previousEnd, { seconds: true, reference: now })} (длился 3 мин).`
    )
    expect(view.tooltip).toContain('Закончился 1 ч 57 мин назад.')
  })

  it('renders idle status for previous end without start, and start without end', () => {
    const prevEnd = at(-120)
    const endOnly = emissionData({ previousEnd: prevEnd })
    const endView = renderEmissionView(
      emissionInput({ data: endOnly, previous: [null, prevEnd] })
    )
    expect(endView.detailText).toBe('последний закончился 2 мин назад')
    expect(endView.tooltip).toContain(
      `Последний выброс закончился в ${formatLocal(prevEnd, { seconds: true, reference: endOnly.now() })}.`
    )

    const prevStart = at(-600)
    const startOnly = emissionData({ previousStart: prevStart })
    const startView = renderEmissionView(
      emissionInput({ data: startOnly, previous: [prevStart, null] })
    )
    expect(startView.detailText).toBe('предыдущий выброс ещё не завершён по данным API')
    expect(startView.tooltip).toContain('Выброс сейчас не идёт.')
    expect(startView.tooltip).toContain(
      `Последний известный выброс начался в ${formatLocal(prevStart, { seconds: true, reference: startOnly.now() })}, время окончания API не сообщает.`
    )
  })

  it('renders idle status with no previous emissions known', () => {
    const data = emissionData({})
    const view = renderEmissionView(emissionInput({ data }))
    expect(view.stateText).toBe('●  ВЫБРОС НЕ ИДЁТ')
    expect(view.detailText).toBe('последний выброс неизвестен')
    expect(view.tooltip).toContain('API пока не сообщает о прошлых выбросах.')
  })

  it('keeps cached data but marks a failed refresh in yellow', () => {
    const data = emissionData({ currentStart: at(-60) })
    const base = renderEmissionView(emissionInput({ data }))
    const failed = renderEmissionView(emissionInput({ data, error: 'timeout' }))
    expect(failed.stateText).toBe(base.stateText)
    expect(failed.updatedColor).toBe(P.YELLOW)
    expect(failed.updatedText).toBe(`⚠ нет связи · ${base.updatedText}`)
    expect(failed.tooltip).toContain('\n\n⚠ Последнее обновление не удалось:\ntimeout')
  })
})

describe('storm helper functions', () => {
  it('computes valid storm durations only', () => {
    expect(stormDuration(at(0), at(1800))).toBe(1800)
    expect(stormDuration(at(0), at(45 * 60))).toBe(2700)
    expect(stormDuration(at(0), at(45 * 60 + 1))).toBeNull()
    expect(stormDuration(at(100), at(100))).toBeNull()
    expect(stormDuration(at(100), at(50))).toBeNull()
    expect(stormDuration(null, at(50))).toBeNull()
    expect(stormDuration(at(0), null)).toBeNull()
  })

  it('resolves the expected end of an active or ending storm', () => {
    const expected = at(3000)
    const active = stormData({ phase: PHASE_ACTIVE, startedAt: at(0), expectedEndAt: expected })
    expect(stormActiveEnd(active)?.getTime()).toBe(expected.getTime())

    const ending = stormData({ phase: PHASE_ENDING, startedAt: at(0), expectedEndAt: expected })
    expect(stormActiveEnd(ending)?.getTime()).toBe(expected.getTime())

    const fallback = stormData({ phase: PHASE_ACTIVE, startedAt: at(0), expectedEndAt: null })
    expect(stormActiveEnd(fallback)?.getTime()).toBe(at(STORM_TOTAL_SECONDS).getTime())

    expect(stormActiveEnd(stormData({ phase: PHASE_PREPARATION, startedAt: at(0) }))).toBeNull()
    expect(stormActiveEnd(stormData({ phase: null, startedAt: at(0) }))).toBeNull()
  })

  it('treats an active phase as expired only after its expected end + grace', () => {
    const expected = at(1000)
    const data = stormData({ phase: PHASE_ACTIVE, startedAt: at(0), expectedEndAt: expected })
    expect(stormExpired(data, at(1000 + STORM_EXPIRY_GRACE_SECONDS - 1))).toBe(false)
    expect(stormExpired(data, at(1000 + STORM_EXPIRY_GRACE_SECONDS))).toBe(true)
    expect(stormExpired(data, at(5000))).toBe(true)
    expect(stormExpired(stormData({ phase: null }), at(5000))).toBe(false)
  })

  it('advances PREPARATION to ACTIVE after 21 seconds and hides expired phases', () => {
    const prep = stormData({ phase: PHASE_PREPARATION, startedAt: at(0), expectedEndAt: null })
    expect(stormDisplayPhase(prep, at(20.9))).toBe(PHASE_PREPARATION)
    expect(stormDisplayPhase(prep, at(21))).toBe(PHASE_ACTIVE)
    expect(
      stormDisplayPhase(stormData({ phase: PHASE_PREPARATION, startedAt: null }), at(100))
    ).toBe(PHASE_PREPARATION)

    const active = stormData({ phase: PHASE_ACTIVE, startedAt: at(0), expectedEndAt: at(1800) })
    expect(stormDisplayPhase(active, at(1900))).toBe(PHASE_ACTIVE)
    expect(stormDisplayPhase(active, at(1800 + STORM_EXPIRY_GRACE_SECONDS))).toBeNull()

    const ending = stormData({ phase: PHASE_ENDING, startedAt: at(0), expectedEndAt: at(1800) })
    expect(stormDisplayPhase(ending, at(1700))).toBe(PHASE_ENDING)
    expect(stormDisplayPhase(ending, at(1800 + STORM_EXPIRY_GRACE_SECONDS + 1))).toBeNull()
    expect(stormDisplayPhase(stormData({ phase: null }), at(1000))).toBeNull()
  })

  it('chooses the freshest storm end/start between tracker data and local observation', () => {
    const data = stormData({
      phase: null,
      lastStartedAt: at(-7200),
      lastEndedAt: at(-5400),
      agentLive: false,
      hasData: false
    })
    expect(stormLastEnd(data, null)).toEqual([at(-5400), at(-7200)])

    // Local end more than 30 s newer than API wins and keeps local start.
    expect(stormLastEnd(data, [at(-5300), at(-7100)])).toEqual([at(-5300), at(-7100)])
    expect(stormLastEnd(data, [at(-5300), null])).toEqual([at(-5300), at(-7200)])

    // Local end close to API end, with a complete API duration: keep API.
    expect(stormLastEnd(data, [at(-5390), at(-7190)])).toEqual([at(-5400), at(-7200)])

    // API end is known but its start is not, while local start brackets the end.
    const broken = stormData({
      phase: null,
      lastStartedAt: at(-7200),
      lastEndedAt: null,
      hasData: false
    })
    // lastEndedAt null -> local end wins via the first rule.
    expect(stormLastEnd(broken, [at(-7200), at(-9000)])).toEqual([at(-7200), at(-9000)])

    const apiEndNoStart = stormData({
      phase: null,
      lastEndedAt: at(-5400),
      hasData: false
    })
    // Without a usable API start, API duration is null; local start within 120 s is adopted.
    // (API start is actually lastStartedAt = null here.)
    expect(stormLastEnd(apiEndNoStart, [at(-5390), at(-7200)])).toEqual([
      at(-5400),
      at(-7200)
    ])
  })

  it('extends an expired cached storm using its computed end', () => {
    const data = stormData({
      phase: PHASE_ACTIVE,
      startedAt: at(-2400),
      expectedEndAt: at(-360), // expired at REF
      lastStartedAt: at(-7200),
      lastEndedAt: at(-5400)
    })
    expect(stormExpired(data, REF)).toBe(true)
    expect(stormLastEnd(data, null)).toEqual([at(-360), at(-2400)])
  })
})

describe('renderStormView — non-data states', () => {
  it('shows disabled, loading and error states', () => {
    expect(renderStormView(stormInput({ enabled: false }))).toMatchObject({
      stateText: '❄  БУРЯ: СЛЕЖЕНИЕ ВЫКЛЮЧЕНО',
      stateColor: P.MUTED,
      detailText: 'Включите слежение за бурей в настройках',
      tooltip: 'Слежение за снежной бурей выключено.\nНажмите, чтобы открыть настройки.'
    })

    expect(renderStormView(stormInput())).toMatchObject({
      stateText: '❄  БУРЯ: ПРОВЕРКА…',
      detailText: 'Запрашиваю статус у трекера lunar-zone.ru',
      tooltip: 'Запрашиваю статус снежной бури у трекера lunar-zone.ru…',
      updatedText: ''
    })

    expect(renderStormView(stormInput({ error: 'HTTP 500' }))).toMatchObject({
      stateText: '❄  БУРЯ: НЕТ СВЯЗИ',
      stateColor: P.RED,
      detailText: 'Не удалось получить статус · нажмите, чтобы повторить',
      updatedText: 'ошибка трекера',
      updatedColor: P.RED,
      tooltip:
        'Не удалось получить статус снежной бури:\nHTTP 500\n\n' +
        'Нажмите, чтобы повторить запрос.'
    })
  })

  it('shows a stale-data state with schedule estimate from the last storm', () => {
    const data = stormData({
      hasData: false,
      agentLive: false,
      fresh: false,
      updatedAt: at(-35 * 60)
    })
    const view = renderStormView(
      stormInput({ data, lastEnd: [at(-1800), at(-3600)] })
    )
    expect(view.stateText).toBe('❄  БУРЯ: НЕТ СВЕЖИХ ДАННЫХ')
    expect(view.stateColor).toBe(P.YELLOW)
    expect(view.detailColor).toBe(P.MUTED)
    expect(view.detailText).toBe('последняя закончилась 30 мин назад · следующая ~через 40 мин')
    expect(view.updatedText).toBe('RU · нет свежих данных')
    expect(view.updatedColor).toBe(P.YELLOW)
    expect(view.tooltip).toContain(
      'Трекер lunar-zone.ru сейчас не передаёт свежий статус (наблюдатель за игрой не в сети).'
    )
    expect(view.tooltip).toContain('Последняя буря: ')
    expect(view.tooltip).toContain('(длилась 30 мин), закончилась 30 мин назад.')
    expect(view.tooltip).toContain('Ориентир по расписанию: следующая ~в ')
    expect(view.tooltip).toContain('(через 40 мин). Выброс может сдвинуть время.')
    expect(view.tooltip).toContain(
      `Трекер последний раз обновлялся в ${formatLocal(data.updatedAt!, { seconds: true, reference: data.now() })}.`
    )
    expect(view.tooltip).toContain(
      'Данные стороннего трекера lunar-zone.ru, не официального API STALZONE.'
    )
    expect(view.tooltip).toContain('Нажмите, чтобы обновить сейчас.')
  })

  it('marks an estimate that has already passed and supports no previous data', () => {
    const data = stormData({ hasData: false, agentLive: false })
    const past = renderStormView(
      stormInput({ data, lastEnd: [at(-2 * 3600), at(-2.5 * 3600)] })
    )
    expect(past.detailText).toBe('последняя закончилась 2 ч назад · ориентир уже прошёл')
    expect(past.tooltip).toContain('Ориентир по расписанию был на ')
    expect(past.tooltip).toContain('время прошло, ждём свежих данных трекера.')

    const empty = renderStormView(stormInput({ data, lastEnd: [null, null] }))
    expect(empty.detailText).toBe('трекер не передаёт свежие данные')
    expect(empty.tooltip).not.toContain('Ориентир по расписанию')
  })
})

describe('renderStormView — live phases', () => {
  it('renders PREPARATION with countdown and yellow styling', () => {
    const data = stormData({
      phase: PHASE_PREPARATION,
      startedAt: at(-10),
      expectedEndAt: null
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.stateText).toBe('❄  БУРЯ ПРИБЛИЖАЕТСЯ')
    expect(view.stateColor).toBe(P.YELLOW)
    expect(view.detailColor).toBe(P.TEXT)
    expect(view.barBg).toBe(P.YELLOW_SOFT)
    expect(view.barBorder).toBe(P.YELLOW)
    expect(view.detailText).toBe('начнётся через 10 с · успейте укрыться')
    expect(view.updatedText).toMatch(/^RU · обновлено \d{2}:\d{2}$/)
    expect(view.tooltip).toContain('Снежная буря приближается: нарастание метели.')
    expect(view.tooltip).toContain('Активная фаза начнётся через 10 с.')
    expect(view.tooltip).toContain('Активная фаза длится ~30 минут, затем ~20 с затухания.')
  })

  it('renders the final preparation second and locally promotes old PREPARATION to ACTIVE', () => {
    const almost = stormData({
      phase: PHASE_PREPARATION,
      startedAt: at(-20.4),
      expectedEndAt: null
    })
    const almostView = renderStormView(stormInput({ data: almost }))
    expect(almostView.stateText).toBe('❄  БУРЯ ПРИБЛИЖАЕТСЯ')
    expect(almostView.detailText).toBe('начнётся с секунды на секунду')
    expect(almostView.tooltip).not.toContain('Активная фаза начнётся через')

    const promoted = stormData({
      phase: PHASE_PREPARATION,
      startedAt: at(-60),
      expectedEndAt: at(20 * 60)
    })
    const promotedView = renderStormView(stormInput({ data: promoted }))
    expect(promotedView.stateText).toBe('❄  СНЕЖНАЯ БУРЯ ИДЁТ')
    expect(promotedView.stateColor).toBe(P.ICE)
    expect(promotedView.detailText).toContain('уже 1 мин')
    expect(promotedView.detailText).toContain('закончится ~в ')
    expect(promotedView.tooltip).toContain('Снежная буря идёт с ')
  })

  it('renders an active storm with expected end and probability', () => {
    const data = stormData({
      phase: PHASE_ACTIVE,
      startedAt: at(-600),
      expectedEndAt: at(20 * 60),
      probabilityPercent: 80
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.stateText).toBe('❄  СНЕЖНАЯ БУРЯ ИДЁТ')
    expect(view.stateColor).toBe(P.ICE)
    expect(view.detailColor).toBe(P.TEXT)
    expect(view.barBg).toBe(P.ICE_SOFT)
    expect(view.barBorder).toBe(P.ICE)
    expect(view.detailText).toBe(
      `уже 10 мин · закончится ~в ${formatLocal(at(20 * 60), { reference: data.now() })}`
    )
    expect(view.updatedText).toMatch(/^RU · обновлено \d{2}:\d{2}$/)
    expect(view.tooltip).toContain(
      `Снежная буря идёт с ${formatLocal(at(-600), { seconds: true, reference: data.now() })}.`
    )
    expect(view.tooltip).toContain('Длится уже 10 мин.')
    expect(view.tooltip).toContain('(через 20 мин).')
    expect(view.tooltip).toContain('Вероятность по прогнозу: 80%.')
    expect(view.tooltip).toContain('Источник — сторонний трекер lunar-zone.ru')
  })

  it('renders an active storm whose expected end already passed', () => {
    const data = stormData({
      phase: PHASE_ACTIVE,
      startedAt: at(-31 * 60),
      expectedEndAt: at(-30)
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.stateText).toBe('❄  СНЕЖНАЯ БУРЯ ИДЁТ')
    expect(view.detailText).toBe(
      `уже 31 мин · началась в ${formatLocal(at(-31 * 60), { reference: data.now() })}`
    )
    expect(view.tooltip).toContain('Ожидаемое окончание уже прошло — ждём подтверждения.')
  })

  it('renders an active storm without an expected end using the elapsed fallback', () => {
    const data = stormData({
      phase: PHASE_ACTIVE,
      startedAt: at(-300),
      expectedEndAt: null
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.detailText).toBe(
      `уже 5 мин · началась в ${formatLocal(at(-300), { reference: data.now() })}`
    )
    expect(view.tooltip).not.toContain('Ожидаемое окончание')
  })

  it('renders ENDING with countdown and green styling', () => {
    const data = stormData({
      phase: PHASE_ENDING,
      startedAt: at(-1800),
      expectedEndAt: at(15)
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.stateText).toBe('❄  БУРЯ СТИХАЕТ')
    expect(view.stateColor).toBe(P.GREEN)
    expect(view.detailColor).toBe(P.TEXT)
    expect(view.barBg).toBe(P.GREEN_SOFT)
    expect(view.barBorder).toBe(P.GREEN)
    expect(view.detailText).toBe('закончится через 15 с')
    expect(view.tooltip).toContain('Снежная буря стихает: затухание метели.')
    expect(view.tooltip).toContain('(через 15 с).')
    expect(view.tooltip).toContain('Буря идёт уже 30 мин.')
  })

  it('renders ENDING whose end is due any second', () => {
    const data = stormData({
      phase: PHASE_ENDING,
      startedAt: at(-31 * 60),
      expectedEndAt: at(-10)
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.stateText).toBe('❄  БУРЯ СТИХАЕТ')
    expect(view.detailText).toBe('закончится с секунды на секунду')
    expect(view.tooltip).not.toContain('Ожидаемое окончание')
    expect(view.tooltip).toContain('Буря идёт уже 31 мин.')
  })

  it('marks a phase from a non-live tracker as unconfirmed', () => {
    const data = stormData({
      phase: PHASE_ACTIVE,
      agentLive: false,
      fresh: false,
      startedAt: at(-600),
      expectedEndAt: at(1200)
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.stateText).toBe('❄  СНЕЖНАЯ БУРЯ ИДЁТ')
    expect(view.updatedText).toMatch(/· не подтверждено$/)
    expect(view.tooltip).toContain(
      'Фаза не подтверждена свежими данными наблюдателя — показана по последнему расчёту трекера.'
    )
  })
})

describe('renderStormView — idle, forecast and waiting branches', () => {
  it('renders an unconfirmed expected end', () => {
    const data = stormData({
      phase: null,
      agentLive: true,
      expectedEndAt: at(600),
      startedAt: null
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.stateText).toBe('❄  БУРЯ: СТАТУС НЕ ПОДТВЕРЖДЁН')
    expect(view.stateColor).toBe(P.YELLOW)
    expect(view.detailText).toBe('расчётное окончание через 10 мин · ждём подтверждения')
    expect(view.tooltip).toContain('Трекер ещё не подтвердил окончание снежной бури.')
  })

  it('renders tracker waiting-for-update state', () => {
    const data = stormData({
      phase: null,
      waitingForUpdate: true,
      forecastAt: null,
      expectedEndAt: null,
      nextWindow: null
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.stateText).toBe('❄  БУРЯ: ЖДЁМ ОБНОВЛЕНИЯ')
    expect(view.stateColor).toBe(P.YELLOW)
    expect(view.detailText).toBe('трекер ждёт свежих данных от наблюдателя')
    expect(view.tooltip).toContain('Трекер снежной бури ждёт обновления от наблюдателя за игрой.')
  })

  it('renders an idle forecast from a live tracker', () => {
    const data = stormData({
      phase: null,
      forecastAt: at(600),
      probabilityPercent: 70,
      startedAt: null,
      expectedEndAt: null
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.stateText).toBe('❄  БУРЯ НЕ ИДЁТ')
    expect(view.stateColor).toBe(P.GREEN)
    expect(view.detailColor).toBe(P.MUTED)
    expect(view.barBg).toBe(P.CARD)
    expect(view.barBorder).toBe(P.BORDER)
    expect(view.detailText).toBe(
      `следующая ~в ${formatLocal(at(600), { reference: data.now() })} · через 10 мин`
    )
    expect(view.tooltip).toContain('Снежная буря сейчас не идёт.')
    expect(view.tooltip).toContain('(через 10 мин).')
    expect(view.tooltip).toContain('Вероятность по прогнозу: 70%.')
    expect(view.updatedText).toMatch(/^RU · обновлено \d{2}:\d{2}$/)
  })

  it('renders an overdue forecast awaiting confirmation', () => {
    const data = stormData({
      phase: null,
      forecastAt: at(-120),
      probabilityPercent: 35,
      startedAt: null,
      expectedEndAt: null
    })
    const view = renderStormView(stormInput({ data }))
    expect(view.detailText).toBe(
      `ожидалась в ${formatLocal(at(-120), { reference: data.now() })} · ждём подтверждения начала`
    )
    expect(view.tooltip).toContain('Прогноз обещал начало в ')
    expect(view.tooltip).toContain('трекер ещё не подтвердил его.')
    expect(view.tooltip).toContain('Вероятность по прогнозу: 35%.')
  })

  it('renders forecast windows in the future and already open', () => {
    const future = stormData({
      phase: null,
      forecastAt: null,
      nextWindow: [at(900), at(1800)],
      startedAt: null,
      expectedEndAt: null
    })
    const futureView = renderStormView(stormInput({ data: future }))
    expect(futureView.detailText).toBe(
      `окно ${formatLocal(at(900), { reference: future.now() })}–${formatLocal(at(1800), { reference: future.now() })} · через 15 мин`
    )
    expect(futureView.tooltip).toContain('Ориентировочное окно следующей бури: ')

    const open = stormData({
      phase: null,
      forecastAt: null,
      nextWindow: [at(-300), at(1800)],
      startedAt: null,
      expectedEndAt: null
    })
    const openView = renderStormView(stormInput({ data: open }))
    expect(openView.detailText).toMatch(/уже началось · ждём подтверждения$/)
    expect(openView.tooltip).toContain('Ориентировочное окно следующей бури ')
    expect(openView.tooltip).toContain('уже началось.')
  })

  it('falls back to the schedule estimate or unknown next storm', () => {
    const data = stormData({
      phase: null,
      forecastAt: null,
      nextWindow: null,
      startedAt: null,
      expectedEndAt: null,
      agentLive: false
    })
    const estimate = renderStormView(
      stormInput({ data, lastEnd: [at(-600), at(-2400)] })
    )
    expect(estimate.detailText).toBe('последняя закончилась 10 мин назад · следующая ~через 1 ч')
    expect(estimate.updatedText).toMatch(/· прогноз$/)
    expect(estimate.tooltip).toContain('Ориентир по расписанию: следующая ~в ')
    expect(estimate.tooltip).toContain('(через 1 ч). Выброс может сдвинуть время.')
    expect(estimate.tooltip).toContain(
      'Свежих данных наблюдателя нет — показан расчётный прогноз трекера, а не подтверждённая фаза.'
    )

    const unknown = renderStormView(stormInput({ data, lastEnd: [null, null] }))
    expect(unknown.detailText).toBe('следующая пока неизвестна')
    expect(unknown.tooltip).not.toContain('Ориентир по расписанию')
  })

  it('uses a newer emission start to reset the schedule estimate', () => {
    const data = stormData({
      phase: null,
      forecastAt: null,
      nextWindow: null,
      startedAt: null,
      expectedEndAt: null
    })
    const view = renderStormView(
      stormInput({
        data,
        lastEnd: [at(-3600), at(-5400)],
        emissionStart: at(-600)
      })
    )
    // 1 h ago + 70.5 min = in 10.5 min; emission reset: 10 min ago + 8.5 min = already passed.
    // Like the Python launcher, the past-estimate suffix is only shown in the detail line
    // for non-live data; live data still shows the past estimate in the tooltip.
    expect(view.detailText).toBe('последняя закончилась 1 ч назад')
    expect(view.tooltip).toContain('Ориентир по расписанию был на ')
    expect(view.tooltip).toContain('время прошло, ждём свежих данных трекера.')
  })

  it('keeps cached data but flags a failed refresh, and appends the API estimate', () => {
    const data = stormData({
      phase: null,
      forecastAt: at(600),
      startedAt: null,
      expectedEndAt: null
    })
    const base = renderStormView(stormInput({ data }))
    const failed = renderStormView(stormInput({ data, error: 'tracker timeout' }))
    expect(failed.stateText).toBe(base.stateText)
    expect(failed.updatedText).toBe(`⚠ нет связи · ${base.updatedText}`)
    expect(failed.updatedColor).toBe(P.YELLOW)
    expect(failed.tooltip).toContain('\n\n⚠ Последнее обновление не удалось:\ntracker timeout')
  })
})

describe('status bar timing constants', () => {
  it('polls the emission endpoint every 20 seconds', () => {
    expect(EMISSION_POLL_SECONDS).toBe(20)
    expect(fmtDurationLong(EMISSION_POLL_SECONDS)).toBe('20 с')
  })
})
