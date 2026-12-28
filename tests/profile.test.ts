import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ALLIANCE_COLOR,
  allianceColor,
  allianceLabel,
  formatDateValue,
  isNoAlliance,
  isUuidLike,
  parseDateValue,
  rankLabel,
  statusLabel,
  statusTone
} from '../src/shared/profile'

describe('alliance labels', () => {
  it('maps known alliances to Russian names and colors', () => {
    expect(allianceLabel('stalkers')).toBe('Сталкеры')
    expect(allianceLabel('stalker')).toBe('Сталкеры')
    expect(allianceLabel('BANDIT')).toBe('Бандиты')
    expect(allianceLabel('duty')).toBe('Долг')
    expect(allianceLabel('frontier')).toBe('Рубеж')
    expect(allianceLabel('freedom')).toBe('Свобода')
    expect(allianceLabel('rise')).toBe('Заря')
    expect(allianceLabel('mercenaries')).toBe('Наёмники')
    expect(allianceLabel('mercs')).toBe('Наёмники')
    expect(allianceLabel('covenant')).toBe('Завет')
    expect(allianceLabel('loners')).toBe('Одиночки')
    expect(allianceColor('stalkers')).toBe('#38bdf8')
    expect(allianceColor('duty')).toBe('#ef4444')
    expect(allianceColor('unknown')).toBe(DEFAULT_ALLIANCE_COLOR)
  })

  it('treats empty and none values as no alliance', () => {
    expect(isNoAlliance('')).toBe(true)
    expect(isNoAlliance('none')).toBe(true)
    expect(isNoAlliance('Stalkers')).toBe(false)
    expect(allianceLabel('')).toBe('Без группировки')
    expect(allianceLabel('none')).toBe('Без группировки')
    expect(allianceLabel('Custom')).toBe('Custom')
  })
})

describe('status and rank labels', () => {
  it('labels online and offline statuses', () => {
    expect(statusTone('online')).toBe('online')
    expect(statusTone('IN-GAME')).toBe('online')
    expect(statusTone('offline')).toBe('offline')
    expect(statusTone('something')).toBe('unknown')
    expect(statusLabel('online')).toBe('В сети')
    expect(statusLabel('offline')).toBe('Не в сети')
    expect(statusLabel('')).toBe('Статус неизвестен')
    expect(statusLabel('away')).toBe('away')
  })

  it('translates clan ranks and keeps unknown ranks as-is', () => {
    expect(rankLabel('RECRUIT')).toBe('Рекрут')
    expect(rankLabel('COMMONER')).toBe('Рядовой')
    expect(rankLabel('SOLDIER')).toBe('Боец')
    expect(rankLabel('fighter')).toBe('Боец')
    expect(rankLabel('SERGEANT')).toBe('Сержант')
    expect(rankLabel('OFFICER')).toBe('Офицер')
    expect(rankLabel('COLONEL')).toBe('Полковник')
    expect(rankLabel('LEADER')).toBe('Лидер')
    expect(rankLabel('CUSTOM')).toBe('CUSTOM')
    expect(rankLabel('')).toBe('')
  })
})

describe('UUID and date helpers', () => {
  it('recognizes UUID-like strings', () => {
    expect(isUuidLike('11111111-2222-4333-8444-555555555555')).toBe(true)
    expect(isUuidLike('AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE')).toBe(true)
    expect(isUuidLike('Test-1')).toBe(false)
    expect(isUuidLike('11111111-2222-4333-8444')).toBe(false)
    expect(isUuidLike('')).toBe(false)
  })

  it('parses ISO timestamps and epoch values', () => {
    expect(parseDateValue('2026-12-26T10:15:30')?.toISOString()).toBe('2026-12-26T10:15:30.000Z')
    expect(parseDateValue('2026-12-26 10:15:30')?.toISOString()).toBe('2026-12-26T10:15:30.000Z')
    expect(parseDateValue('2026-12-26T10:15:30Z')?.toISOString()).toBe('2026-12-26T10:15:30.000Z')
    expect(parseDateValue('2026-12-26T13:15:30+03:00')?.toISOString()).toBe(
      '2026-12-26T10:15:30.000Z'
    )
    expect(parseDateValue(1766744130)?.toISOString()).toBe('2025-12-26T10:15:30.000Z')
    expect(parseDateValue(1766744130000)?.toISOString()).toBe('2025-12-26T10:15:30.000Z')
    expect(parseDateValue('')).toBeNull()
    expect(parseDateValue('not-a-date')).toBeNull()
    expect(parseDateValue(null)).toBeNull()
  })

  it('formats calendar dates and local timestamps', () => {
    expect(formatDateValue('2026-12-26')).toBe('26.12.2026')
    expect(formatDateValue('2026-12-26', { time: false })).toBe('26.12.2026')
    expect(formatDateValue('2026-12-26T10:15:30Z')).toMatch(
      /^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}$/
    )
    expect(formatDateValue('2026-12-26T10:15:30Z', { time: false })).toMatch(
      /^\d{2}\.\d{2}\.\d{4}$/
    )
    expect(formatDateValue('')).toBeNull()
    expect(formatDateValue('nope')).toBeNull()
  })
})
