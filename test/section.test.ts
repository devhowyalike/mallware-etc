import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Texture, type WebGLRenderer } from 'three'
import { createNetwork } from '@/core'
import { shadersPending, stagedSection } from '@/three'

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
