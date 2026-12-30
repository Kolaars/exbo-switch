import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = path.join(root, 'rewards-worker', 'src')
const targetDir =
  process.env.EXBOSWITCH_PORTFOLIO_REWARDS ||
  path.join('E:\\kolaars-portfolio', 'src', 'rewards')
const files = ['app.js', 'manifest.js']

function normalize(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
}

if (!fs.existsSync(targetDir)) {
  console.log(`rewards sync: skip (portfolio folder not found: ${targetDir})`)
  process.exit(0)
}

const mismatches = []
for (const name of files) {
  const source = path.join(sourceDir, name)
  const target = path.join(targetDir, name)
  if (!fs.existsSync(source)) {
    mismatches.push(`${name}: missing in rewards-worker/src`)
    continue
  }
  if (!fs.existsSync(target)) {
    mismatches.push(`${name}: missing in ${targetDir}`)
    continue
  }
  if (normalize(source) !== normalize(target)) {
    mismatches.push(`${name}: differs from ${target}`)
  }
}

if (mismatches.length) {
  console.error('rewards sync: MISMATCH')
  for (const line of mismatches) console.error(`  - ${line}`)
  process.exit(1)
}

console.log(`rewards sync: ok (${files.join(', ')} match ${targetDir})`)
