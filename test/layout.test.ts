import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  constructionBudget,
  createNetwork,
  idleConstruction,
  layoutTransition,
  lazySection,
  sceneConstruction,
  sceneJobs,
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

test('idle decoding waits for resident files and retries a fallback only on a visit', async () => {
  const network = createNetwork()
  const code = { key: 'code:studio', run: async () => ({ name: 'studio' }) }
  const files = () => ['floor']
  const jobs = () => sceneJobs(code, files())
  let attempts = 0
  const construction = sceneConstruction({
    network,
    code,
    files,
    name: 'studio',
    async decode(module, open) {
      attempts++
      if (attempts === 1) await open('fallback', async () => true)
      return module.name
    },
    async build(_, name) {
      return { name }
    },
  })
  const { section, load, getScene } = lazySection(jobs, construction.build)
  const idle = construction.attach(section, load)
  await network.need(code.key, code.run)
  assert.equal(idle(), false)
  await network.need('floor', async () => new Blob())
  assert.equal(idle(), true)
  await assert.rejects(load(), /Missing idle asset/)
  assert.equal(network.state('fallback'), undefined)
  assert.equal(network.state('floor'), 'done')
  assert.equal(idle(), false)
  section.beginDecode!()
  section.beginDecode!()
  await Promise.all([section.prepare('summer'), section.prepare('summer')])
  assert.equal(attempts, 2)
  assert.deepEqual(getScene(), { name: 'studio' })
  assert.equal(network.state('floor'), undefined)
  assert.equal(network.state(code.key), undefined)
  section.beginDecode!()
  assert.equal(idle(), false)
})
