/** Theme registry: 14 January watch themes + the default dark theme. */
import { DEFAULT_THEME_ID, THEME_REWARDS } from '../../shared/cosmetics'

export interface ThemePreview {
  bg: string
  bgSoft: string
  panel: string
  accent: string
  text: string
  muted: string
  line: string
}

export interface ThemeDef {
  id: string
  name: string
  description: string
  backgroundId: string
  vars: Record<string, string>
  preview: ThemePreview
}

interface ThemeSeed {
  bg: string
  bgSoft: string
  surface1: string
  surface2: string
  surface3: string
  panel: string
  console: string
  hairline: string
  border: string
  borderSoft: string
  borderStrong: string
  text: string
  textStrong: string
  textSoft: string
  muted: string
  mutedDark: string
  mutedDim: string
  accent: string
  lineRgb?: string
  accentInk?: string
}

const DARK_SEED: ThemeSeed = {
  bg: '#0e0f12',
  bgSoft: '#0b0c0e',
  surface1: '#15161a',
  surface2: '#1b1d22',
  surface3: '#22242c',
  panel: '#101114',
  console: '#0b0c0e',
  hairline: '#1e2025',
  border: '#26282e',
  borderSoft: '#1c1e23',
  borderStrong: '#34363f',
  text: '#ececee',
  textStrong: '#f5f5f7',
  textSoft: '#cfd1d8',
  muted: '#9a9da6',
  mutedDark: '#6c6f78',
  mutedDim: '#565962',
  accent: '#7a84e8',
  lineRgb: '255 255 255',
  accentInk: '#ffffff'
}

const DARK_GRADIENTS = {
  accentHover: '#929bf1',
  accentSoft: '#1c1e33',
  accentGradFrom: '#818bf0',
  accentGradTo: '#6a76e0',
  accentGradHoverFrom: '#8f98f4',
  accentGradHoverTo: '#7682e8',
  accentGlow: '45 54 160'
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim()
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6)
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0
  ]
}

function rgbTriplet(hex: string): string {
  return hexToRgb(hex).join(' ')
}

function toHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0')
}

