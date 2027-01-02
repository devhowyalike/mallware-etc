import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Texture, type WebGLRenderer } from 'three'
import { createNetwork, lazySection, sceneBuilder } from '@/core'
import { prepareOtherYears, shadersPending, stagedSection } from '@/three'
import { type MuseumSection, museum, museumSections, type Room, type Year } from './museum.ts'

test('a gallery visit resumes one resident build and preview for the selected camera', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const old = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = () => assert.fail('the visit should resume the parked build')
  t.after(() => {
    if (old) globalThis.requestAnimationFrame = old
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
  })
  const network = createNetwork()
  const renderer = { shadowMap: { enabled: false } } as WebGLRenderer
  let builds = 0
  let camera = 'stairs'
  const log: string[] = []
  const job = { key: 'prints', run: async () => ({ count: 4 }) }
  const { section, prepareView, getScene } = stagedSection({
    network,
    job,
    renderer,
    shadows: true,
    key: (season: 'fall' | 'spring') => `${camera}/${season}`,
    async build({ count }, checkpoint) {
      builds++
      now += 3
      await checkpoint()
      return { prints: count }
    },
    *preview(gallery, season) {
      assert.ok(renderer.shadowMap.enabled)
      log.push(`${camera}/${season}/${gallery.prints}`)
      yield new Texture()
      log.push('finish')
    },
    release: (gallery) => log.push(`release ${gallery.prints}`),
  })
  assert.deepEqual(section.nearby?.(), [job])
  assert.equal(section.preload?.('fall', true), false)
  assert.equal(network.state(job.key), undefined)
  await network.need(job.key, job.run)
  assert.ok(section.preload?.('fall', false))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(builds, 1)
  assert.equal(getScene(), undefined)
  section.beginDecode?.()
  await section.prepare('fall')
  assert.equal(network.state(job.key), undefined)
  assert.deepEqual(section.jobs(), [])
  assert.equal(section.preload?.('fall', false), false)
  assert.ok(!section.ready('fall'))
  assert.deepEqual(log, [])
  assert.ok(section.preload?.('fall', true))
  assert.deepEqual(log, ['stairs/fall/4'])
  assert.ok(!renderer.shadowMap.enabled)
  await prepareView('fall')
  assert.ok(section.ready('fall'))
  assert.equal(section.preload?.('fall', true), false)
  assert.deepEqual(log, ['stairs/fall/4', 'finish'])

  camera = 'ramp'
  assert.ok(!section.ready('fall'))
  assert.ok(section.preload?.('fall', true))
  await prepareView('spring')
  assert.ok(!section.ready('fall'))
  assert.ok(section.ready('spring'))
  assert.deepEqual(log.slice(2), ['ramp/fall/4', 'ramp/spring/4', 'finish'])
  section.release?.()
  assert.ok(!section.ready('spring'))
  assert.equal(log.at(-1), 'release 4')
  assert.deepEqual(getScene(), { prints: 4 })
  await prepareView('spring')
  assert.deepEqual(log.slice(-2), ['ramp/spring/4', 'finish'])
  assert.equal(builds, 1)
})

test('a failed idle build keeps its download for a direct visit and waits to retry', async () => {
  const network = createNetwork()
  let downloads = 0
  let builds = 0
  const job = { key: 'atrium', run: async () => ++downloads }
  const { section, prepareView } = stagedSection({
    network,
    job,
    renderer: { shadowMap: { enabled: false } } as WebGLRenderer,
    key: (year) => year,
    async build() {
      if (++builds === 1) throw Error('incomplete')
      return {}
    },
    *preview() {
      yield new Texture()
    },
  })
  await network.need(job.key, job.run)
  assert.ok(section.preload?.('winter', true))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(section.preload?.('winter', true), false)
  assert.equal(network.state(job.key), 'done')
  await section.prepare('winter')
  await prepareView('winter')
  assert.ok(section.ready('winter'))
  assert.equal(downloads, 1)
  assert.equal(builds, 2)
})

test('a preview waiting on links lends its idle frame without losing its place', async () => {
  const renderer = { shadowMap: { enabled: false } } as WebGLRenderer
  const network = createNetwork()
  const job = { key: 'gallery', run: async () => 1 }
  let previews = 0
  let linking = true
  const { section } = stagedSection({
    network,
    job,
    renderer,
    key: (year: string) => year,
    build: async () => ({}),
    *preview() {
      previews++
      yield new Texture()
      while (linking) yield shadersPending
    },
  })
  await network.need(job.key, job.run)
  await section.prepare('fall')
  assert.ok(section.preload?.('fall', true))
  assert.equal(section.preload?.('fall', true), false)
  assert.equal(section.preload?.('fall', true), false)
  assert.ok(!section.ready('fall'))
  linking = false
  section.preload?.('fall', true)
  assert.ok(section.ready('fall'))
  assert.equal(previews, 1)
})

