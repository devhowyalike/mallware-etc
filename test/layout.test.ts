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
  settleAll,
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
  section.release = () => {} // This studio only retires its preview.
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
  section.release()
  section.beginDecode!()
  assert.equal(idle(), false)
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(attempts, 2, 'a retained scene skips decoding on the next visit')
})

test('a visit joining a failed idle fallback retries once after sibling decodes finish', async (t) => {
  const network = createNetwork()
  const code = { key: 'code:studio', run: async () => 'studio' }
  const sibling = Promise.withResolvers<void>()
  const missing = Promise.withResolvers<void>()
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('backup'))
  let decodes = 0
  const construction = sceneConstruction({
    network,
    code,
    files: () => [],
    name: 'studio',
    async decode(_, open) {
      decodes++
      const floor = open('floor', async (_, bytes) => bytes!.text()).catch(() => {
        missing.resolve()
        // A decoder may report the original error after exhausting fallbacks.
        throw new Error('damaged floor')
      })
      const [material] = await settleAll([floor, sibling.promise])
      return material
    },
    async build(_, material) {
      return { material }
    },
  })
  const { section, load, getScene } = lazySection(() => [], construction.build)
  const idle = construction.attach(section, load)
  await network.need(code.key, code.run)
  assert.ok(idle())
  await missing.promise
  assert.equal(fetch.mock.callCount(), 0)
  section.beginDecode!()
  const visits = [section.prepare('summer'), section.prepare('summer')]
  sibling.resolve()
  await Promise.all(visits)
  assert.equal(decodes, 2)
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(getScene(), { material: 'backup' })
})

test('a visit still reports an ordinary decode failure without retrying', async () => {
  let attempts = 0
  const construction = sceneConstruction({
    network: createNetwork(),
    code: { key: 'code:gallery', run: async () => 'gallery' },
    files: () => [],
    name: 'gallery',
    async decode() {
      attempts++
      throw new Error('invalid scene')
    },
    async build() {
      return {}
    },
  })
  const { section, load } = lazySection(() => [], construction.build)
  construction.attach(section, load)
  await assert.rejects(section.prepare('spring'), /invalid scene/)
  assert.equal(attempts, 1)
})

test('disposing a section renews idle construction and early decoding', async () => {
  const network = createNetwork()
  const code = { key: 'code:gallery', run: async () => 'gallery' }
  let decodes = 0
  const construction = sceneConstruction({
    network,
    code,
    files: () => [],
    name: 'gallery',
    async decode() {
      return ++decodes
    },
    async build(_, version) {
      return { version }
    },
  })
  const { section, load } = lazySection(() => [code], construction.build, { dispose() {} })
  const idle = construction.attach(section, load)
  await network.need(code.key, code.run)
  assert.ok(idle())
  await section.prepare('winter')
  assert.equal(decodes, 1)
  section.release!()
  assert.equal(idle(), false, 'wait for the module to be resident again')
  await network.need(code.key, code.run)
  assert.ok(idle())
  assert.deepEqual(await load(), { version: 2 })
  section.release!()
  section.beginDecode!()
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(decodes, 3, 'a third visit starts decoding before placement')
  await section.prepare('summer')
  assert.deepEqual(await load(), { version: 3 })
})

test('a promoted build releases a parked checkpoint without another idle frame', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const budget = constructionBudget()
  now = 10
  const old = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = () => {
    throw Error('unexpected frame')
  }
  t.after(() => {
    if (old) globalThis.requestAnimationFrame = old
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
  })
  let resumed = false
  const pending = budget.checkpoint().then(() => {
    resumed = true
  })
  await Promise.resolve()
  assert.equal(resumed, false)
  budget.promote()
  assert.equal(budget.advance(), false, 'promotion already released the checkpoint')
  await pending
  assert.equal(resumed, true)
})

