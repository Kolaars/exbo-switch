/**
 * Offline reference of STALZONE character statistics.
 *
 * IDs, categories, types and Russian names come from the official
 * EXBO-Studio/stalzone-database ru/stats.json (155 entries). Entries without
 * a public name there (category NONE) use the labels from NONE_STAT_NAMES.
 */
import { formatDateValue } from './profile'

export type StatCategoryKey =
  | 'EXPLORATION'
  | 'SURVIVAL'
  | 'COMBAT'
  | 'ECONOMY'
  | 'SESSION_MODES'
  | 'MINIGAMES'
  | 'HIDEOUT'
  | 'NONE'

export type StatType =
  | 'INTEGER'
  | 'DECIMAL'
  | 'DURATION'
  | 'DATE'
  | 'SLIDING_MATCH_HISTORY'

export interface StatDefinition {
  id: string
  name: string
  category: StatCategoryKey
  type: StatType
}

/** A single formatted character statistic safe to render. */
export interface CharacterStatView {
  id: string
  name: string
  category: StatCategoryKey
  type: string
  value: string
}

export const STAT_CATEGORIES: ReadonlyArray<{ key: StatCategoryKey; label: string }> = [
  { key: 'EXPLORATION', label: 'Исследование мира' },
  { key: 'SURVIVAL', label: 'Выживание' },
  { key: 'COMBAT', label: 'Бой' },
  { key: 'ECONOMY', label: 'Экономика' },
  { key: 'SESSION_MODES', label: 'Режимы' },
  { key: 'MINIGAMES', label: 'Мини-игры' },
  { key: 'HIDEOUT', label: 'Убежище' },
  { key: 'NONE', label: 'Прочее' }
]

export const NONE_STAT_NAMES: Readonly<Record<string, string>> = {
  'ach-points': 'Очки достижений',
  'bas-cap-amo': 'Захвачено баз',
  'bas-cap-tim': 'Время захвата баз',
  'bas-def-amo': 'Защищено баз',
  'bas-def-tim': 'Время защиты баз',
  'joined-guild': 'Вступил в подразделение',
  'arcade-match-hist': 'История матчей в аркаде',
  'pres-match-hist': 'История матчей в рейтинге Колизея',
}

type StatRow = readonly [name: string, category: StatCategoryKey, type: StatType]

