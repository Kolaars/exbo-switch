/** January watch 2027 reward manifest (must mirror src/shared/cosmetics.ts). */

export const EVENT = {
  year: 2027,
  days: 31,
  timezone: 'Europe/Moscow',
  utcOffsetMinutes: 180
}

const KIND_DESCRIPTIONS = {
  theme: 'Тема оформления с собственным встроенным фоном.',
  frame: 'Рамка вокруг аватара в сайдбаре и карточке аккаунта.',
  title: 'Титул в карточке выбранного аккаунта.',
  snowfall: 'Эффект падающего снега на главном экране.',
  background: 'Отдельный встроенный фон для главного экрана.'
}

function dayReward(day, id, kind, title, description) {
  return {
    day,
    id,
    kind,
    title,
    description: description || KIND_DESCRIPTIONS[kind]
  }
}

function milestoneReward(threshold, id, kind, title) {
  return {
    threshold,
    id,
    kind,
    title,
    description: `Награда за ${threshold} дней «Январской вахты».`
  }
}

export const DAY_REWARDS = [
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

export const MILESTONES = [
  milestoneReward(7, 'title-snow-tracker', 'title', 'Снежный следопыт'),
  milestoneReward(14, 'frame-polar-lights', 'frame', 'Полярное сияние'),
  milestoneReward(21, 'title-watch-veteran', 'title', 'Ветеран вахты'),
  milestoneReward(31, 'frame-january-keeper', 'frame', 'Хранитель января')
]

export const REWARD_IDS = new Set([
  ...DAY_REWARDS.map((reward) => reward.id),
  ...MILESTONES.map((reward) => reward.id)
])
