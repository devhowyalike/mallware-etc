import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  constructionBudget,
  idleConstruction,
  lazySection,
  preparationQueue,
  retainSections,
  sceneBuilder,
  VisitTiming,
} from '@/core'
import {
  type MuseumSection,
  museum,
  museumSections,
  type Room,
  routes,
  type Year,
} from './museum.ts'

test('timings exclude fades and asset work already finished when the cover became opaque', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const sample = new VisitTiming('atrium', '1975', false)
  sample.phase('asset')
  now = 540
  sample.phase('covered')
  now += 30
  sample.phase('built')
  const start = sample.start()
  now += 20
  sample.record('texture', start)
  now += 10
  sample.phase('reveal')
  now += 540
  assert.match(sample.summary(), /Covered +60 ms/)
  assert.match(sample.summary(), /Assets +0 ms/)
  assert.match(sample.summary(), /Texture CPU +20 ms/)
  assert.equal(sample.start(), undefined)
})

test('visit diagnostics merge parallel spans, clip at cover and ignore unrelated work', (t) => {
  let now = 50
  t.mock.method(performance, 'now', () => now)
  const sample = new VisitTiming('atrium', '1999', false, {
    section: 'interior',
    stage: 'idle',
    jobs: ['a', 'b'],
    done: 1,
  })
  sample.phase('covered')
  now = 80
  sample.interval('b', 'fetch', 65)
  now = 90
  sample.interval('a', 'fetch', 10)
  sample.interval('other', 'decode', 40)
  sample.interval('b', 'decode', 82)
  sample.interval('interior', 'geometry', 85)
  sample.record('buffer', 87)
  sample.phase('reveal')
  const report = sample.summary()
  assert.match(report, /Jobs ready +50% \(1\/2\)/)
  assert.match(report, /Fetch +40 ms/)
  assert.match(report, /Decode +8 ms/)
  assert.match(report, /Geometry +5 ms/)
  assert.match(report, /Buffer CPU +3 ms/)
})

test('a fourth section evicts the oldest eligible visit without promoting hints', () => {
  const released: string[] = []
  let resident: string[] = []
  function visit(id: string, nearby: string[] = []) {
    resident = retainSections(resident, [id], nearby, (old) => released.push(old))
  }
  visit('a')
  visit('b')
  visit('c')
  visit('a', ['b'])
  visit('d')
  assert.deepEqual(released, ['b'])
  visit('d', ['c', 'e'])
  assert.deepEqual(released, ['b', 'a'])
  visit('f')
  assert.deepEqual(released, ['b', 'a', 'e'])
  assert.deepEqual(resident, ['f', 'd', 'c'])
})

test('idle work visits distinct local years in order and only the first can use the GPU', () => {
  const seen: [Year, boolean][] = []
  const sections = museumSections()
  sections.library.preload = (year, gpu) => {
    seen.push([year, gpu])
    return false
  }
  const builder = sceneBuilder(museum, sections)
  builder.preload('maps', { years: ['1950', '1920', '1980'], gpu: true })
  assert.deepEqual(seen.splice(0), [
    ['1920', true],
    ['1980', false],
  ])
  builder.preload('books', { years: 'all', selected: '1980' })
  assert.deepEqual(seen, [
    ['1980', false],
    ['1920', false],
  ])
})

test('a broken hook for other years stays in place and warns once per section', (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  let calls = 0
  class Hall {
    jobs = () => []
    ready = () => true
    async prepare() {}
    prepareYears(): boolean {
      calls++
      throw Error(`missing ${this.constructor.name}`)
    }
  }
  const frozen: MuseumSection = Object.freeze({
    ...museumSections().grounds,
    prepareYears() {
      throw Error('missing hedge')
    },
  })
  const sections = { ...museumSections(), library: new Hall(), tower: new Hall(), grounds: frozen }
  const builder = sceneBuilder(museum, sections)
  function warnings() {
    const before = warn.mock.callCount()
    for (const id of ['maps', 'books', 'dome', 'garden', 'lobby'] as const)
      assert.equal(builder.prepareYears(id), false)
    return warn.mock.callCount() - before
  }
  assert.equal(warnings(), 3)
  assert.equal(warnings(), 0)
  assert.equal(calls, 6)
  sections.library.prepareYears = () => {
    throw Error('a different hook')
  }
  assert.equal(warnings(), 1)
  sections.library.prepareYears = () => true
  assert.ok(builder.prepareYears('maps'))
})

test('arrival joins a speculative build and rechecks the destination detail after construction', async () => {
  const gate = Promise.withResolvers<object>()
  let builds = 0
  const { section, load } = lazySection<Room, Year, object>(
    () => [],
    () => {
      builds++
      return gate.promise
    }
  )
  const seen: Year[] = []
  section.preload = (year) => {
    seen.push(year)
    void load()
    return true
  }
  let details = 0
  section.extra = (id) =>
    id === 'maps' && !details
      ? async () => {
          details++
        }
      : undefined
  const builder = sceneBuilder(museum, {
    ...museumSections(),
    library: section,
  })
  assert.ok(builder.preload('books', { years: ['1920', '1980'] }))
  const visit = builder.prepare('books', '1980')
  gate.resolve({})
  await visit
  assert.deepEqual(seen, ['1920'])
  assert.ok(builder.inspect('books', '1980').ready)
  assert.ok(!builder.inspect('maps', '1980').ready)
  await builder.prepare('maps', '1980')
  await builder.prepare('maps', '1980')
  assert.ok(builder.inspect('maps', '1980').ready)
  assert.equal(details, 1)
  assert.equal(builds, 1)
})

