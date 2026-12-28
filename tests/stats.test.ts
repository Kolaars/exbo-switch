import { describe, expect, it } from 'vitest'
import {
  NONE_STAT_NAMES,
  STAT_CATEGORIES,
  STAT_DEFINITIONS,
  buildCharacterStats,
  formatDecimal,
  formatDurationMs,
  formatInteger,
  formatStatValue,
  summarizeMatchHistory
} from '../src/shared/stats'

describe('stats reference', () => {
  it('contains all 155 official stats grouped into 8 categories', () => {
    expect(Object.keys(STAT_DEFINITIONS)).toHaveLength(155)
    expect(STAT_CATEGORIES.map((category) => category.key)).toEqual([
      'EXPLORATION',
      'SURVIVAL',
      'COMBAT',
      'ECONOMY',
      'SESSION_MODES',
      'MINIGAMES',
      'HIDEOUT',
      'NONE'
    ])
    expect(Object.keys(NONE_STAT_NAMES)).toHaveLength(8)
  })

  it('uses Russian names and types from the official database', () => {
    expect(STAT_DEFINITIONS['dun-pas']).toMatchObject({
      id: 'dun-pas',
      name: 'Данжей пройдено',
      category: 'EXPLORATION',
      type: 'INTEGER'
    })
    expect(STAT_DEFINITIONS['pla-tim']).toMatchObject({
      name: 'Времени в игре',
      type: 'DURATION'
    })
    expect(STAT_DEFINITIONS['reg-tim']).toMatchObject({
      name: 'Пришел в Зону',
      type: 'DATE'
    })
    expect(STAT_DEFINITIONS['mon-gai-tra']).toMatchObject({
      name: 'Заработано денег от продажи торговцам',
      category: 'ECONOMY'
    })
    expect(STAT_DEFINITIONS['ach-points']).toMatchObject({
      name: 'Очки достижений',
      category: 'NONE',
      type: 'INTEGER'
    })
    expect(STAT_DEFINITIONS['bas-cap-tim']).toMatchObject({
      name: 'Время захвата баз',
      type: 'DURATION'
    })
    expect(STAT_DEFINITIONS['joined-guild']).toMatchObject({
      name: 'Вступил в подразделение',
      category: 'NONE',
      type: 'DATE'
    })
    expect(STAT_DEFINITIONS['arcade-match-hist']).toMatchObject({
      name: 'История матчей в аркаде',
      type: 'SLIDING_MATCH_HISTORY'
    })
    expect(STAT_DEFINITIONS['pres-match-hist']).toMatchObject({
      name: 'История матчей в рейтинге Колизея',
      type: 'SLIDING_MATCH_HISTORY'
    })
  })
})

describe('number and duration formatting', () => {
  it('formats integers with space thousands separators', () => {
    expect(formatInteger(0)).toBe('0')
    expect(formatInteger(42)).toBe('42')
    expect(formatInteger(999)).toBe('999')
    expect(formatInteger(1000)).toBe('1 000')
    expect(formatInteger(1234567)).toBe('1 234 567')
    expect(formatInteger(-1234)).toBe('-1 234')
    expect(formatInteger(12.6)).toBe('13')
  })

  it('formats decimals with up to two digits and rounds large values', () => {
    expect(formatDecimal(0)).toBe('0')
    expect(formatDecimal(0.5)).toBe('0,5')
    expect(formatDecimal(12.346)).toBe('12,35')
    expect(formatDecimal(12.3)).toBe('12,3')
    expect(formatDecimal(999.99)).toBe('999,99')
    expect(formatDecimal(1000.4)).toBe('1 000')
    expect(formatDecimal(1254300.42)).toBe('1 254 300')
    expect(formatDecimal(-12.346)).toBe('-12,35')
  })

  it('formats milliseconds as Russian durations', () => {
    expect(formatDurationMs(0)).toBe('0 сек')
    expect(formatDurationMs(45000)).toBe('45 сек')
    expect(formatDurationMs(60000)).toBe('1 мин')
    expect(formatDurationMs(90000)).toBe('1 мин 30 сек')
    expect(formatDurationMs(3600000)).toBe('1 ч')
    expect(formatDurationMs(5400000)).toBe('1 ч 30 мин')
    expect(formatDurationMs(86400000)).toBe('24 ч (1 дн. 0 ч)')
    expect(formatDurationMs(90000000)).toBe('25 ч (1 дн. 1 ч)')
    expect(formatDurationMs(1000 * 3600000)).toBe('1 000 ч (41 дн. 16 ч)')
    expect(formatDurationMs(-5000)).toBe('0 сек')
  })
})