test('retiring a redrawable target preserves only a completed preview for its own key', async () => {
  let previews = 0
  let retired = 0
  const { section, prepareView } = stagedSection({
    network: createNetwork(),
    job: { key: 'pond', run: async () => ({}) },
    renderer: { shadowMap: { enabled: false } } as WebGLRenderer,
    key: (season: string) => season,
    build: async () => ({}),
    *preview() {
      previews++
      yield new Texture()
    },
    keepPreparedView: true,
    release() {
      retired++
    },
  })
  await section.prepare('winter')
  assert.ok(section.preload?.('winter', true))
  section.release!()
  assert.ok(!section.ready('winter'))
  await prepareView('winter')
  assert.equal(previews, 2)
  section.release!()
  assert.equal(retired, 2)
  assert.ok(section.ready('winter'))
  assert.ok(!section.ready('summer'))
  await prepareView('winter')
  assert.equal(previews, 2)
})

// A context that can be lost, with the program list Three replaces on restore.
function contextRenderer() {
  const context = { lost: false }
  const renderer = {
    shadowMap: { enabled: false },
    info: { programs: [] as unknown[] },
    getContext: () => ({ isContextLost: () => context.lost }),
  }
  return {
    context,
    renderer: renderer as unknown as WebGLRenderer,
    restore() {
      context.lost = false
      renderer.info.programs = []
    },
  }
}

test('an arcade prepares its other years beside its own preview and keeps both after release', async (t) => {
  t.mock.method(performance, 'now', () => 0)
  const { renderer } = contextRenderer()
  const log: string[] = []
  const loader = stagedSection({
    network: createNetwork(),
    job: { key: 'arcade', run: async () => ({}) },
    renderer,
    key: (year: string) => year,
    build: async () => ({ name: 'arcade' }),
    *preview(_, year) {
      assert.equal(renderer.shadowMap.enabled, false)
      log.push(`preview ${year}`)
      yield new Texture()
      log.push('previewed')
    },
    keepPreparedView: true,
    release: () => log.push('release'),
  })
  const { section, prepareView } = loader
  section.preloadWhileReleased = true
  prepareOtherYears(loader, {
    renderer,
    shadows: true,
    *steps({ name }) {
      assert.equal(renderer.shadowMap.enabled, true)
      log.push(`years ${name}`)
      yield new Texture()
      assert.equal(renderer.shadowMap.enabled, true)
      log.push('cabinets')
      yield new Texture()
      log.push('finished')
    },
  })
  assert.equal(section.prepareYears?.(), false, 'nothing to prepare before a visit')
  await section.prepare('1982')
  assert.ok(section.preload?.('1982', true))
  assert.ok(section.prepareYears?.())
  assert.equal(renderer.shadowMap.enabled, false)
  await prepareView('1982')
  assert.deepEqual(log.splice(0), ['preview 1982', 'years arcade', 'previewed'])

  // Leaving retires the targets. Neither the preview nor the paused years restart.
  section.release?.()
  assert.ok(section.ready('1982'))
  assert.equal(section.preload?.('1982', true), false)
  assert.ok(section.prepareYears?.())
  section.prepareYears?.()
  assert.deepEqual(log.splice(0), ['release', 'cabinets', 'finished'])
  for (let i = 0; i < 3; i++) assert.equal(section.prepareYears?.(), false)
  assert.ok(section.ready('1982'))
  assert.deepEqual(log, [])
})

test('other years start over for a rebuilt scene, replaced assets or a restored context', async (t) => {
  t.mock.method(performance, 'now', () => 0)
  const { renderer, context, restore } = contextRenderer()
  let quality = 'low'
  let builds = 0
  const log: string[] = []
  const loader = lazySection<Room, Year, { id: number }>(
    () => [],
    async () => ({ id: ++builds }),
    { dispose() {} }
  )
  const { section, load } = loader
  prepareOtherYears(loader, {
    renderer,
    key: () => quality,
    *steps({ id }) {
      log.push(`${id} ${quality}`)
      yield new Texture()
    },
  })
  function finish() {
    let slices = 0
    while (section.prepareYears?.()) assert.ok(++slices < 5)
    return log.splice(0)
  }
  await load()
  assert.deepEqual(finish(), ['1 low'])
  assert.deepEqual(finish(), [])
  quality = 'high'
  section.prepareYears?.()
  quality = 'low'
  assert.deepEqual(finish(), ['1 high', '1 low'], 'a replacement drops unfinished work')
  section.release?.()
  assert.equal(section.prepareYears?.(), false)
  await load()
  assert.deepEqual(finish(), ['2 low'])

  context.lost = true
  assert.deepEqual(finish(), [], 'finished work ignores the lost context')
  quality = 'high'
  assert.deepEqual(finish(), [], 'nothing starts without a context')
  restore()
  assert.deepEqual(finish(), ['2 high'])
})

