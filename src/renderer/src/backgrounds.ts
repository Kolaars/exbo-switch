/** Built-in procedural backgrounds, classic hero art and custom background pipeline. */
import {
  CLASSIC_BACKGROUND_ID,
  STANDALONE_BACKGROUND_REWARDS,
  THEME_REWARDS
} from '../../shared/cosmetics'
import heroArt from './assets/hero_art.jpg'

export interface BackgroundDef {
  id: string
  name: string
  description: string
  kind: 'classic' | 'procedural'
  image: string
  color: string
  preview: string
}

export const MAX_CUSTOM_BACKGROUND_COUNT = 5
export const MAX_BACKGROUND_SOURCE_BYTES = 25 * 1024 * 1024
export const MAX_BACKGROUND_SOURCE_PIXELS = 60_000_000
export const MAX_BACKGROUND_WIDTH = 2560
export const MAX_BACKGROUND_HEIGHT = 1440
export const BACKGROUND_JPEG_QUALITY = 0.86

function svgUrl(svg: string): string {
  const encoded = encodeURIComponent(svg.replace(/\s{2,}/g, ' ').trim()).replace(/'/g, '%27')
  return `url("data:image/svg+xml,${encoded}")`
}

function scene(defs: string, body: string): string {
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 900' preserveAspectRatio='xMidYMid slice'><defs>${defs}</defs>${body}</svg>`
}

function stars(count: number, seed = 7, maxY = 520): string {
  const dots: string[] = []
  let state = seed
  const next = (): number => {
    state = (state * 1103515245 + 12345) & 0x7fffffff
    return state / 0x7fffffff
  }
  for (let i = 0; i < count; i++) {
    const x = Math.round(next() * 1600)
    const y = Math.round(next() * maxY)
    const r = (0.7 + next() * 1.7).toFixed(1)
    const o = (0.25 + next() * 0.65).toFixed(2)
    dots.push(`<circle cx='${x}' cy='${y}' r='${r}' fill='#fff' opacity='${o}'/>`)
  }
  return dots.join('')
}

function bokeh(
  count: number,
  seed: number,
  color: string,
  maxR: number,
  minY = 80,
  maxY = 780
): string {
  const dots: string[] = []
  let state = seed
  const next = (): number => {
    state = (state * 1103515245 + 12345) & 0x7fffffff
    return state / 0x7fffffff
  }
  for (let i = 0; i < count; i++) {
    const x = Math.round(next() * 1600)
    const y = Math.round(minY + next() * (maxY - minY))
    const r = Math.round(maxR * (0.25 + next() * 0.75))
    const o = (0.06 + next() * 0.22).toFixed(2)
    dots.push(`<circle cx='${x}' cy='${y}' r='${r}' fill='${color}' opacity='${o}'/>`)
  }
  return dots.join('')
}

interface ProcSeed {
  id: string
  name: string
  description: string
  color: string
  defs: string
  body: string
}

const PROC_SEEDS: ProcSeed[] = [
  {
    id: 'new-year-night',
    name: 'Новогодняя ночь',
    description: 'Полночная синь, золотые огни и звёзды.',
    color: '#080d1a',
    defs:
      "<radialGradient id='a' cx='72%' cy='28%' r='65%'><stop offset='0' stop-color='#2b3d7a'/><stop offset='0.55' stop-color='#111a35' stop-opacity='0.5'/><stop offset='1' stop-color='#05070f' stop-opacity='0'/></radialGradient>" +
      "<radialGradient id='b' cx='18%' cy='76%' r='55%'><stop offset='0' stop-color='#e2b25a' stop-opacity='0.28'/><stop offset='1' stop-color='#e2b25a' stop-opacity='0'/></radialGradient>" +
      "<linearGradient id='c' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#050912'/><stop offset='1' stop-color='#0d1630'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#c)'/><rect width='1600' height='900' fill='url(#a)'/><rect width='1600' height='900' fill='url(#b)'/>" +
      stars(150, 11, 560) +
      bokeh(26, 29, '#e8bd6d', 46, 120, 760) +
      bokeh(10, 41, '#8ea4ff', 34, 180, 720) +
      "<path d='M0 800 Q400 730 800 790 T1600 770 L1600 900 L0 900 Z' fill='#060a14' opacity='0.85'/>"
  },
  {
    id: 'polar-night',
    name: 'Полярная ночь',
    description: 'Холодная тьма полярной ночи и льдистый свет.',
    color: '#070b14',
    defs:
      "<radialGradient id='a' cx='64%' cy='22%' r='58%'><stop offset='0' stop-color='#3e6c9e' stop-opacity='0.55'/><stop offset='0.5' stop-color='#162a47' stop-opacity='0.35'/><stop offset='1' stop-color='#04070d' stop-opacity='0'/></radialGradient>" +
      "<linearGradient id='b' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#060a13'/><stop offset='0.7' stop-color='#0b1526'/><stop offset='1' stop-color='#122238'/></linearGradient>" +
      "<linearGradient id='c' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#9fd2ff' stop-opacity='0'/><stop offset='0.5' stop-color='#9fd2ff' stop-opacity='0.16'/><stop offset='1' stop-color='#9fd2ff' stop-opacity='0'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#b)'/><rect width='1600' height='900' fill='url(#a)'/>" +
      stars(170, 17, 500) +
      "<circle cx='1090' cy='212' r='74' fill='#cfe6ff' opacity='0.14'/><circle cx='1090' cy='212' r='38' fill='#e6f2ff' opacity='0.5'/>" +
      "<path d='M0 700 Q500 620 900 710 T1600 670 L1600 900 L0 900 Z' fill='#0a1424'/>" +
      "<path d='M0 760 Q460 700 820 770 T1600 740 L1600 900 L0 900 Z' fill='#0f1e34' opacity='0.85'/>" +
      "<rect x='0' y='640' width='1600' height='260' fill='url(#c)'/>"
  },
  {
    id: 'frost-steel',
    name: 'Морозная сталь',
    description: 'Морозная сталь, графит и синий металл.',
    color: '#0d1115',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#1a232d'/><stop offset='0.5' stop-color='#0e1318'/><stop offset='1' stop-color='#131c25'/></linearGradient>" +
      "<linearGradient id='b' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#a9c6e2' stop-opacity='0'/><stop offset='0.48' stop-color='#a9c6e2' stop-opacity='0.2'/><stop offset='0.52' stop-color='#e5f1ff' stop-opacity='0.1'/><stop offset='1' stop-color='#a9c6e2' stop-opacity='0'/></linearGradient>" +
      "<pattern id='p' width='46' height='46' patternUnits='userSpaceOnUse' patternTransform='rotate(28)'><rect width='46' height='46' fill='none'/><rect width='46' height='9' fill='#ffffff' opacity='0.022'/><rect x='0' y='23' width='46' height='3' fill='#9fbcd8' opacity='0.035'/></pattern>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/><rect width='1600' height='900' fill='url(#p)'/>" +
      "<path d='M0 640 L1600 180 L1600 340 L0 800 Z' fill='url(#b)'/>" +
      "<path d='M0 300 L1600 -60 L1600 40 L0 400 Z' fill='url(#b)' opacity='0.5'/>" +
      bokeh(14, 53, '#bcd6ee', 26, 60, 840)
  },
  {
    id: 'northern-lights',
    name: 'Северное сияние',
    description: 'Зелёно-бирюзовые сполохи северного сияния.',
    color: '#07110f',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#040b0a'/><stop offset='0.62' stop-color='#071714'/><stop offset='1' stop-color='#0c2620'/></linearGradient>" +
      "<linearGradient id='b' x1='0' y1='0' x2='1' y2='0.4'><stop offset='0' stop-color='#5fe0b0' stop-opacity='0'/><stop offset='0.3' stop-color='#5fe0b0' stop-opacity='0.42'/><stop offset='0.6' stop-color='#6bc7ff' stop-opacity='0.34'/><stop offset='1' stop-color='#8b6bff' stop-opacity='0'/></linearGradient>" +
      "<linearGradient id='c' x1='0' y1='0' x2='1' y2='0.3'><stop offset='0' stop-color='#7dffd0' stop-opacity='0'/><stop offset='0.45' stop-color='#6fe8c2' stop-opacity='0.3'/><stop offset='1' stop-color='#5fe0b0' stop-opacity='0'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/>" +
      stars(90, 23, 420) +
      "<path d='M120 80 C420 10 620 300 900 190 C1160 90 1320 330 1600 220 L1600 470 C1330 520 1150 300 900 380 C600 470 400 220 120 300 Z' fill='url(#b)'/>" +
      "<path d='M-40 220 C260 150 520 420 820 320 C1080 240 1280 480 1640 360 L1640 540 C1300 640 1100 430 820 500 C520 580 260 330 -40 420 Z' fill='url(#c)' opacity='0.75'/>" +
      "<path d='M0 760 Q420 700 820 770 T1600 730 L1600 900 L0 900 Z' fill='#050d0c'/>"
  },
  {
    id: 'emerald-ice',
    name: 'Изумрудный лёд',
    description: 'Глубокий изумруд и кристальный лёд.',
    color: '#07120e',
    defs:
      "<radialGradient id='a' cx='68%' cy='30%' r='62%'><stop offset='0' stop-color='#1f8f6b' stop-opacity='0.45'/><stop offset='0.55' stop-color='#0e3a2c' stop-opacity='0.4'/><stop offset='1' stop-color='#040b08' stop-opacity='0'/></radialGradient>" +
      "<linearGradient id='b' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#050d0a'/><stop offset='1' stop-color='#0b2219'/></linearGradient>" +
      "<linearGradient id='c' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#b8ffe4' stop-opacity='0.28'/><stop offset='1' stop-color='#2fbf8a' stop-opacity='0.04'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#b)'/><rect width='1600' height='900' fill='url(#a)'/>" +
      "<path d='M960 60 L1240 200 L1180 470 L900 420 L840 220 Z' fill='url(#c)'/>" +
      "<path d='M1240 200 L1520 140 L1600 420 L1380 540 L1180 470 Z' fill='url(#c)' opacity='0.7'/>" +
      "<path d='M900 420 L1180 470 L1120 760 L860 700 Z' fill='url(#c)' opacity='0.45'/>" +
      "<path d='M240 520 L430 430 L520 610 L360 740 L200 660 Z' fill='url(#c)' opacity='0.5'/>" +
      bokeh(18, 71, '#9df5d2', 24, 100, 820) +
      "<rect x='0' y='780' width='1600' height='120' fill='#040b08' opacity='0.7'/>"
  },
  {
    id: 'mandarin',
    name: 'Мандарин',
    description: 'Тёплый цитрус в зимнюю ночь.',
    color: '#170f0a',
    defs:
      "<radialGradient id='a' cx='72%' cy='34%' r='62%'><stop offset='0' stop-color='#ff8c42' stop-opacity='0.42'/><stop offset='0.5' stop-color='#9c4718' stop-opacity='0.34'/><stop offset='1' stop-color='#120a06' stop-opacity='0'/></radialGradient>" +
      "<linearGradient id='b' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#120b07'/><stop offset='1' stop-color='#2a190e'/></linearGradient>" +
      "<radialGradient id='c' cx='50%' cy='40%' r='60%'><stop offset='0' stop-color='#ffd29a' stop-opacity='0.8'/><stop offset='1' stop-color='#ff8c42' stop-opacity='0'/></radialGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#b)'/><rect width='1600' height='900' fill='url(#a)'/>" +
      bokeh(30, 83, '#ffb066', 52, 100, 800) +
      bokeh(12, 97, '#ffe0b8', 26, 160, 720) +
      "<circle cx='1190' cy='340' r='150' fill='url(#c)' opacity='0.5'/>" +
      "<circle cx='1190' cy='340' r='86' fill='#ff9848' opacity='0.28'/>" +
      "<path d='M0 760 Q460 690 860 770 T1600 720 L1600 900 L0 900 Z' fill='#140c07' opacity='0.85'/>"
  },
  {
    id: 'amber',
    name: 'Янтарь',
    description: 'Янтарное свечение Старого Нового года.',
    color: '#151005',
    defs:
      "<radialGradient id='a' cx='50%' cy='36%' r='68%'><stop offset='0' stop-color='#e6a43c' stop-opacity='0.4'/><stop offset='0.45' stop-color='#7a5216' stop-opacity='0.34'/><stop offset='1' stop-color='#0d0902' stop-opacity='0'/></radialGradient>" +
      "<linearGradient id='b' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0f0b03'/><stop offset='0.6' stop-color='#231807'/><stop offset='1' stop-color='#1a1205'/></linearGradient>" +
      "<linearGradient id='c' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='#ffd27a' stop-opacity='0'/><stop offset='0.5' stop-color='#ffd27a' stop-opacity='0.22'/><stop offset='1' stop-color='#ffd27a' stop-opacity='0'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#b)'/><rect width='1600' height='900' fill='url(#a)'/>" +
      bokeh(34, 103, '#ffcc6e', 40, 90, 820) +
      bokeh(14, 109, '#fff0c2', 20, 120, 760) +
      "<path d='M0 560 L1600 620 L1600 700 L0 640 Z' fill='url(#c)'/>" +
      "<path d='M0 640 L1600 700 L1600 760 L0 700 Z' fill='url(#c)' opacity='0.6'/>" +
      stars(60, 37, 400)
  },
  {
    id: 'crimson-sunset',
    name: 'Багровый закат',
    description: 'Багровый закат над заснеженным горизонтом.',
    color: '#14090d',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#12070b'/><stop offset='0.42' stop-color='#4a1422'/><stop offset='0.68' stop-color='#b83a3f'/><stop offset='0.82' stop-color='#ff8a5c'/><stop offset='1' stop-color='#1b0b10'/></linearGradient>" +
      "<radialGradient id='b' cx='68%' cy='72%' r='34%'><stop offset='0' stop-color='#ffd0a0' stop-opacity='0.75'/><stop offset='0.45' stop-color='#ff7a5a' stop-opacity='0.3'/><stop offset='1' stop-color='#ff7a5a' stop-opacity='0'/></radialGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/><rect width='1600' height='900' fill='url(#b)'/>" +
      "<circle cx='1090' cy='640' r='92' fill='#ffe1b8' opacity='0.55'/>" +
      "<path d='M0 690 L320 610 L560 680 L840 590 L1120 670 L1360 600 L1600 680 L1600 900 L0 900 Z' fill='#240c14'/>" +
      "<path d='M0 760 L360 700 L700 770 L1040 700 L1380 780 L1600 730 L1600 900 L0 900 Z' fill='#14070c'/>" +
      stars(40, 47, 240)
  },
  {
    id: 'epiphany-ice',
    name: 'Крещенский лёд',
    description: 'Крещенский мороз и прозрачный голубой лёд.',
    color: '#061019',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#07131f'/><stop offset='0.5' stop-color='#0d2538'/><stop offset='1' stop-color='#1a4966'/></linearGradient>" +
      "<radialGradient id='b' cx='66%' cy='26%' r='58%'><stop offset='0' stop-color='#8fe4ff' stop-opacity='0.4'/><stop offset='0.6' stop-color='#2a7da8' stop-opacity='0.18'/><stop offset='1' stop-color='#061019' stop-opacity='0'/></radialGradient>" +
      "<linearGradient id='c' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#d6f6ff' stop-opacity='0.32'/><stop offset='1' stop-color='#7fdcff' stop-opacity='0.02'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/><rect width='1600' height='900' fill='url(#b)'/>" +
      "<path d='M980 40 L1150 150 L1090 430 L960 360 Z' fill='url(#c)'/>" +
      "<path d='M1150 150 L1400 90 L1470 360 L1270 480 L1090 430 Z' fill='url(#c)' opacity='0.65'/>" +
      "<path d='M960 360 L1090 430 L1040 700 L900 640 Z' fill='url(#c)' opacity='0.4'/>" +
      "<path d='M300 460 L430 380 L520 560 L370 660 L260 590 Z' fill='url(#c)' opacity='0.4'/>" +
      bokeh(20, 127, '#c9f2ff', 22, 80, 820) +
      "<rect x='0' y='770' width='1600' height='130' fill='#071522' opacity='0.75'/>"
  },
  {
    id: 'ash-snow',
    name: 'Пепел и снег',
    description: 'Пепел, снег и спокойный графит.',
    color: '#111214',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#15171a'/><stop offset='0.5' stop-color='#101113'/><stop offset='1' stop-color='#22262c'/></linearGradient>" +
      "<radialGradient id='b' cx='70%' cy='30%' r='62%'><stop offset='0' stop-color='#c7d1df' stop-opacity='0.2'/><stop offset='0.55' stop-color='#5f6b7c' stop-opacity='0.14'/><stop offset='1' stop-color='#0c0d0f' stop-opacity='0'/></radialGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/><rect width='1600' height='900' fill='url(#b)'/>" +
      bokeh(46, 131, '#e6ecf5', 12, 40, 860) +
      bokeh(30, 137, '#8e98a8', 22, 60, 840) +
      "<path d='M0 700 Q520 610 960 720 T1600 660 L1600 900 L0 900 Z' fill='#0c0d0f' opacity='0.8'/>"
  },
  {
    id: 'neon',
    name: 'Неон',
    description: 'Неоновые огни студенческой ночи.',
    color: '#0b0716',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#080414'/><stop offset='0.52' stop-color='#1c0e3a'/><stop offset='0.64' stop-color='#4a1b74'/><stop offset='1' stop-color='#0a0514'/></linearGradient>" +
      "<linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#ff4fd8' stop-opacity='0.55'/><stop offset='1' stop-color='#5b8cff' stop-opacity='0.05'/></linearGradient>" +
      "<linearGradient id='h' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='#ff4fd8' stop-opacity='0'/><stop offset='0.5' stop-color='#ff7ae6' stop-opacity='0.4'/><stop offset='1' stop-color='#ff4fd8' stop-opacity='0'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/>" +
      stars(70, 149, 420) +
      "<circle cx='1120' cy='320' r='210' fill='#ff4fd8' opacity='0.12'/>" +
      "<circle cx='1120' cy='320' r='110' fill='#ff7ae6' opacity='0.16'/>" +
      "<rect x='0' y='560' width='1600' height='2' fill='url(#h)'/>" +
      "<g stroke='url(#g)' stroke-width='2' fill='none' opacity='0.6'>" +
      "<path d='M0 640 L1600 640'/><path d='M0 700 L1600 700'/><path d='M0 780 L1600 780'/>" +
      "<path d='M800 560 L240 900'/><path d='M800 560 L560 900'/><path d='M800 560 L800 900'/><path d='M800 560 L1040 900'/><path d='M800 560 L1360 900'/></g>"
  },
  {
    id: 'north-wind',
    name: 'Северный ветер',
    description: 'Северный ветер и стальной синий.',
    color: '#0a0f18',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#0a111d'/><stop offset='0.55' stop-color='#101c30'/><stop offset='1' stop-color='#1d3552'/></linearGradient>" +
      "<linearGradient id='b' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='#9fc4ff' stop-opacity='0'/><stop offset='0.5' stop-color='#9fc4ff' stop-opacity='0.26'/><stop offset='1' stop-color='#9fc4ff' stop-opacity='0'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/>" +
      "<path d='M-100 260 Q500 120 1700 300 L1700 380 Q600 220 -100 340 Z' fill='url(#b)'/>" +
      "<path d='M-100 460 Q600 340 1700 540 L1700 600 Q650 430 -100 540 Z' fill='url(#b)' opacity='0.7'/>" +
      "<path d='M-100 660 Q600 560 1700 760 L1700 820 Q650 650 -100 730 Z' fill='url(#b)' opacity='0.45'/>" +
      bokeh(32, 151, '#dce9ff', 14, 60, 820) +
      "<path d='M0 800 Q460 750 900 810 T1600 780 L1600 900 L0 900 Z' fill='#080d16' opacity='0.85'/>"
  },
  {
    id: 'terminal',
    name: 'Терминал',
    description: 'Тёмный терминал и зелёный монохром.',
    color: '#050a07',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#030604'/><stop offset='0.6' stop-color='#07130c'/><stop offset='1' stop-color='#040a06'/></linearGradient>" +
      "<radialGradient id='b' cx='72%' cy='30%' r='60%'><stop offset='0' stop-color='#4ade80' stop-opacity='0.22'/><stop offset='0.6' stop-color='#1f7a46' stop-opacity='0.12'/><stop offset='1' stop-color='#020503' stop-opacity='0'/></radialGradient>" +
      "<pattern id='s' width='6' height='6' patternUnits='userSpaceOnUse'><rect width='6' height='2' fill='#4ade80' opacity='0.045'/></pattern>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/><rect width='1600' height='900' fill='url(#b)'/><rect width='1600' height='900' fill='url(#s)'/>" +
      "<g fill='#4ade80' opacity='0.11'>" +
      "<rect x='180' y='180' width='120' height='8'/><rect x='180' y='208' width='220' height='8'/><rect x='180' y='236' width='160' height='8'/>" +
      "<rect x='180' y='264' width='280' height='8'/><rect x='180' y='292' width='90' height='8'/>" +
      "<rect x='1120' y='520' width='140' height='8'/><rect x='1120' y='548' width='240' height='8'/><rect x='1120' y='576' width='180' height='8'/>" +
      "<rect x='1040' y='160' width='64' height='8'/><rect x='1040' y='186' width='180' height='8'/><rect x='1040' y='212' width='120' height='8'/></g>" +
      "<rect x='180' y='330' width='10' height='16' fill='#4ade80' opacity='0.5'/>" +
      "<rect x='0' y='760' width='1600' height='1' fill='#4ade80' opacity='0.25'/>"
  },
  {
    id: 'winter-keeper',
    name: 'Хранитель зимы',
    description: 'Хранитель зимы: индиго, лёд и звёздная пыль.',
    color: '#090b1a',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#070917'/><stop offset='0.55' stop-color='#101a3d'/><stop offset='1' stop-color='#1d2f63'/></linearGradient>" +
      "<radialGradient id='b' cx='72%' cy='24%' r='46%'><stop offset='0' stop-color='#b9cbff' stop-opacity='0.45'/><stop offset='0.45' stop-color='#7f98f0' stop-opacity='0.2'/><stop offset='1' stop-color='#070917' stop-opacity='0'/></radialGradient>" +
      "<linearGradient id='c' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#28407d'/><stop offset='1' stop-color='#0a1024'/></linearGradient>" +
      "<linearGradient id='d' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#dbe6ff' stop-opacity='0.32'/><stop offset='1' stop-color='#9db8ff' stop-opacity='0.02'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/><rect width='1600' height='900' fill='url(#b)'/>" +
      stars(190, 191, 560) +
      "<circle cx='1170' cy='210' r='58' fill='#e8f0ff' opacity='0.4'/><circle cx='1170' cy='210' r='120' fill='#b9cbff' opacity='0.1'/>" +
      "<path d='M0 720 L300 520 L480 640 L760 420 L1040 650 L1280 540 L1600 700 L1600 900 L0 900 Z' fill='url(#c)'/>" +
      "<path d='M760 420 L860 560 L760 640 L660 540 Z' fill='url(#d)'/>" +
      "<path d='M0 800 Q520 740 980 820 T1600 780 L1600 900 L0 900 Z' fill='#060814' opacity='0.9'/>"
  },
  {
    id: 'aurora',
    name: 'Аврора',
    description: 'Отдельный фон с северным сиянием над замёрзшим озером.',
    color: '#040d16',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#030a12'/><stop offset='0.55' stop-color='#07202b'/><stop offset='1' stop-color='#0c2f3c'/></linearGradient>" +
      "<linearGradient id='b' x1='0' y1='0' x2='1' y2='0.5'><stop offset='0' stop-color='#4ff0c0' stop-opacity='0'/><stop offset='0.35' stop-color='#4ff0c0' stop-opacity='0.42'/><stop offset='0.65' stop-color='#59b8ff' stop-opacity='0.32'/><stop offset='1' stop-color='#a06bff' stop-opacity='0'/></linearGradient>" +
      "<linearGradient id='c' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#8ff5dc' stop-opacity='0.28'/><stop offset='1' stop-color='#0b2a34' stop-opacity='0'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/>" +
      stars(140, 211, 480) +
      "<path d='M60 140 C340 40 620 330 900 200 C1160 80 1360 300 1560 200 L1560 500 C1320 560 1140 360 900 420 C600 500 360 250 60 360 Z' fill='url(#b)'/>" +
      "<path d='M220 420 C460 350 660 560 900 480 C1120 400 1320 560 1540 470 L1540 620 C1300 680 1100 540 900 590 C650 650 460 490 220 560 Z' fill='url(#b)' opacity='0.55'/>" +
      "<rect x='0' y='680' width='1600' height='220' fill='#05161f'/>" +
      "<path d='M180 900 L520 700 L900 780 L1260 690 L1600 860 L1600 900 Z' fill='url(#c)' opacity='0.7'/>"
  },
  {
    id: 'blizzard',
    name: 'Метель',
    description: 'Отдельный фон с метелью и снежными вихрями.',
    color: '#0a1118',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#0a1017'/><stop offset='0.5' stop-color='#142230'/><stop offset='1' stop-color='#26405a'/></linearGradient>" +
      "<radialGradient id='b' cx='70%' cy='34%' r='60%'><stop offset='0' stop-color='#b9d8f5' stop-opacity='0.26'/><stop offset='0.6' stop-color='#4c6f92' stop-opacity='0.14'/><stop offset='1' stop-color='#080d13' stop-opacity='0'/></radialGradient>" +
      "<linearGradient id='c' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='#dceeff' stop-opacity='0'/><stop offset='0.5' stop-color='#dceeff' stop-opacity='0.3'/><stop offset='1' stop-color='#dceeff' stop-opacity='0'/></linearGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/><rect width='1600' height='900' fill='url(#b)'/>" +
      "<path d='M-100 320 Q500 140 1700 300 L1700 360 Q560 220 -100 400 Z' fill='url(#c)'/>" +
      "<path d='M-100 520 Q620 360 1700 560 L1700 620 Q650 450 -100 600 Z' fill='url(#c)' opacity='0.75'/>" +
      "<path d='M-100 740 Q540 620 1700 800 L1700 860 Q600 700 -100 820 Z' fill='url(#c)' opacity='0.5'/>" +
      bokeh(64, 227, '#eaf5ff', 10, 40, 860) +
      bokeh(26, 233, '#ffffff', 20, 80, 820)
  },
  {
    id: 'ice-glass',
    name: 'Ледяное стекло',
    description: 'Отдельный фон в стиле морозного стекла.',
    color: '#0a1620',
    defs:
      "<linearGradient id='a' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#0a1620'/><stop offset='0.5' stop-color='#123044'/><stop offset='1' stop-color='#2c6782'/></linearGradient>" +
      "<linearGradient id='b' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#ffffff' stop-opacity='0.2'/><stop offset='0.5' stop-color='#bfe9ff' stop-opacity='0.06'/><stop offset='1' stop-color='#ffffff' stop-opacity='0.16'/></linearGradient>" +
      "<radialGradient id='c' cx='70%' cy='28%' r='55%'><stop offset='0' stop-color='#d6f4ff' stop-opacity='0.34'/><stop offset='1' stop-color='#0a1620' stop-opacity='0'/></radialGradient>",
    body:
      "<rect width='1600' height='900' fill='url(#a)'/><rect width='1600' height='900' fill='url(#c)'/>" +
      "<g opacity='0.65'>" +
      "<rect x='160' y='90' width='420' height='720' rx='18' fill='url(#b)' transform='rotate(-8 370 450)'/>" +
      "<rect x='620' y='40' width='360' height='780' rx='18' fill='url(#b)' opacity='0.6' transform='rotate(6 800 430)'/>" +
      "<rect x='1040' y='120' width='460' height='680' rx='18' fill='url(#b)' opacity='0.75' transform='rotate(-5 1270 460)'/></g>" +
      "<path d='M0 600 L1600 320' stroke='#e6f8ff' stroke-opacity='0.16' stroke-width='2'/>" +
      "<path d='M0 700 L1600 480' stroke='#e6f8ff' stroke-opacity='0.1' stroke-width='2'/>" +
      bokeh(22, 241, '#e6f8ff', 16, 60, 840)
  }
]

const PROC_BY_ID = new Map(PROC_SEEDS.map((seed) => [seed.id, seed]))
const DESCRIPTION_BY_ID = new Map<string, string>([
  ...THEME_REWARDS.map((reward) => [reward.id, reward.description] as const),
  ...STANDALONE_BACKGROUND_REWARDS.map((reward) => [reward.id, reward.description] as const)
])
const NAME_BY_ID = new Map<string, string>([
  ...THEME_REWARDS.map((reward) => [reward.id, reward.name] as const),
  ...STANDALONE_BACKGROUND_REWARDS.map((reward) => [reward.id, reward.name] as const)
])

function buildBuiltins(): BackgroundDef[] {
  const list: BackgroundDef[] = [
    {
      id: CLASSIC_BACKGROUND_ID,
      name: 'Классический',
      description: 'Классический фон EXBO Switch с героем STALZONE.',
      kind: 'classic',
      image: `url("${heroArt}")`,
      color: '#0e0f12',
      preview: `url("${heroArt}")`
    }
  ]
  for (const seed of PROC_SEEDS) {
    const image = svgUrl(scene(seed.defs, seed.body))
    list.push({
      id: seed.id,
      name: NAME_BY_ID.get(seed.id) || seed.name,
      description: DESCRIPTION_BY_ID.get(seed.id) || seed.description,
      kind: 'procedural',
      image,
      color: seed.color,
      preview: image
    })
  }
  return list
}

export const BACKGROUNDS: readonly BackgroundDef[] = buildBuiltins()

const BACKGROUND_BY_ID = new Map<string, BackgroundDef>(
  BACKGROUNDS.map((background) => [background.id, background])
)

export function backgroundById(id: string | undefined | null): BackgroundDef | null {
  const key = String(id || '')
  return BACKGROUND_BY_ID.get(key) || BACKGROUND_BY_ID.get(PROC_BY_ID.has(key) ? key : '') || null
}

export function backgroundStyle(def: BackgroundDef): { backgroundImage: string; backgroundColor: string } {
  if (def.kind === 'classic') {
    return { backgroundImage: def.image, backgroundColor: def.color }
  }
  return { backgroundImage: def.image, backgroundColor: def.color }
}

// ---------------------------------------------------------------------------
// Custom background object-URL cache + renderer-side JPEG preparation
// ---------------------------------------------------------------------------
const customUrls = new Map<string, string>()
const customPending = new Map<string, Promise<string>>()

export function peekCustomBackgroundUrl(id: string): string {
  return customUrls.get(id) || ''
}

export async function loadCustomBackgroundUrl(id: string, force = false): Promise<string> {
  const key = String(id || '').trim()
  if (!key) throw new Error('Некорректный идентификатор фона.')
  if (!force) {
    const cached = customUrls.get(key)
    if (cached) return cached
    const pending = customPending.get(key)
    if (pending) return pending
  }
  const task = (async (): Promise<string> => {
    const bytes = await window.exboswitch.getBackgroundImage(key)
    const blob = new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })
    const url = URL.createObjectURL(blob)
    const previous = customUrls.get(key)
    customUrls.set(key, url)
    if (previous) URL.revokeObjectURL(previous)
    return url
  })().finally(() => {
    customPending.delete(key)
  })
  customPending.set(key, task)
  return task
}

