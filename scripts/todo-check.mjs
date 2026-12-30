#!/usr/bin/env node
/**
 * Локальный TODO-гейт для сборки.
 *
 * Читает локальный план (вне репозитория) и печатает прогресс.
 * В строгом режиме (--strict, используется перед упаковкой) падает,
 * если остались открытые задачи с меткой [gate].
 *
 * Если файла нет (CI, другая машина) — тихо пропускает проверку.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const strict = process.argv.includes('--strict')
const todoPath =
  process.env.EXBOSWITCH_TODO?.trim() ||
  path.join(os.homedir(), '.opencode', 'plan', 'exboswitch-v1.3.0.md')

if (!fs.existsSync(todoPath)) {
  console.log(`[todo] Локальный TODO не найден (${todoPath}) — проверка пропущена.`)
  process.exit(0)
}

const text = fs.readFileSync(todoPath, 'utf8')
const lines = text.split(/\r?\n/)

const PHASE_RE = /^##\s+(.+?)\s*$/
const TASK_RE = /^\s*-\s+\[([ xX])\]\s+(.+?)\s*$/

/** @type {{title: string, done: number, total: number}[]} */
const phases = []
/** @type {{done: boolean, text: string, gate: boolean, later: boolean, phase: string}[]} */
const tasks = []
let currentPhase = '(без фазы)'
let inBuildLog = false
/** @type {string[]} */
const buildLog = []

for (const line of lines) {
  if (/^##\s+Build log\b/i.test(line)) {
    inBuildLog = true
    continue
  }
  if (inBuildLog) {
    if (/^##\s+/.test(line)) {
      inBuildLog = false
    } else if (/^\s*-\s+/.test(line)) {
      buildLog.push(line.trim().replace(/^\-\s+/, ''))
    }
    continue
  }
  const phaseMatch = line.match(PHASE_RE)
  if (phaseMatch && /^(Phase|\d)/i.test(phaseMatch[1])) {
    currentPhase = phaseMatch[1]
    phases.push({ title: currentPhase, done: 0, total: 0 })
    continue
  }
  const taskMatch = line.match(TASK_RE)
  if (taskMatch) {
    const done = taskMatch[1].toLowerCase() === 'x'
    const body = taskMatch[2]
    const gate = /\[gate\]/i.test(body)
    const later = /\[later\]/i.test(body)
    tasks.push({ done, text: body, gate, later, phase: currentPhase })
    const phase = phases.find((p) => p.title === currentPhase)
    if (phase) {
      phase.total += 1
      if (done) phase.done += 1
    }
  }
}

const total = tasks.length
const done = tasks.filter((t) => t.done).length
const open = tasks.filter((t) => !t.done)
const openGates = open.filter((t) => t.gate)
const openMain = open.filter((t) => !t.later)

const pct = total ? Math.round((done / total) * 100) : 0
const barWidth = 20
const filled = Math.round((pct / 100) * barWidth)
const bar = '█'.repeat(filled) + '░'.repeat(barWidth - filled)

console.log(`\n[todo] ${path.basename(todoPath)} — ${done}/${total} (${pct}%) ${bar}`)
if (openGates.length) {
  console.log(`[todo] Открытых [gate]: ${openGates.length}`)
} else {
  console.log('[todo] Все [gate] закрыты.')
}

for (const phase of phases) {
  if (!phase.total) continue
  const mark = phase.done === phase.total ? '✓' : '·'
  console.log(`  ${mark} ${phase.title}: ${phase.done}/${phase.total}`)
}

const lastLog = buildLog[buildLog.length - 1]
if (lastLog) console.log(`[todo] Build log: ${lastLog}`)

if (strict) {
  if (openGates.length) {
    console.error('\n[todo] Упаковка остановлена: остались открытые [gate]-задачи:\n')
    for (const task of openGates) {
      console.error(`  - [${task.phase}] ${task.text.replace(/\s+/g, ' ').slice(0, 160)}`)
    }
    console.error('\nЗакройте их или снимите метку [gate] осознанно, затем повторите сборку.\n')
    process.exit(1)
  }
  console.log('[todo] Строгая проверка пройдена.\n')
  process.exit(0)
}

if (openMain.length) {
  console.log(`\n[todo] Следующие задачи (${openMain.length} открыто, [later] скрыты):`)
  for (const task of openMain.slice(0, 5)) {
    console.log(`  - [${task.phase}] ${task.text.replace(/\s+/g, ' ').slice(0, 160)}`)
  }
} else {
  console.log('\n[todo] Открытых задач для 1.3.0 нет.')
}
console.log('')
