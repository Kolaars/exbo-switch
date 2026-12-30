/** January watch calendar catalog shared by main, renderer and tests. */

export const EVENT_YEAR = 2027
export const EVENT_DAYS = 31
export const MILESTONE_DAYS = [7, 14, 21, 31] as const

export type RewardKind = 'theme' | 'frame' | 'title' | 'snowfall' | 'background'

export interface RewardDef {
  id: string
  kind: RewardKind
  name: string
  description: string
  /** Day of the calendar the reward belongs to, or null for milestone rewards. */
  day: number | null
  /** Milestone length (in claimed days) when the reward is granted automatically. */
  milestone: number | null
}

const KIND_DESCRIPTIONS: Record<RewardKind, string> = {
  theme: 'Тема оформления с собственным встроенным фоном.',
  frame: 'Рамка вокруг аватара в сайдбаре и карточке аккаунта.',
  title: 'Титул в карточке выбранного аккаунта.',
  snowfall: 'Эффект падающего снега на главном экране.',
  background: 'Отдельный встроенный фон для главного экрана.'
}

function dayReward(day: number, id: string, kind: RewardKind, name: string, description?: string): RewardDef {
  return {
    id,
    kind,
    name,
    description: description ?? KIND_DESCRIPTIONS[kind],
    day,
    milestone: null
  }
}

function milestoneReward(milestone: number, id: string, kind: RewardKind, name: string): RewardDef {
  return {
    id,
    kind,
    name,
    description: `Награда за ${milestone} дней «Январской вахты».`,
    day: null,
    milestone
  }
}

export const DAY_REWARDS: readonly RewardDef[] = [
  dayReward(1, 'new-year-night', 'theme', 'Новогодняя ночь'),
  dayReward(2, 'frame-snowflake', 'frame', 'Снежинка'),
  dayReward(3, 'polar-night', 'theme', 'Полярная ночь'),
  dayReward(4, 'title-polar-explorer', 'title', 'Полярник'),
  dayReward(5, 'snow-first', 'snowfall', 'Первый снег'),
  dayReward(6, 'frost-steel', 'theme', 'Морозная сталь'),
  dayReward(7, 'northern-lights', 'theme', 'Северное сияние'),
  dayReward(8, 'frame-aurora', 'frame', 'Аврора'),
  dayReward(9, 'title-winter-ranger', 'title', 'Зимний рейнджер'),
  dayReward(10, 'emerald-ice', 'theme', 'Изумрудный лёд'),
  dayReward(11, 'frame-crystal', 'frame', 'Кристалл'),
  dayReward(12, 'title-january-keeper', 'title', 'Хранитель января'),
  dayReward(13, 'mandarin', 'theme', 'Мандарин'),
  dayReward(14, 'amber', 'theme', 'Янтарь', 'Тема оформления и собственный фон. День Старого Нового года.'),
  dayReward(15, 'snow-blizzard', 'snowfall', 'Метель'),
  dayReward(16, 'crimson-sunset', 'theme', 'Багровый закат'),
  dayReward(17, 'frame-frost', 'frame', 'Иней'),
  dayReward(18, 'aurora', 'background', 'Аврора'),
  dayReward(19, 'epiphany-ice', 'theme', 'Крещенский лёд'),
  dayReward(20, 'frame-icicle', 'frame', 'Сосулька'),
  dayReward(21, 'title-researcher', 'title', 'Исследователь'),
  dayReward(22, 'ash-snow', 'theme', 'Пепел и снег'),
  dayReward(23, 'blizzard', 'background', 'Метель'),
  dayReward(24, 'title-winter-conqueror', 'title', 'Покоритель зимы'),
  dayReward(25, 'neon', 'theme', 'Неон', 'Тема оформления и собственный фон. День студента.'),
  dayReward(26, 'frame-flame', 'frame', 'Пламя'),
  dayReward(27, 'north-wind', 'theme', 'Северный ветер'),
  dayReward(28, 'ice-glass', 'background', 'Ледяное стекло'),
  dayReward(29, 'terminal', 'theme', 'Терминал'),
  dayReward(30, 'title-january-legend', 'title', 'Легенда января'),
  dayReward(31, 'winter-keeper', 'theme', 'Хранитель зимы')
]

export const MILESTONE_REWARDS: readonly RewardDef[] = [
  milestoneReward(7, 'title-snow-tracker', 'title', 'Снежный следопыт'),
  milestoneReward(14, 'frame-polar-lights', 'frame', 'Полярное сияние'),
  milestoneReward(21, 'title-watch-veteran', 'title', 'Ветеран вахты'),
  milestoneReward(31, 'frame-january-keeper', 'frame', 'Хранитель января')
]