test('a failed idle build waits for an explicit visit before retrying', async () => {
  let resident = false
  let builds = 0
  const { section, load } = lazySection(
    () => [],
    async () => {
      if (++builds === 1) throw Error('bad texture')
      return {}
    }
  )
  const builder = sceneBuilder(museum, {
    ...museumSections(),
    library: section,
  })
  const idle = idleConstruction(constructionBudget(), () => resident, load)
  assert.equal(idle(), false)
  assert.equal(builds, 0)
  resident = true
  assert.ok(idle())
  await assert.rejects(load(), /bad texture/)
  assert.equal(builder.inspect('maps', '1920').ready, false)
  assert.equal(idle(), false)
  await builder.prepare('maps', '1920')
  assert.equal(builds, 2)
  assert.ok(builder.inspect('maps', '1920').ready)
})

test('nearby work takes two distinct inactive sections and gives a selected room priority', () => {
  const log: Room[] = []
  const queue = preparationQueue(museum, routes, museumSections(), (room, request) => {
    assert.deepEqual(request, { years: ['1950'], gpu: true })
    log.push(room)
    return room === 'maps'
  })
  assert.equal(queue.advance(), false)
  assert.deepEqual(queue.select('welcome', '1950'), ['lobby', 'maps'])
  assert.equal(queue.select('welcome', '1950'), undefined)
  queue.invalidate()
  assert.deepEqual(queue.select('welcome', '1950'), ['lobby', 'maps'])
  assert.ok(queue.advance())
  assert.deepEqual(log.splice(0), ['lobby', 'maps'])
  assert.deepEqual(queue.select('lobby', '1950'), ['maps', 'garden'])
  assert.ok(queue.advance())
  assert.deepEqual(log.splice(0), ['maps'])
  assert.deepEqual(queue.select('lobby', '1950', 'dome'), ['dome', 'maps'])
  assert.deepEqual(queue.select('lobby', '1950', 'books'), ['books', 'garden'])
  assert.deepEqual(queue.select('books', '1950'), [])
  assert.deepEqual(queue.select('books', '1980'), [])
  assert.equal(queue.advance(), false)
})

test('an opening scene stays resident on welcome and rebuilds once after eviction', async () => {
  const retired: number[] = []
  let builds = 0
  const desk = lazySection(
    () => [{ key: 'ticket', run: async () => ({}) }],
    async () => ({ id: ++builds }),
    {
      dispose: (scene) => retired.push(scene.id),
    }
  )
  desk.section.opening = true
  const queue = preparationQueue(
    museum,
    routes,
    {
      ...museumSections(),
      foyer: desk.section,
    },
    () => false
  )
  await desk.section.prepare('1920')
  queue.arrived('lobby')
  assert.deepEqual(queue.select('welcome', '1920', 'lobby'), ['maps', 'dome'])
  queue.arrived('maps')
  queue.arrived('dome')
  assert.deepEqual(retired, [])
  queue.arrived('garden')
  queue.arrived('books')
  assert.deepEqual(retired, [1])
  assert.equal(desk.getScene(), undefined)
  assert.equal(desk.section.jobs().length, 1)
  await Promise.all([desk.section.prepare('1920'), desk.section.prepare('1980')])
  assert.equal(desk.getScene()?.id, 2)
})

test('the section limit protects active scenes and restricts preparation independently of downloads', () => {
  const sections = museumSections()
  const prepared: Room[] = []
  let limit = 2
  const queue = preparationQueue(
    museum,
    routes,
    sections,
    (id) => {
      prepared.push(id)
      return false
    },
    () => limit
  )
  assert.deepEqual(queue.select('lobby', '1920', 'garden'), ['garden', 'maps'])
  queue.advance()
  assert.deepEqual(prepared, ['garden'])
  limit = 1
  queue.arrived('maps')
  queue.advance()
  assert.deepEqual(queue.retained, ['library'])
  assert.deepEqual(prepared, ['garden'])
  limit = 0
  assert.throws(() => queue.select('maps', '1920'), RangeError)
})

test('a cold section can offer independent work without bringing back its private cache', () => {
  const sections = museumSections()
  sections.library.preloadWhileReleased = true
  const warmed: Room[] = []
  const released: string[] = []
  sections.library.release = () => released.push('library')
  const queue = preparationQueue(
    museum,
    routes,
    sections,
    (room) => {
      warmed.push(room)
      return false
    },
    () => 1
  )
  queue.arrived('books')
  queue.arrived('lobby')
  queue.select('lobby', '1920', 'garden')
  queue.advance()
  assert.deepEqual(queue.retained, ['foyer'])
  assert.deepEqual(released, ['library'])
  assert.deepEqual(warmed, ['maps'])
})