test('lazy sections share a build, retry failures and stop advertising loaded files', async () => {
  const jobs = [{ key: 'scene', run: async () => 'bytes' }]
  const scene = {}
  let builds = 0
  const { section, getScene } = lazySection(
    () => jobs,
    async () => {
      if (++builds === 1) throw new Error('failed build')
      return scene
    }
  )
  assert.equal(section.jobs(), jobs)
  assert.equal(builds, 0)
  const first = section.prepare('a')
  const second = section.prepare('b')
  await Promise.all([assert.rejects(first, /failed build/), assert.rejects(second, /failed build/)])
  assert.equal(builds, 1)
  assert.equal(getScene(), undefined)
  assert.equal(section.ready('a'), false)
  assert.equal(section.jobs(), jobs)
  await Promise.all([section.prepare('a'), section.prepare('b')])
  assert.equal(builds, 2)
  assert.equal(getScene(), scene)
  assert.equal(section.ready('b'), true)
  assert.deepEqual(section.jobs(), [])
})

test('a released gallery disposes a late build once and skips its layout', async () => {
  const disposed: number[] = []
  const applied: number[] = []
  let version = 0
  const gallery = lazySection(
    () => [],
    async () => ({ version: ++version }),
    {
      dispose(scene) {
        disposed.push(scene.version)
      },
      apply(scene) {
        applied.push(scene.version)
      },
    }
  )
  const first = gallery.section.prepare('winter')
  gallery.section.release!()
  gallery.section.release!()
  await assert.rejects(first, { name: 'AbortError' })
  assert.deepEqual(disposed, [1])
  assert.deepEqual(applied, [])
  assert.equal(gallery.getScene(), undefined)
  assert.equal(gallery.section.ready('winter'), false)
  await gallery.section.prepare('summer')
  assert.deepEqual(applied, [2])
})

test('a new visit can reclaim a pending build before disposal', async () => {
  let builds = 0
  const gallery = lazySection(
    () => [],
    async () => ({ version: ++builds }),
    {
      dispose() {
        assert.fail('still in use')
      },
    }
  )
  const first = gallery.load()
  gallery.section.release!()
  await gallery.section.prepare('summer')
  assert.equal(await first, gallery.getScene())
  assert.equal(builds, 1)
})

test('late disposal resets attached construction for another idle build', async () => {
  const network = createNetwork()
  const code = { key: 'exhibit', run: async () => 'gallery' }
  let version = 0
  const construction = sceneConstruction({
    network,
    code,
    name: 'exhibit',
    files: () => [],
    decode: async () => ++version,
    build: async (_, version) => ({ version }),
  })
  const { section, load } = lazySection(() => [code], construction.build, { dispose() {} })
  const idle = construction.attach(section, load)
  const first = section.prepare('winter')
  section.release!()
  await assert.rejects(first, { name: 'AbortError' })
  await network.need(code.key, code.run)
  assert.ok(idle())
  assert.deepEqual(await load(), { version: 2 })
})

test('retiring a parked build drains it without requiring another idle frame', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const previous = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = () => {
    throw Error('unexpected animation frame')
  }
  t.after(() => {
    if (previous) globalThis.requestAnimationFrame = previous
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
  })
  const network = createNetwork()
  const code = { key: 'gallery', run: async () => ({}) }
  await network.need(code.key, code.run)
  const parked = Promise.withResolvers<void>()
  const construction = sceneConstruction({
    network,
    code,
    name: 'gallery',
    files: () => [],
    decode: async () => ({}),
    build: async (_, scene, checkpoint) => {
      now = 10
      parked.resolve()
      await checkpoint()
      return scene
    },
  })
  const { section, load, getScene } = lazySection(() => [], construction.build, { dispose() {} })
  const idle = construction.attach(section, load)
  assert.ok(idle())
  const result = load()
  await parked.promise
  section.release!()
  await assert.rejects(result, { name: 'AbortError' })
  assert.equal(getScene(), undefined)
})
