import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  constructionBudget,
  idleConstruction,
  layoutTransition,
  lazySection,
  sceneLayout,
} from '@/core'

test('idle construction promotes one shared section and configures the current profile', async () => {
  const budget = constructionBudget()
  let builds = 0,
    profile = 'low'
  const log: string[] = []
  const layout = sceneLayout<string, string>(
    () => profile,
    () => async (p) => {
      log.push(p)
      profile = 'high'
    }
  )
  const room = lazySection(
    () => [],
    async () => {
      builds++
      return { configure: (year: string, p: string) => log.push(year + p) }
    },
    {
      apply: (room, year, current) => layout.prepare(room.configure, year, current),
    }
  )
  const idle = idleConstruction(budget, () => true, room.load)
  assert.ok(idle())
  budget.promote()
  assert.ok(!idle())
  await room.section.prepare('spring')
  assert.equal(builds, 1)
  assert.deepEqual(log, ['low', 'high', 'springhigh'])
  assert.ok(layout.ready('spring'))
})

test('a superseded layout cannot release a pending first frame', async () => {
  let redraws = 0
  const transition = layoutTransition(() => redraws++)
  let resume = () => {}
  const wait = new Promise<void>((r) => {
    resume = r
  })
  const first = transition.change({
    apply() {},
    prepare: async (current) => {
      await Promise.resolve()
      assert.ok(!current())
    },
  })
  const last = transition.change({ apply() {}, prepare: () => wait })
  await first
  assert.ok(transition.pending)
  assert.equal(redraws, 0)
  resume()
  await last
  assert.equal(redraws, 1)
  assert.ok(!transition.pending)
})