export function invalidateCustomBackgroundUrl(id?: string): void {
  if (id) {
    const url = customUrls.get(id)
    if (url) URL.revokeObjectURL(url)
    customUrls.delete(id)
    return
  }
  for (const url of customUrls.values()) URL.revokeObjectURL(url)
  customUrls.clear()
}

export interface PreparedBackground {
  bytes: Uint8Array
  width: number
  height: number
  suggested_dim: number
}

function blobToJpegBytes(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Не удалось обработать изображение.'))
          return
        }
        blob
          .arrayBuffer()
          .then((buffer) => resolve(new Uint8Array(buffer)))
          .catch(() => reject(new Error('Не удалось обработать изображение.')))
      },
      'image/jpeg',
      quality
    )
  })
}

function suggestDimForBitmap(bitmap: ImageBitmap): number {
  try {
    const sample = document.createElement('canvas')
    sample.width = 64
    sample.height = 36
    const ctx = sample.getContext('2d', { willReadFrequently: true })
    if (!ctx) return 0
    ctx.drawImage(bitmap, 0, 0, sample.width, sample.height)
    const data = ctx.getImageData(0, 0, sample.width, sample.height).data
    let total = 0
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      const luma =
        (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255
      total += luma
      count++
    }
    const avg = count ? total / count : 0
    return Math.max(0, Math.min(60, Math.round((avg - 0.3) * 80)))
  } catch {
    return 0
  }
}