const STAT_TABLE: Readonly<Record<string, StatRow>> = {
  'art-col': ['Артефактов собрано', 'EXPLORATION', 'INTEGER'],
  'scr-thr': ['Болтов брошено', 'EXPLORATION', 'INTEGER'],
  'air-drops-hckd': ['Взломано сброшенных контейнеров', 'EXPLORATION', 'INTEGER'],
  'pla-tim': ['Времени в игре', 'EXPLORATION', 'DURATION'],
  'par-tim': ['Времени в отряде', 'EXPLORATION', 'DURATION'],
  'gui-ent': ['Вступлений в группировки', 'EXPLORATION', 'INTEGER'],
  'unit-ent': ['Вступлений в подразделения', 'EXPLORATION', 'INTEGER'],
  'dun-pas': ['Данжей пройдено', 'EXPLORATION', 'INTEGER'],
  'ach-gai': ['Достижений получено', 'EXPLORATION', 'INTEGER'],
  'dai-que-fin': ['Ежедневных заданий завершено', 'EXPLORATION', 'INTEGER'],
  'que-fin': ['Заданий завершено', 'EXPLORATION', 'INTEGER'],
  'med-sup-use': ['Медикаментов использовано', 'EXPLORATION', 'INTEGER'],
  'raffle-tickets-ny22': ['Найдено билетов участника', 'EXPLORATION', 'INTEGER'],
  'air-drops-fnd': ['Обнаружено сброшенных контейнеров', 'EXPLORATION', 'INTEGER'],
  'sgn-fnd': ['Обнаружено сигналов', 'EXPLORATION', 'INTEGER'],
  'blizzard-won': ['Пережито аномальных буранов', 'EXPLORATION', 'INTEGER'],
  'foo-eat': ['Пищи съедено', 'EXPLORATION', 'DECIMAL'],
  'dis-air': ['Преодолено в полете (падении)', 'EXPLORATION', 'DECIMAL'],
  'dis-sne': ['Преодолено крадучись', 'EXPLORATION', 'DECIMAL'],
  'dis-on-foo': ['Преодолено пешком', 'EXPLORATION', 'DECIMAL'],
  'dis-cra': ['Преодолено ползком', 'EXPLORATION', 'DECIMAL'],
  'tpacks-distance': ['Преодолено с торговым рюкзаком', 'EXPLORATION', 'DECIMAL'],
  'reg-tim': ['Пришел в Зону', 'EXPLORATION', 'DATE'],
  'scn-cnt': ['Сканирований проведено', 'EXPLORATION', 'INTEGER'],
  'cha-mes-sen': ['Сообщений в чат отправлено', 'EXPLORATION', 'INTEGER'],
  'mining-count': ['Тайников выкопано', 'EXPLORATION', 'INTEGER'],
  'exp-kil': ['Взорвано игроков', 'SURVIVAL', 'INTEGER'],
  'kni-kil': ['Зарезано игроков', 'SURVIVAL', 'INTEGER'],
  'max-kil-ser': ['Максимальная серия убийств', 'SURVIVAL', 'INTEGER'],
  'ast': ['Помощь в убийстве', 'SURVIVAL', 'INTEGER'],
  'suicides': ['Самоубийств', 'SURVIVAL', 'INTEGER'],
  'dea': ['Смертей', 'SURVIVAL', 'INTEGER'],
  'tra-ano-dea': ['Смертей от «Батута»', 'SURVIVAL', 'INTEGER'],
  'car-ano-dea': ['Смертей от «Волчка»', 'SURVIVAL', 'INTEGER'],
  'lig-ano-dea': ['Смертей от «Зажигалки»', 'SURVIVAL', 'INTEGER'],
  'fun-ano-dea': ['Смертей от «Омута»', 'SURVIVAL', 'INTEGER'],
  'cir-ano-dea': ['Смертей от «Пекла»', 'SURVIVAL', 'INTEGER'],
  'ele-ano-dea': ['Смертей от «Разряда»', 'SURVIVAL', 'INTEGER'],
  'kis-ano-dea': ['Смертей от «Холодца»', 'SURVIVAL', 'INTEGER'],
  'ste-ano-dea': ['Смертей от «Чайника»', 'SURVIVAL', 'INTEGER'],
  'ano-dea': ['Смертей от аномалий', 'SURVIVAL', 'INTEGER'],
  'exp-dea': ['Смертей от взрывов', 'SURVIVAL', 'INTEGER'],
  'rad-dea': ['Смертей от заражения', 'SURVIVAL', 'INTEGER'],
  'ble-to-dea': ['Смертей от кровопотери', 'SURVIVAL', 'INTEGER'],
  'fal-dea': ['Смертей от падения', 'SURVIVAL', 'INTEGER'],
  'bul-dea': ['Смертей от пуль', 'SURVIVAL', 'INTEGER'],
  'suf-dea': ['Смертей от удушья', 'SURVIVAL', 'INTEGER'],
  'col-dea': ['Смертей от холодного оружия', 'SURVIVAL', 'INTEGER'],
  'mut-chi-kill': ['Убито бестий', 'SURVIVAL', 'INTEGER'],
  'mut-gig-kil': ['Убито буреломов', 'SURVIVAL', 'INTEGER'],
  'mut-pse-kil': ['Убито диких гончих', 'SURVIVAL', 'INTEGER'],
  'kil': ['Убито игроков', 'SURVIVAL', 'INTEGER'],
  'mut-boar-kil': ['Убито кабанов', 'SURVIVAL', 'INTEGER'],
  'mut-tush-kil': ['Убито крыс', 'SURVIVAL', 'INTEGER'],
  'mut-kil': ['Убито мутантов', 'SURVIVAL', 'INTEGER'],
  'mut-psi-kil': ['Убито пси-гончих', 'SURVIVAL', 'INTEGER'],
  'mut-krv-kil': ['Убито упырей', 'SURVIVAL', 'INTEGER'],
  'mut-flsh-kil': ['Убито хрюш', 'SURVIVAL', 'INTEGER'],
  'mut-dog-kil': ['Убито шавок', 'SURVIVAL', 'INTEGER'],
  'mut-elp-kil': ['Убито шнырей', 'SURVIVAL', 'INTEGER'],
  'npc-kil': ['Убито NPC', 'SURVIVAL', 'INTEGER'],
  'sho-hea': ['Выстрелов в голову', 'COMBAT', 'INTEGER'],
  'sho-lim': ['Выстрелов в конечности', 'COMBAT', 'INTEGER'],
  'sho-bod': ['Выстрелов в тело', 'COMBAT', 'INTEGER'],
  'sho-fir': ['Выстрелов произведено', 'COMBAT', 'INTEGER'],
  'gre-thr': ['Гранат брошено', 'COMBAT', 'INTEGER'],
  'sho-hit': ['Количество попаданий', 'COMBAT', 'INTEGER'],
  'dam-dea-all': ['Нанесено урона всего', 'COMBAT', 'DECIMAL'],
  'dam-dea-pla': ['Нанесено урона игрокам', 'COMBAT', 'DECIMAL'],
  'dam-exp': ['Нанесено урона игрокам взрывами', 'COMBAT', 'DECIMAL'],
  'dam-rec-all': ['Получено урона всего', 'COMBAT', 'DECIMAL'],
  'dam-rec-pla': ['Получено урона от игроков', 'COMBAT', 'DECIMAL'],
  'equ-upg': ['Апгрейдов снаряжения', 'ECONOMY', 'INTEGER'],
  'tpacks-delivered': ['Доставлено посылок', 'ECONOMY', 'INTEGER'],
  'tpacks-money': ['Заработано денег на доставке посылок', 'ECONOMY', 'INTEGER'],
  'mon-gai-tra': ['Заработано денег от продажи торговцам', 'ECONOMY', 'INTEGER'],
  'mon-gai-que': ['Заработано денег с квестов', 'ECONOMY', 'INTEGER'],
  'tpacks-craft': ['Изготовлено посылок', 'ECONOMY', 'INTEGER'],
  'ite-cra': ['Изготовлено предметов', 'ECONOMY', 'INTEGER'],
  'ite-bou-tra': ['Куплено вещей у торговцев', 'ECONOMY', 'INTEGER'],
  'max-mon-amo': ['Наибольшее количество денег на счету', 'ECONOMY', 'INTEGER'],
  'mon-gai-dro': ['Найдено денег', 'ECONOMY', 'INTEGER'],
  'arm-fix': ['Отремонтировано брони', 'ECONOMY', 'INTEGER'],
  'wea-fix': ['Отремонтировано оружия', 'ECONOMY', 'INTEGER'],
  'back-fix': ['Отремонтировано рюкзаков', 'ECONOMY', 'INTEGER'],
  'tpacks-inter': ['Перехвачено посылок', 'ECONOMY', 'INTEGER'],
  'tpacks-money-w': ['Потрачено денег на посылки', 'ECONOMY', 'INTEGER'],
  'ite-sol-tra': ['Продано вещей торговцам', 'ECONOMY', 'INTEGER'],
  'suc-equ-upg': ['Успешных апгрейдов снаряжения', 'ECONOMY', 'INTEGER'],
  'tra': ['Успешных обменов', 'ECONOMY', 'INTEGER'],
  'pres-bat-plc': ['Внесено Батарей в Установки в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'pres-revives': ['Возрождено игроков в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'earned-on-arenas': ['Выиграно на ставках', 'SESSION_MODES', 'INTEGER'],
  'br-tasks': ['Выполнено задач в королевской битве', 'SESSION_MODES', 'INTEGER'],
  'pres-recharged': ['Заряжено Установок в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'pres-captures': ['Захвачено Разломов в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'support-grenades-used-ops': ['Использований способности «Лечебный состав»', 'SESSION_MODES', 'INTEGER'],
  'support-healed-ops': ['Исцелено урона способностью «Лечебные патроны»', 'SESSION_MODES', 'DECIMAL'],
  'big-cleanup-max-key-ops': ['Максимальный пройденный допуск Операции «Большая Уборка»', 'SESSION_MODES', 'INTEGER'],
  'sea-alienation-max-key-ops': ['Максимальный пройденный допуск Операции «Море Отчуждения»', 'SESSION_MODES', 'INTEGER'],
  'focus-max-key-ops': ['Максимальный пройденный допуск Операции «Фокусировка»', 'SESSION_MODES', 'INTEGER'],
  'scout-powerful-shot-max-damage-ops': ['Максимальный урон способностью «Мощный выстрел»', 'SESSION_MODES', 'DECIMAL'],
  'tank-ultimate-max-damage-ops': ['Максимальный урон способностью «Тремор»', 'SESSION_MODES', 'DECIMAL'],
  'pres-cmbt-pts': ['Набрано боевых очков в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'pres-ctrl-pts': ['Набрано очков объектов в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'pres-sup-pts': ['Набрано очков поддержки в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'scout-powerful-shot-damage-ops': ['Нанесено урона способностью «Мощный выстрел»', 'SESSION_MODES', 'DECIMAL'],
  'pres-plr-spot': ['Обнаружено противников в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'big-cleanup-completed-ops': ['Операций «Большая уборка» пройдено', 'SESSION_MODES', 'INTEGER'],
  'sea-anienation-completed-ops': ['Операций «Море отчуждения» пройдено', 'SESSION_MODES', 'INTEGER'],
  'focus-completed-ops': ['Операций «Фокусировка» пройдено', 'SESSION_MODES', 'INTEGER'],
  'completed-ops': ['Операций пройдено', 'SESSION_MODES', 'INTEGER'],
  'ravent-won': ['Побед в Арене Ворона', 'SESSION_MODES', 'INTEGER'],
  'br-won': ['Побед в королевской битве', 'SESSION_MODES', 'INTEGER'],
  'won-fights-equal': ['Побед в поединках в равных условиях', 'SESSION_MODES', 'INTEGER'],
  'won-fights-personal': ['Побед в поединках с личным снаряжением', 'SESSION_MODES', 'INTEGER'],
  'gg-won': ['Побед в режиме «Гонка Вооружений»', 'SESSION_MODES', 'INTEGER'],
  'won-bf': ['Побед в режиме «Противостояние»', 'SESSION_MODES', 'INTEGER'],
  'pres-wins': ['Побед в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'rudolf-won': ['Победы над Рудольфом', 'SESSION_MODES', 'INTEGER'],
  'rudolf-streak': ['Победы над Рудольфом без смертей подряд', 'SESSION_MODES', 'INTEGER'],
  'lost-bf': ['Поражений в режиме «Противостояние»', 'SESSION_MODES', 'INTEGER'],
  'part-bf': ['Проведено игр в режиме «Противостояние»', 'SESSION_MODES', 'INTEGER'],
  'pres-plays': ['Проведено игр в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'incident-part': ['Проведено операций с группой Костелевского', 'SESSION_MODES', 'INTEGER'],
  'incident-win': ['Проведено успешных операций с группой Костелевского', 'SESSION_MODES', 'INTEGER'],
  'kills-ops': ['Противников убито в Операциях', 'SESSION_MODES', 'INTEGER'],
  'deaths-bf': ['Смертей в режиме «Противостояние»', 'SESSION_MODES', 'INTEGER'],
  'pres-deaths': ['Смертей в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'rudolf-deaths': ['Смерти на арене Рудольфа', 'SESSION_MODES', 'INTEGER'],
  'rudolf-dmg': ['Суммарный урон по Рудольфу', 'SESSION_MODES', 'INTEGER'],
  'br-count': ['Сыграно королевских битв', 'SESSION_MODES', 'INTEGER'],
  'ravent-count': ['Сыграно матчей в Арене Ворона', 'SESSION_MODES', 'INTEGER'],
  'br-kills': ['Убийств в королевской битве', 'SESSION_MODES', 'INTEGER'],
  'kills-bf': ['Убито игроков в режиме «Противостояние»', 'SESSION_MODES', 'INTEGER'],
  'pres-kills': ['Убито игроков в рейтинге Колизея', 'SESSION_MODES', 'INTEGER'],
  'tank-damage-delayed-ops': ['Урона отложено способностью «Отложенный урон»', 'SESSION_MODES', 'DECIMAL'],
  'fights-part': ['Участий в поединках', 'SESSION_MODES', 'INTEGER'],
  'scn-brk-lvl': ['Максимальный уровень в BLOCK-BREAK', 'MINIGAMES', 'INTEGER'],
  'scn-mns-win': ['Побед в «Сапёре»', 'MINIGAMES', 'INTEGER'],
  'scn-flp-bst': ['Рекорд в «САКСОЙКА-1»', 'MINIGAMES', 'INTEGER'],
  'hid-wrk-crft': ['Изделий создано на верстаке', 'HIDEOUT', 'INTEGER'],
  'hid-ktch-crft': ['Изделий создано на кухонном столе', 'HIDEOUT', 'INTEGER'],
  'hid-lab-crft': ['Изделий создано на лабораторном столе', 'HIDEOUT', 'INTEGER'],
  'hid-plc': ['Поставлено объектов в Убежище', 'HIDEOUT', 'INTEGER'],
  'hid-mat-mon': ['Потрачено ресурсов на создание изделий в денежном эквиваленте', 'HIDEOUT', 'INTEGER'],
  'hid-enrg': ['Сожжено энергии на создание изделий', 'HIDEOUT', 'INTEGER'],
  'bas-cap-tim': ['Время захвата баз', 'NONE', 'DURATION'],
  'bas-def-tim': ['Время защиты баз', 'NONE', 'DURATION'],
  'joined-guild': ['Вступил в подразделение', 'NONE', 'DATE'],
  'bas-cap-amo': ['Захвачено баз', 'NONE', 'INTEGER'],
  'bas-def-amo': ['Защищено баз', 'NONE', 'INTEGER'],
  'arcade-match-hist': ['История матчей в аркаде', 'NONE', 'SLIDING_MATCH_HISTORY'],
  'pres-match-hist': ['История матчей в рейтинге Колизея', 'NONE', 'SLIDING_MATCH_HISTORY'],
  'ach-points': ['Очки достижений', 'NONE', 'INTEGER'],
}

export const STAT_DEFINITIONS: Readonly<Record<string, StatDefinition>> = Object.fromEntries(
  Object.entries(STAT_TABLE).map(([id, [name, category, type]]) => [
    id,
    { id, name, category, type }
  ])
)

// ---------------------------------------------------------------------------
// Value formatting
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const text = value.trim().replace(/\s+/g, '').replace(',', '.')
    if (!text) return null
    const n = Number(text)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

/** Round to an integer and group thousands with spaces: 1234567 -> '1 234 567'. */
export function formatInteger(value: number): string {
  const rounded = Math.round(value)
  if (!Number.isFinite(rounded) || rounded === 0) return '0'
  const sign = rounded < 0 ? '-' : ''
  return sign + groupThousands(String(Math.abs(rounded)))
}

/**
 * Format a decimal value. Large values are rounded to whole numbers, small
 * ones keep up to two fraction digits with a Russian decimal comma.
 */
export function formatDecimal(value: number): string {
  if (!Number.isFinite(value)) return ''
  if (Math.abs(value) >= 1000) return formatInteger(value)
  const rounded = Math.round(value * 100) / 100
  if (rounded === 0) return '0'
  const sign = rounded < 0 ? '-' : ''
  const [intPart, fracPart] = Math.abs(rounded).toFixed(2).split('.')
  const frac = fracPart.replace(/0+$/, '')
  return sign + groupThousands(intPart) + (frac ? ',' + frac : '')
}

/** Format milliseconds as a readable Russian duration. */
export function formatDurationMs(ms: number): string {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000)
  if (totalSeconds < 60) return totalSeconds + ' сек'
  const totalMinutes = Math.floor(totalSeconds / 60)
  const remSeconds = totalSeconds % 60
  if (totalMinutes < 60) {
    return remSeconds ? totalMinutes + ' мин ' + remSeconds + ' сек' : totalMinutes + ' мин'
  }
  const totalHours = Math.floor(totalMinutes / 60)
  const remMinutes = totalMinutes % 60
  if (totalHours < 24) {
    const hours = groupThousands(String(totalHours))
    return remMinutes ? hours + ' ч ' + remMinutes + ' мин' : hours + ' ч'
  }
  const days = Math.floor(totalHours / 24)
  const remHours = totalHours % 24
  return groupThousands(String(totalHours)) + ' ч (' + days + ' дн. ' + remHours + ' ч)'
}

function pluralRu(n: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(n) % 100
  if (mod100 >= 11 && mod100 <= 14) return many
  const mod10 = mod100 % 10
  if (mod10 === 1) return one
  if (mod10 >= 2 && mod10 <= 4) return few
  return many
}

function isMatchWin(item: unknown): boolean {
  if (typeof item === 'boolean') return item
  if (!isRecord(item)) return false
  if (item.win === true || item.won === true || item.isWin === true || item.victory === true) {
    return true
  }
  const result = item.result ?? item.outcome ?? item.status
  if (typeof result === 'string') {
    const upper = result.trim().toUpperCase()
    if (['WIN', 'WON', 'VICTORY', 'ПОБЕДА'].includes(upper)) return true
  }
  const place = asFiniteNumber(item.place ?? item.position ?? item.rank)
  return place === 1
}

/**
 * Summarize SLIDING_MATCH_HISTORY blobs as 'N матчей (побед: X, Y%)'.
 * Empty histories return null so they are omitted from the profile.
 */
export function summarizeMatchHistory(raw: unknown): string | null {
  let items: unknown[] = []
  let explicitWins: number | null = null
  let explicitTotal: number | null = null
  if (Array.isArray(raw)) {
    items = raw
  } else if (isRecord(raw)) {
    for (const key of ['matches', 'history', 'items', 'results', 'entries']) {
      const candidate = raw[key]
      if (Array.isArray(candidate)) {
        items = candidate
        break
      }
    }
    if (!items.length) {
      const wins = asFiniteNumber(raw.wins ?? raw.won ?? raw.winCount)
      const losses = asFiniteNumber(raw.losses ?? raw.lost ?? raw.loseCount)
      const total = asFiniteNumber(raw.total ?? raw.matches ?? raw.played ?? raw.count)
      if (wins !== null && losses !== null) {
        explicitWins = wins
        explicitTotal = wins + losses
      } else if (wins !== null && total !== null) {
        explicitWins = wins
        explicitTotal = total
      }
    }
  }
  let total: number
  let wins: number
  if (items.length) {
    total = items.length
    wins = items.filter(isMatchWin).length
  } else if (explicitWins !== null && explicitTotal !== null && explicitTotal > 0) {
    total = Math.trunc(explicitTotal)
    wins = Math.max(0, Math.min(total, Math.trunc(explicitWins)))
  } else {
    return null
  }
  if (total <= 0) return null
  const word = pluralRu(total, 'матч', 'матча', 'матчей')
  if (wins <= 0) return total + ' ' + word
  const percent = Math.round((wins / total) * 100)
  return total + ' ' + word + ' (побед: ' + wins + ', ' + percent + '%)'
}

/** Format one raw stat value according to its API type. Null means 'skip'. */
export function formatStatValue(
  statId: string,
  statType: string,
  rawValue: unknown
): string | null {
  if (rawValue === null || rawValue === undefined) return null
  const def = STAT_DEFINITIONS[String(statId || '').trim().toLowerCase()]
  const type = String(statType || def?.type || '').trim().toUpperCase()
  if (type === 'SLIDING_MATCH_HISTORY') return summarizeMatchHistory(rawValue)
  if (typeof rawValue === 'boolean') return rawValue ? 'Да' : 'Нет'
  if (type === 'DURATION') {
    const n = asFiniteNumber(rawValue)
    if (n !== null) return formatDurationMs(n)
    if (typeof rawValue === 'string' && rawValue.trim()) return rawValue.trim()
    return null
  }
  if (type === 'DATE') {
    if (typeof rawValue === 'string' || typeof rawValue === 'number') {
      return formatDateValue(rawValue, { time: false })
    }
    return null
  }
  if (type === 'INTEGER') {
    const n = asFiniteNumber(rawValue)
    if (n !== null) return formatInteger(n)
    if (typeof rawValue === 'string' && rawValue.trim()) return rawValue.trim()
    return null
  }
  if (type === 'DECIMAL') {
    const n = asFiniteNumber(rawValue)
    if (n !== null) return formatDecimal(n)
    if (typeof rawValue === 'string' && rawValue.trim()) return rawValue.trim()
    return null
  }
  // Unknown type: format primitives, skip complex blobs.
  if (typeof rawValue === 'number') {
    return Number.isInteger(rawValue) ? formatInteger(rawValue) : formatDecimal(rawValue)
  }
  if (typeof rawValue === 'string') {
    const text = rawValue.trim()
    if (!text) return null
    const numeric = asFiniteNumber(text)
    if (numeric !== null && text === String(numeric)) {
      return Number.isInteger(numeric) ? formatInteger(numeric) : formatDecimal(numeric)
    }
    return text
  }
  return null
}

interface RawStatEntry {
  id: string
  type: string
  value: unknown
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return ''
}

function collectRawStats(raw: unknown, out: RawStatEntry[] = []): RawStatEntry[] {
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!isRecord(item)) continue
      const id = firstText(item.id, item.statId, item.stat_id, item.key)
      if (!id) continue
      const type = firstText(item.type, item.statType, item.stat_type)
      const value = 'value' in item ? item.value : 'val' in item ? item.val : undefined
      out.push({ id, type, value })
    }
    return out
  }
  if (isRecord(raw)) {
    for (const key of ['stats', 'items', 'data', 'list']) {
      if (Array.isArray(raw[key])) return collectRawStats(raw[key], out)
    }
    for (const [id, value] of Object.entries(raw)) {
      if (isRecord(value) && 'value' in value) {
        const type = firstText(value.type, value.statType, value.stat_type)
        out.push({ id, type, value: value.value })
      } else {
        out.push({ id, type: '', value })
      }
    }
  }
  return out
}

/**
 * Convert raw API stats (array or id-keyed object) into sorted, formatted
 * rows. Unknown ids are kept with the raw id as their name and category NONE.
 */
export function buildCharacterStats(raw: unknown): CharacterStatView[] {
  const entries = collectRawStats(raw)
  const views: CharacterStatView[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    const key = entry.id.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    const def = STAT_DEFINITIONS[key]
    const category: StatCategoryKey = def?.category ?? 'NONE'
    const name = def?.name ?? entry.id.trim()
    const type = (entry.type || def?.type || 'UNKNOWN').toUpperCase()
    const value = formatStatValue(key, type, entry.value)
    if (value === null || value === '') continue
    seen.add(key)
    views.push({ id: entry.id.trim(), name, category, type, value })
  }
  const order = new Map(STAT_CATEGORIES.map((category, index) => [category.key, index]))
  views.sort((a, b) => {
    const ca = order.get(a.category) ?? 999
    const cb = order.get(b.category) ?? 999
    if (ca !== cb) return ca - cb
    return a.name.localeCompare(b.name, 'ru')
  })
  return views
}