function mix(a: string, b: string, amount: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  const t = Math.max(0, Math.min(1, amount))
  return `#${toHex(ca[0] + (cb[0] - ca[0]) * t)}${toHex(ca[1] + (cb[1] - ca[1]) * t)}${toHex(
    ca[2] + (cb[2] - ca[2]) * t
  )}`
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function buildVars(seed: ThemeSeed): Record<string, string> {
  const lineRgb = seed.lineRgb || '255 255 255'
  const isDark = seed === DARK_SEED
  const tone = isDark ? DARK_GRADIENTS : null
  const accentHover = tone?.accentHover ?? mix(seed.accent, '#ffffff', 0.18)
  const accentSoft = tone?.accentSoft ?? mix(seed.panel, seed.accent, 0.22)
  const accentGradFrom = tone?.accentGradFrom ?? mix(seed.accent, '#ffffff', 0.09)
  const accentGradTo = tone?.accentGradTo ?? mix(seed.accent, '#000000', 0.12)
  const accentGradHoverFrom = tone?.accentGradHoverFrom ?? mix(seed.accent, '#ffffff', 0.19)
  const accentGradHoverTo = tone?.accentGradHoverTo ?? mix(seed.accent, '#000000', 0.03)
  const accentGlow = tone?.accentGlow ?? rgbTriplet(mix(seed.accent, '#000000', 0.38))
  const accentInk = seed.accentInk ?? (luminance(seed.accent) > 0.42 ? '#0b0c0e' : '#ffffff')
  return {
    '--bg': seed.bg,
    '--bg-rgb': rgbTriplet(seed.bg),
    '--bg-soft': seed.bgSoft,
    '--bg-soft-rgb': rgbTriplet(seed.bgSoft),
    '--surface-1': seed.surface1,
    '--surface-2': seed.surface2,
    '--surface-3': seed.surface3,
    '--panel': seed.panel,
    '--panel-rgb': rgbTriplet(seed.panel),
    '--console': seed.console,
    '--console-rgb': rgbTriplet(seed.console),
    '--hairline': seed.hairline,
    '--border': seed.border,
    '--border-soft': seed.borderSoft,
    '--border-strong': seed.borderStrong,
    '--line-rgb': lineRgb,
    '--line': `rgb(${lineRgb} / 0.065)`,
    '--line-soft': `rgb(${lineRgb} / 0.045)`,
    '--line-strong': `rgb(${lineRgb} / 0.12)`,
    '--surface': `rgb(${lineRgb} / 0.035)`,
    '--surface-hover': `rgb(${lineRgb} / 0.06)`,
    '--surface-active': `rgb(${lineRgb} / 0.09)`,
    '--text': seed.text,
    '--text-strong': seed.textStrong,
    '--text-soft': seed.textSoft,
    '--muted': seed.muted,
    '--muted-dark': seed.mutedDark,
    '--muted-dim': seed.mutedDim,
    '--accent': seed.accent,
    '--accent-rgb': rgbTriplet(seed.accent),
    '--accent-hover': accentHover,
    '--accent-ink': accentInk,
    '--accent-soft': accentSoft,
    '--accent-text': `color-mix(in srgb, ${seed.accent} 55%, white)`,
    '--accent-text-strong': `color-mix(in srgb, ${seed.accent} 35%, white)`,
    '--accent-grad-from': accentGradFrom,
    '--accent-grad-to': accentGradTo,
    '--accent-grad-hover-from': accentGradHoverFrom,
    '--accent-grad-hover-to': accentGradHoverTo,
    '--accent-glow': accentGlow,
    '--glass-border': `rgb(${lineRgb} / 0.08)`,
    '--glass-highlight': `inset 0 1px 0 rgb(${lineRgb} / 0.04)`,
    '--shadow-inset': `inset 0 1px 0 rgb(${lineRgb} / 0.04)`
  }
}

function makeTheme(
  id: string,
  name: string,
  description: string,
  seed: ThemeSeed,
  backgroundId = id
): ThemeDef {
  const fullSeed: ThemeSeed = { ...seed }
  const vars = buildVars(fullSeed)
  return {
    id,
    name,
    description,
    backgroundId,
    vars,
    preview: {
      bg: seed.bg,
      bgSoft: seed.bgSoft,
      panel: seed.panel,
      accent: seed.accent,
      text: seed.text,
      muted: seed.muted,
      line: `rgb(${seed.lineRgb || '255 255 255'} / 0.14)`
    }
  }
}

const THEME_DESCRIPTIONS: Record<string, string> = {
  'new-year-night': 'Полночная синь, золотые огни и звёзды.',
  'polar-night': 'Холодная тьма полярной ночи и льдистый свет.',
  'frost-steel': 'Морозная сталь, графит и синий металл.',
  'northern-lights': 'Зелёно-бирюзовые сполохи северного сияния.',
  'emerald-ice': 'Глубокий изумруд и кристальный лёд.',
  mandarin: 'Тёплый цитрус в зимнюю ночь.',
  amber: 'Янтарное свечение Старого Нового года.',
  'crimson-sunset': 'Багровый закат над заснеженным горизонтом.',
  'epiphany-ice': 'Крещенский мороз и прозрачный голубой лёд.',
  'ash-snow': 'Пепел, снег и спокойный графит.',
  neon: 'Неоновые огни студенческой ночи.',
  'north-wind': 'Северный ветер и стальной синий.',
  terminal: 'Тёмный терминал и зелёный монохром.',
  'winter-keeper': 'Хранитель зимы: индиго, лёд и звёздная пыль.'
}

const THEME_SEEDS: Record<string, ThemeSeed> = {
  'new-year-night': {
    bg: '#080d1a',
    bgSoft: '#060913',
    surface1: '#10182b',
    surface2: '#16213a',
    surface3: '#1e2c4a',
    panel: '#0b1222',
    console: '#050810',
    hairline: '#172238',
    border: '#22314f',
    borderSoft: '#162238',
    borderStrong: '#32456b',
    text: '#eef2fb',
    textStrong: '#ffffff',
    textSoft: '#cbd5ea',
    muted: '#93a1bf',
    mutedDark: '#687795',
    mutedDim: '#4f5c78',
    accent: '#e2b25a'
  },
  'polar-night': {
    bg: '#070b14',
    bgSoft: '#050810',
    surface1: '#0f1624',
    surface2: '#141e30',
    surface3: '#1b2a42',
    panel: '#0a101c',
    console: '#04070d',
    hairline: '#152033',
    border: '#1e2d47',
    borderSoft: '#131d2f',
    borderStrong: '#2d4266',
    text: '#e9f1fb',
    textStrong: '#ffffff',
    textSoft: '#c3d3e8',
    muted: '#8da2bf',
    mutedDark: '#627692',
    mutedDim: '#4a5c76',
    accent: '#6fb6ff',
    lineRgb: '228 240 255'
  },
  'frost-steel': {
    bg: '#0d1115',
    bgSoft: '#0a0d11',
    surface1: '#151b21',
    surface2: '#1b232b',
    surface3: '#232d37',
    panel: '#10151a',
    console: '#090c10',
    hairline: '#1c252e',
    border: '#27333f',
    borderSoft: '#1a232c',
    borderStrong: '#394958',
    text: '#e8edf2',
    textStrong: '#f8fafc',
    textSoft: '#c5cfd9',
    muted: '#93a1af',
    mutedDark: '#687684',
    mutedDim: '#50606e',
    accent: '#8fb7da',
    lineRgb: '232 242 252'
  },
  'northern-lights': {
    bg: '#07110f',
    bgSoft: '#050c0b',
    surface1: '#0e1c1a',
    surface2: '#132624',
    surface3: '#1a3230',
    panel: '#091614',
    console: '#040b0a',
    hairline: '#152b28',
    border: '#1e3b37',
    borderSoft: '#122622',
    borderStrong: '#2c5650',
    text: '#e6f5f1',
    textStrong: '#f6fffd',
    textSoft: '#bfded6',
    muted: '#86aca4',
    mutedDark: '#5c8079',
    mutedDim: '#466761',
    accent: '#5fe0b0',
    lineRgb: '224 250 244'
  },
  'emerald-ice': {
    bg: '#07120e',
    bgSoft: '#050c09',
    surface1: '#0e1f18',
    surface2: '#142a21',
    surface3: '#1b372c',
    panel: '#0a1812',
    console: '#040b08',
    hairline: '#142a21',
    border: '#1e3d30',
    borderSoft: '#12271e',
    borderStrong: '#2c5a47',
    text: '#e7f6ee',
    textStrong: '#f4fff9',
    textSoft: '#c1dfd0',
    muted: '#89ad9a',
    mutedDark: '#5f8170',
    mutedDim: '#486758',
    accent: '#4fd1a1',
    lineRgb: '226 250 238'
  },
  mandarin: {
    bg: '#170f0a',
    bgSoft: '#110a06',
    surface1: '#241811',
    surface2: '#2f2017',
    surface3: '#3c291d',
    panel: '#1b120c',
    console: '#0d0805',
    hairline: '#33241a',
    border: '#473123',
    borderSoft: '#2c1e15',
    borderStrong: '#614331',
    text: '#fbeee4',
    textStrong: '#fff8f2',
    textSoft: '#e8cfbd',
    muted: '#b59883',
    mutedDark: '#866e5d',
    mutedDim: '#6a5749',
    accent: '#ff8c42',
    lineRgb: '255 236 220',
    accentInk: '#1a0e06'
  },
  amber: {
    bg: '#151005',
    bgSoft: '#100c03',
    surface1: '#221a0c',
    surface2: '#2e2411',
    surface3: '#3b2f17',
    panel: '#1a1407',
    console: '#0d0902',
    hairline: '#302615',
    border: '#46371f',
    borderSoft: '#2b2212',
    borderStrong: '#5f4b2a',
    text: '#faf1df',
    textStrong: '#fffaf0',
    textSoft: '#e5d2b0',
    muted: '#b29c78',
    mutedDark: '#837158',
    mutedDim: '#695a45',
    accent: '#e6a43c',
    lineRgb: '255 242 216',
    accentInk: '#160f04'
  },
  'crimson-sunset': {
    bg: '#14090d',
    bgSoft: '#0e0609',
    surface1: '#211016',
    surface2: '#2c161e',
    surface3: '#391c27',
    panel: '#180b10',
    console: '#0c0508',
    hairline: '#2d171f',
    border: '#42212d',
    borderSoft: '#2a151d',
    borderStrong: '#5b2e3f',
    text: '#fae9ed',
    textStrong: '#fff5f7',
    textSoft: '#e4c4cb',
    muted: '#b08d95',
    mutedDark: '#81656c',
    mutedDim: '#684f56',
    accent: '#ff6b6b',
    lineRgb: '255 230 236'
  },
  'epiphany-ice': {
    bg: '#061019',
    bgSoft: '#040b12',
    surface1: '#0d1c2a',
    surface2: '#122738',
    surface3: '#193449',
    panel: '#08141f',
    console: '#03090f',
    hairline: '#132535',
    border: '#1d394f',
    borderSoft: '#112232',
    borderStrong: '#2b5373',
    text: '#e9f5ff',
    textStrong: '#f7fcff',
    textSoft: '#c3dcf0',
    muted: '#8aa8c1',
    mutedDark: '#607b93',
    mutedDim: '#485f75',
    accent: '#7fdcff',
    lineRgb: '226 244 255'
  },
  'ash-snow': {
    bg: '#111214',
    bgSoft: '#0c0d0f',
    surface1: '#1a1c20',
    surface2: '#22252a',
    surface3: '#2c3036',
    panel: '#141619',
    console: '#0a0b0d',
    hairline: '#23262b',
    border: '#30343b',
    borderSoft: '#1f2227',
    borderStrong: '#454a54',
    text: '#eef0f3',
    textStrong: '#ffffff',
    textSoft: '#cdd1d8',
    muted: '#9ca2ad',
    mutedDark: '#707681',
    mutedDim: '#575d67',
    accent: '#b8c0cc',
    lineRgb: '240 243 248',
    accentInk: '#111214'
  },
  neon: {
    bg: '#0b0716',
    bgSoft: '#070410',
    surface1: '#151026',
    surface2: '#1d1634',
    surface3: '#281e45',
    panel: '#0f0a1e',
    console: '#060310',
    hairline: '#1e1735',
    border: '#2c214c',
    borderSoft: '#1a1430',
    borderStrong: '#42316e',
    text: '#f2eaff',
    textStrong: '#ffffff',
    textSoft: '#d1c2ec',
    muted: '#a08fc0',
    mutedDark: '#756694',
    mutedDim: '#5c4f78',
    accent: '#ff4fd8',
    lineRgb: '244 230 255'
  },
  'north-wind': {
    bg: '#0a0f18',
    bgSoft: '#070b12',
    surface1: '#111927',
    surface2: '#162133',
    surface3: '#1d2c43',
    panel: '#0c131f',
    console: '#050911',
    hairline: '#182334',
    border: '#223249',
    borderSoft: '#141f2f',
    borderStrong: '#334b6b',
    text: '#eaf1fb',
    textStrong: '#ffffff',
    textSoft: '#c5d3e6',
    muted: '#8ea2bc',
    mutedDark: '#63768f',
    mutedDim: '#4c5e76',
    accent: '#7aa7ff',
    lineRgb: '230 240 255'
  },
  terminal: {
    bg: '#050a07',
    bgSoft: '#030604',
    surface1: '#0a140e',
    surface2: '#0e1c13',
    surface3: '#13261a',
    panel: '#07100a',
    console: '#020503',
    hairline: '#102015',
    border: '#183021',
    borderSoft: '#0d1a11',
    borderStrong: '#254a34',
    text: '#e2f5e8',
    textStrong: '#f4fff7',
    textSoft: '#b6dcc3',
    muted: '#7da88c',
    mutedDark: '#577a63',
    mutedDim: '#42614e',
    accent: '#4ade80',
    lineRgb: '220 250 230'
  },
  'winter-keeper': {
    bg: '#090b1a',
    bgSoft: '#060713',
    surface1: '#10142b',
    surface2: '#161c3b',
    surface3: '#1e274f',
    panel: '#0b0e21',
    console: '#05060f',
    hairline: '#171d3a',
    border: '#222b54',
    borderSoft: '#141a36',
    borderStrong: '#334180',
    text: '#edf0ff',
    textStrong: '#ffffff',
    textSoft: '#cbd3f2',
    muted: '#949fc8',
    mutedDark: '#68739b',
    mutedDim: '#505a7e',
    accent: '#9db8ff',
    lineRgb: '232 238 255'
  }
}

function buildThemes(): ThemeDef[] {
  const list: ThemeDef[] = [
    makeTheme(
      DEFAULT_THEME_ID,
      'Классическая',
      'Тёмная палитра EXBO Switch и классический фон с героем STALZONE.',
      { ...DARK_SEED },
      'classic'
    )
  ]
  for (const reward of THEME_REWARDS) {
    const seed = THEME_SEEDS[reward.id]
    if (!seed) continue
    list.push(
      makeTheme(
        reward.id,
        reward.name,
        THEME_DESCRIPTIONS[reward.id] || reward.description,
        seed
      )
    )
  }
  return list
}

export const THEMES: readonly ThemeDef[] = buildThemes()

const THEME_BY_ID = new Map<string, ThemeDef>(THEMES.map((theme) => [theme.id, theme]))

export function themeById(id: string | undefined | null): ThemeDef {
  return THEME_BY_ID.get(String(id || '')) || THEME_BY_ID.get(DEFAULT_THEME_ID)!
}

export interface GlassOptions {
  glassPanels?: boolean
}

/** Full CSS variable map applied to <html> so portals inherit the active theme. */
export function themeVars(themeOrId: string | ThemeDef, options: GlassOptions = {}): Record<string, string> {
  const theme = typeof themeOrId === 'string' ? themeById(themeOrId) : themeOrId
  const glass = Boolean(options.glassPanels)
  const vars = { ...theme.vars }
  if (glass) {
    vars['--glass-panel'] = 'rgb(var(--panel-rgb) / 0.52)'
    vars['--glass-panel-strong'] = 'rgb(var(--panel-rgb) / 0.72)'
    vars['--glass-console'] = 'rgb(var(--console-rgb) / 0.5)'
    vars['--blur-panel'] = '24px'
    vars['--glass-saturate'] = '1.4'
  } else {
    vars['--glass-panel'] = 'rgb(var(--panel-rgb) / 0.8)'
    vars['--glass-panel-strong'] = 'rgb(var(--panel-rgb) / 0.94)'
    vars['--glass-console'] = 'rgb(var(--console-rgb) / 0.78)'
    vars['--blur-panel'] = '18px'
    vars['--glass-saturate'] = '1.15'
  }
  return vars
}

export function applyThemeToDocument(themeId: string, options: GlassOptions = {}): void {
  const theme = themeById(themeId)
  const root = document.documentElement
  root.dataset.theme = theme.id
  const vars = themeVars(theme, options)
  for (const [name, value] of Object.entries(vars)) {
    root.style.setProperty(name, value)
  }
}

export interface ThemeLookupEntry {
  id: string
  name: string
  description: string
}

export function themeLookup(): ThemeLookupEntry[] {
  return THEMES.map((theme) => ({
    id: theme.id,
    name: theme.name,
    description: theme.description
  }))
}