describe('match history and stat values', () => {
  it('omits empty match histories', () => {
    expect(summarizeMatchHistory([])).toBeNull()
    expect(summarizeMatchHistory({})).toBeNull()
    expect(summarizeMatchHistory({ matches: [] })).toBeNull()
    expect(summarizeMatchHistory({ history: [] })).toBeNull()
    expect(summarizeMatchHistory({ wins: 0, losses: 0 })).toBeNull()
    expect(summarizeMatchHistory(null)).toBeNull()
  })

  it('summarizes match histories with win counts and percentages', () => {
    expect(summarizeMatchHistory([{ win: true }, { win: false }, { result: 'WIN' }])).toBe(
      '3 матча (побед: 2, 67%)'
    )
    expect(summarizeMatchHistory([{ won: true }])).toBe('1 матч (побед: 1, 100%)')
    expect(
      summarizeMatchHistory([{ win: false }, { win: false }, { win: false }, { win: false }, { win: false }])
    ).toBe('5 матчей')
    expect(summarizeMatchHistory({ matches: [{ win: true }, { win: false }] })).toBe(
      '2 матча (побед: 1, 50%)'
    )
    expect(summarizeMatchHistory({ wins: 3, losses: 2 })).toBe('5 матчей (побед: 3, 60%)')
    expect(summarizeMatchHistory({ wins: 2, total: 4 })).toBe('4 матча (побед: 2, 50%)')
    expect(summarizeMatchHistory([true, false, false, false, false])).toBe(
      '5 матчей (побед: 1, 20%)'
    )
    expect(summarizeMatchHistory([{ place: 1 }, { place: 2 }])).toBe('2 матча (побед: 1, 50%)')
  })

  it('formats values by their stat type', () => {
    expect(formatStatValue('dun-pas', 'INTEGER', 1234567)).toBe('1 234 567')
    expect(formatStatValue('dun-pas', 'INTEGER', '1234')).toBe('1 234')
    expect(formatStatValue('dun-pas', 'INTEGER', 0)).toBe('0')
    expect(formatStatValue('dun-pas', 'INTEGER', '')).toBeNull()
    expect(formatStatValue('dun-pas', 'INTEGER', null)).toBeNull()

    expect(formatStatValue('dam-dea-all', 'DECIMAL', 12345.67)).toBe('12 346')
    expect(formatStatValue('dam-dea-all', 'DECIMAL', '12,346')).toBe('12,35')

    expect(formatStatValue('pla-tim', 'DURATION', 90000)).toBe('1 мин 30 сек')
    expect(formatStatValue('pla-tim', 'DURATION', '60000')).toBe('1 мин')
    expect(formatStatValue('pla-tim', 'DURATION', 45000)).toBe('45 сек')

    expect(formatStatValue('reg-tim', 'DATE', '2026-12-26')).toBe('26.12.2026')
    const localDate = formatStatValue('reg-tim', 'DATE', '2026-12-26T10:15:30Z')
    expect(localDate).toMatch(/^\d{2}\.\d{2}\.\d{4}$/)

    expect(formatStatValue('arcade-match-hist', '', { matches: [] })).toBeNull()
    expect(formatStatValue('arcade-match-hist', '', { matches: [{ win: true }] })).toBe(
      '1 матч (побед: 1, 100%)'
    )
    expect(formatStatValue('unknown-type', 'SOMETHING', 42)).toBe('42')
    expect(formatStatValue('unknown-type', 'SOMETHING', { nested: true })).toBeNull()
    expect(formatStatValue('dun-pas', 'INTEGER', true)).toBe('Да')
  })
})

describe('buildCharacterStats', () => {
  it('converts array stats, sorts by category and hides empty histories', () => {
    const stats = buildCharacterStats([
      { id: 'unknown-stat', type: 'INTEGER', value: 5 },
      { id: 'pla-tim', type: 'DURATION', value: 90000 },
      { id: 'dun-pas', type: 'INTEGER', value: '1234' },
      { id: 'arcade-match-hist', type: 'SLIDING_MATCH_HISTORY', value: {} },
      { id: 'ach-points', type: 'INTEGER', value: 100 },
      { id: 'DUN-PAS', type: 'INTEGER', value: 9 },
      { id: 'weak', type: 'INTEGER', value: null }
    ])
    expect(stats.map((stat) => stat.id)).toEqual(['pla-tim', 'dun-pas', 'ach-points', 'unknown-stat'])
    expect(stats.find((stat) => stat.id === 'pla-tim')).toMatchObject({
      name: 'Времени в игре',
      category: 'EXPLORATION',
      value: '1 мин 30 сек'
    })
    expect(stats.find((stat) => stat.id === 'dun-pas')?.value).toBe('1 234')
    expect(stats.find((stat) => stat.id === 'ach-points')).toMatchObject({
      name: 'Очки достижений',
      category: 'NONE',
      value: '100'
    })
    expect(stats.find((stat) => stat.id === 'unknown-stat')).toMatchObject({
      name: 'unknown-stat',
      category: 'NONE',
      value: '5'
    })
    expect(stats.find((stat) => stat.id === 'arcade-match-hist')).toBeUndefined()
  })

  it('accepts object maps and list envelopes', () => {
    const mapped = buildCharacterStats({
      'dun-pas': 3,
      'pla-tim': { type: 'DURATION', value: 61000 },
      'arcade-match-hist': { matches: [{ win: true }, { win: false }, { win: true }] }
    })
    expect(mapped.find((stat) => stat.id === 'dun-pas')?.value).toBe('3')
    expect(mapped.find((stat) => stat.id === 'pla-tim')?.value).toBe('1 мин 1 сек')
    expect(mapped.find((stat) => stat.id === 'arcade-match-hist')?.value).toBe(
      '3 матча (побед: 2, 67%)'
    )

    const wrapped = buildCharacterStats({
      items: [{ id: 'ach-points', value: 250 }]
    })
    expect(wrapped).toEqual([
      { id: 'ach-points', name: 'Очки достижений', category: 'NONE', type: 'INTEGER', value: '250' }
    ])
  })

  it('returns an empty list for malformed input', () => {
    expect(buildCharacterStats(null)).toEqual([])
    expect(buildCharacterStats(undefined)).toEqual([])
    expect(buildCharacterStats('nope')).toEqual([])
    expect(buildCharacterStats([null, 5, {}])).toEqual([])
  })
})
