import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DAY_REWARDS, EVENT, MILESTONES, REWARD_IDS } from '../src/manifest.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientCosmeticsPath = path.join(here, '..', '..', 'src', 'shared', 'cosmetics.ts')
const client = await import(pathToFileURL(clientCosmeticsPath).href)

test('worker manifest mirrors the client cosmetics catalog', () => {
  assert.equal(EVENT.year, client.EVENT_YEAR)
  assert.equal(EVENT.days, client.EVENT_DAYS)
  assert.equal(EVENT.timezone, 'Europe/Moscow')
  assert.equal(EVENT.utcOffsetMinutes, 180)

  assert.equal(DAY_REWARDS.length, 31)
  assert.equal(DAY_REWARDS.length, client.DAY_REWARDS.length)
  DAY_REWARDS.forEach((reward, index) => {
    const expected = client.DAY_REWARDS[index]
    assert.equal(reward.day, index + 1)
    assert.equal(reward.id, expected.id)
    assert.equal(reward.kind, expected.kind)
    assert.equal(reward.title, expected.name)
    assert.equal(reward.description, expected.description)
  })

  assert.equal(MILESTONES.length, client.MILESTONE_REWARDS.length)
  assert.deepEqual(
    MILESTONES.map((milestone) => milestone.threshold),
    [...client.MILESTONE_DAYS]
  )
  MILESTONES.forEach((milestone, index) => {
    const expected = client.MILESTONE_REWARDS[index]
    assert.equal(milestone.id, expected.id)
    assert.equal(milestone.kind, expected.kind)
    assert.equal(milestone.title, expected.name)
    assert.equal(milestone.description, expected.description)
  })

  const ids = [...DAY_REWARDS, ...MILESTONES].map((reward) => reward.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual([...REWARD_IDS].sort(), [...client.REWARD_CATALOG.map((r) => r.id)].sort())
  assert.deepEqual([...REWARD_IDS].sort(), [...client.ALL_COSMETIC_IDS].sort())
})