export async function prepareBackgroundJpeg(input: {
  bytes: Uint8Array | ArrayBuffer
}): Promise<PreparedBackground> {
  const raw = input.bytes instanceof Uint8Array ? input.bytes : new Uint8Array(input.bytes)
  if (!raw.length) throw new Error('Файл пуст или недоступен.')
  if (raw.length > MAX_BACKGROUND_SOURCE_BYTES) {
    throw new Error('Файл слишком большой: максимум 25 МБ.')
  }
  let bitmap: ImageBitmap
  try {
    const blob = new Blob([new Uint8Array(raw)])
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('Не удалось открыть изображение. Поддерживаются JPG, PNG, WebP и BMP.')
  }
  try {
    if (!bitmap.width || !bitmap.height) {
      throw new Error('Не удалось прочитать размеры изображения.')
    }
    if (bitmap.width * bitmap.height > MAX_BACKGROUND_SOURCE_PIXELS) {
      throw new Error('Слишком большое изображение: максимум 60 мегапикселей.')
    }
    const scale = Math.min(1, MAX_BACKGROUND_WIDTH / bitmap.width, MAX_BACKGROUND_HEIGHT / bitmap.height)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const suggested_dim = suggestDimForBitmap(bitmap)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Не удалось обработать изображение.')
    ctx.fillStyle = '#0e0f12'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    const bytes = await blobToJpegBytes(canvas, BACKGROUND_JPEG_QUALITY)
    return { bytes, width, height, suggested_dim }
  } finally {
    bitmap.close()
  }
}