test('a driver still linking another year lends the frame', async (t) => {
  t.mock.method(performance, 'now', () => 0)
  const { renderer } = contextRenderer()
  let linking = true
  const loader = lazySection(
    () => [],
    async () => ({})
  )
  await loader.load()
  prepareOtherYears(loader, {
    renderer,
    *steps() {
      yield
      while (linking) yield shadersPending
    },
  })
  const { section } = loader
  assert.equal(section.prepareYears?.(), true)
  assert.equal(section.prepareYears?.(), false)
  assert.equal(section.prepareYears?.(), false)
  linking = false
  section.prepareYears?.()
  assert.equal(section.prepareYears?.(), false)
})

test('a failed year warns once and retries after a rebuild, new assets or a restored context', async (t) => {
  t.mock.method(performance, 'now', () => 0)
  const warn = t.mock.method(console, 'warn', () => {})
  const { renderer, context, restore } = contextRenderer()
  let attempts = 0
  let quality = 'low'
  let loses = false
  const loader = lazySection<Room, Year, object>(
    () => [],
    async () => ({}),
    { dispose() {} }
  )
  await loader.load()
  prepareOtherYears(loader, {
    renderer,
    shadows: true,
    key: () => quality,
    *steps() {
      attempts++
      context.lost = loses
      yield
      throw Error('bad geometry')
    },
  })
  const section: MuseumSection = loader.section
  const builder = sceneBuilder(museum, { ...museumSections(), library: section })
  function visit() {
    const before = [attempts, warn.mock.callCount()]
    for (let i = 0; i < 4; i++) assert.equal(builder.prepareYears('maps'), false)
    assert.equal(renderer.shadowMap.enabled, false)
    return [attempts - before[0], warn.mock.callCount() - before[1]]
  }
  assert.deepEqual(visit(), [1, 1])
  assert.deepEqual(visit(), [0, 0])
  section.release?.()
  await loader.load()
  assert.deepEqual(visit(), [1, 1], 'a rebuilt scene')
  quality = 'high'
  assert.deepEqual(visit(), [1, 1], 'replaced assets')
  restore()
  assert.deepEqual(visit(), [1, 1], 'a restored context')

  quality = 'low'
  loses = true
  assert.deepEqual(visit(), [1, 0], 'a context lost mid-step is not a failure')
  loses = false
  restore()
  assert.deepEqual(visit(), [1, 1])
})

test('another registration adds its own pass and leaves the rest of the section alone', async () => {
  const { renderer } = contextRenderer()
  const log: string[] = []
  // A loader and its section may both be class instances.
  class Arcade {
    scene: object | undefined = {}
    label = 'cabinets'
    section = new ArcadeSection()
    getScene() {
      return this.scene
    }
  }
  class ArcadeSection {
    broken = true
    jobs = () => []
    ready = () => true
    async prepare() {}
    release() {}
    prepareYears() {
      if (this.broken) throw Error('no tokens')
      log.push('own')
      return false
    }
  }
  const loader = new Arcade()
  const { section } = loader
  const release = section.release
  function* steps(name: string) {
    log.push(name)
    yield new Texture()
  }
  prepareOtherYears(loader, { renderer, steps: () => steps('signs') })
  const options = { renderer, label: 'prizes', steps: () => steps(options.label) }
  prepareOtherYears(loader, options)
  assert.equal(section.release, release)
  // The section's own hook only gets a turn, and a chance to fail, at the end.
  assert.throws(() => {
    while (section.prepareYears());
  }, /no tokens/)
  assert.deepEqual(log.splice(0), ['prizes', 'signs'])
  section.broken = false
  assert.equal(section.prepareYears(), false)
  assert.deepEqual(log.splice(0), ['own'])

  // Each scene keeps its own pass.
  const first = loader.scene
  loader.scene = {}
  while (section.prepareYears());
  assert.deepEqual(
    log.splice(0).filter((name) => name !== 'own'),
    ['prizes', 'signs']
  )
  loader.scene = first
  assert.equal(section.prepareYears(), false)
  assert.deepEqual(log, ['own'])
})