export const REWARD_CATALOG: readonly RewardDef[] = [...DAY_REWARDS, ...MILESTONE_REWARDS]

const REWARD_BY_ID = new Map<string, RewardDef>(REWARD_CATALOG.map((reward) => [reward.id, reward]))
const REWARD_BY_DAY = new Map<number, RewardDef>(
  DAY_REWARDS.map((reward) => [reward.day as number, reward])
)

export function rewardById(id: string): RewardDef | undefined {
  return REWARD_BY_ID.get(id)
}

export function rewardForDay(day: number): RewardDef | undefined {
  return REWARD_BY_DAY.get(day)
}

export function rewardsByKind(kind: RewardKind): RewardDef[] {
  return REWARD_CATALOG.filter((reward) => reward.kind === kind).sort(
    (a, b) => rewardSortKey(a) - rewardSortKey(b)
  )
}

export function rewardSortKey(reward: RewardDef): number {
  if (reward.day !== null) return reward.day
  if (reward.milestone !== null) return reward.milestone + 0.5
  return 99
}

export function rewardUnlockLabel(reward: RewardDef): string {
  if (reward.day !== null) return `День ${reward.day}`
  if (reward.milestone !== null) return `Веха ${reward.milestone} дней`
  return 'Награда'
}

export const DEFAULT_THEME_ID = 'dark'
export const CLASSIC_BACKGROUND_ID = 'classic'
export const THEME_BACKGROUND_PREFIX = 'custom:'

export const THEME_REWARDS: readonly RewardDef[] = rewardsByKind('theme')
export const FRAME_REWARDS: readonly RewardDef[] = rewardsByKind('frame')
export const TITLE_REWARDS: readonly RewardDef[] = rewardsByKind('title')
export const SNOWFALL_REWARDS: readonly RewardDef[] = rewardsByKind('snowfall')
export const STANDALONE_BACKGROUND_REWARDS: readonly RewardDef[] = rewardsByKind('background')

export const THEME_IDS: readonly string[] = [DEFAULT_THEME_ID, ...THEME_REWARDS.map((r) => r.id)]
export const BUILTIN_BACKGROUND_IDS: readonly string[] = [
  CLASSIC_BACKGROUND_ID,
  ...THEME_REWARDS.map((r) => r.id),
  ...STANDALONE_BACKGROUND_REWARDS.map((r) => r.id)
]
export const FRAME_IDS: readonly string[] = FRAME_REWARDS.map((r) => r.id)
export const TITLE_IDS: readonly string[] = TITLE_REWARDS.map((r) => r.id)
export const SNOWFALL_IDS: readonly string[] = SNOWFALL_REWARDS.map((r) => r.id)

export const ALL_COSMETIC_IDS: readonly string[] = [
  ...THEME_REWARDS.map((r) => r.id),
  ...STANDALONE_BACKGROUND_REWARDS.map((r) => r.id),
  ...FRAME_IDS,
  ...TITLE_IDS,
  ...SNOWFALL_IDS
]

export function isKnownThemeId(id: string): boolean {
  return THEME_IDS.includes(id)
}

export function isKnownBackgroundId(id: string): boolean {
  return BUILTIN_BACKGROUND_IDS.includes(id)
}

export function isKnownFrameId(id: string): boolean {
  return FRAME_IDS.includes(id)
}

export function isKnownTitleId(id: string): boolean {
  return TITLE_IDS.includes(id)
}

export function isKnownSnowfallId(id: string): boolean {
  return SNOWFALL_IDS.includes(id)
}

export function themeBackgroundId(themeId: string): string {
  if (themeId === DEFAULT_THEME_ID) return CLASSIC_BACKGROUND_ID
  return isKnownThemeId(themeId) ? themeId : CLASSIC_BACKGROUND_ID
}

/** Custom background selection value stored in config.json: `custom:<id>`. */
export function customBackgroundValue(id: string): string {
  return `${THEME_BACKGROUND_PREFIX}${id}`
}

export function parseCustomBackgroundValue(value: string): string | null {
  if (!value.startsWith(THEME_BACKGROUND_PREFIX)) return null
  const id = value.slice(THEME_BACKGROUND_PREFIX.length)
  return id || null
}

/** Default theme, classic background and empty slots are always available. */
export function isCosmeticUnlocked(id: string, unlocked: Iterable<string>): boolean {
  if (!id) return true
  if (id === DEFAULT_THEME_ID || id === CLASSIC_BACKGROUND_ID) return true
  for (const item of unlocked) {
    if (item === id) return true
  }
  return false
}

/** A theme background shares the theme's reward id; unlock follows the reward. */
export function isBackgroundUnlocked(
  backgroundId: string,
  unlocked: Iterable<string>
): boolean {
  return isCosmeticUnlocked(backgroundId, unlocked)
}
