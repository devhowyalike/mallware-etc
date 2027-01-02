import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { type Connection, createNetwork, createTravel, lazySection, SupersededVisit } from '@/core'
import {
  type MuseumSection,
  museum,
  museumSections,
  type Room,
  routes,
  type Year,
} from './museum.ts'

const travelAgent = createTravel(museum)

function visitMuseum(gate?: Promise<void>) {
  const network = createNetwork()
  const sections = museumSections()
  const log: string[] = []
  const file = (key: string) => ({
    key,
    run: async () => {
      log.push(key)
    },
  })
  sections.foyer.ready = () => true
  sections.library = lazySection(
    () => [file('shelves')],
    async () => {
      await gate
      log.push('build library')
      return {}
    }
  ).section
  sections.tower = lazySection(
    () => [file('lens')],
    async () => {
      log.push('build tower')
      return {}
    }
  ).section
  const agent = travelAgent({ network, sections })
  return { agent, network, sections, log }
}

test('only a committed visit starts decoding and progress grows until arrival', async () => {
  const gate = Promise.withResolvers<void>()
  const { agent, network, sections, log } = visitMuseum(gate.promise)
  let decodes = 0
  sections.library.beginDecode = () => {
    assert.ok(network.visiting)
    decodes++
  }
  agent.consider('plan', ['books'], '1920', 'likely')
  await setImmediate()
  assert.equal(decodes, 0)
  const progress: number[] = []
  agent.subscribe((state) => {
    if (state.progress !== undefined) progress.push(state.progress)
  })
  const work = agent.plan('books', '1920')!
  assert.equal(decodes, 1)
  assert.deepEqual(log, ['shelves'])
  const pending = work()
  assert.equal(agent.state.pending, 'books')
  assert.ok(agent.state.loading)
  await setImmediate()
  assert.deepEqual(log, ['shelves'])
  gate.resolve()
  await pending
  agent.arrived('books')
  assert.deepEqual(progress, [0, 0.5, 1])
  assert.deepEqual(agent.state, {
    current: 'books',
    pending: undefined,
    loading: false,
    progress: undefined,
    failed: undefined,
  })
  assert.equal(agent.plan('maps', '1980'), undefined)
  assert.equal(agent.plan('lobby', '1980'), undefined)
  assert.equal(decodes, 1)
  await agent.plan('dome', '1950')!()
  assert.deepEqual(log, ['shelves', 'build library', 'lens', 'build tower'])
})

test('a failed visit reports once, stays in place and retries without a second download', async () => {
  const { agent, sections, log } = visitMuseum()
  const failures: Room[] = []
  agent.subscribe(({ failed }) => {
    if (failed) failures.push(failed)
  })
  const prepare = sections.library.prepare
  sections.library.prepare = async () => {
    throw Error('offline')
  }
  await assert.rejects(agent.plan('maps', '1980')!(), /offline/)
  agent.fail('maps')
  assert.deepEqual(failures, ['maps'])
  assert.equal(agent.state.current, 'lobby')
  assert.equal(agent.state.failed, 'maps')
  assert.ok(!agent.state.loading)
  sections.library.prepare = prepare
  await agent.plan('maps', '1980')!()
  assert.equal(agent.state.failed, undefined)
  assert.deepEqual(log, ['shelves', 'build library'])
  agent.fail('maps')
  agent.arrived('lobby')
  assert.equal(agent.state.failed, undefined)
})

test('only the latest room can finish a shared build', async () => {
  const gate = Promise.withResolvers<void>()
  const { agent, log, sections } = visitMuseum(gate.promise)
  sections.library.extra = (id) => async () => {
    log.push(`detail ${id}`)
  }
  const older = agent.plan('maps', '1980')!()
  const newer = agent.plan('books', '1980')!()
  gate.resolve()
  await assert.rejects(older, SupersededVisit)
  await newer
  assert.equal(agent.state.pending, 'books')
  assert.deepEqual(log, ['shelves', 'build library', 'detail books'])
})

test('a cached destination cancels pending configuration and releases the network', async () => {
  const gate = Promise.withResolvers<object>()
  const { agent, sections, network } = visitMuseum()
  const applied: Year[] = []
  sections.library = lazySection<Room, Year, object>(
    () => [],
    () => gate.promise,
    {
      apply(_, year) {
        applied.push(year)
      },
    }
  ).section
  const old = agent.plan('books', '1980')!()
  assert.equal(agent.plan('lobby', '1980'), undefined)
  assert.equal(network.visiting, false)
  gate.resolve({})
  await assert.rejects(old, SupersededVisit)
  assert.deepEqual(applied, [])
})

test('a visit starts section and detail downloads immediately and builds details last', async () => {
  const { agent, sections, log } = visitMuseum()
  const library = sections.library
  library.detailJobs = () => [
    {
      key: 'scan',
      run: async () => {
        log.push('scan')
      },
    },
  ]
  library.extra = (_, year) =>
    year === '1980' && !log.includes('display')
      ? async () => {
          log.push('display')
        }
      : undefined
  const work = agent.plan('maps', '1980')!
  assert.deepEqual(log, ['shelves', 'scan'])
  await work()
  assert.deepEqual(log, ['shelves', 'scan', 'build library', 'display'])
  assert.equal(agent.plan('maps', '1980'), undefined)
})

test('a new year can add details to a ready section without repeating its build', async () => {
  const { agent, sections, log } = visitMuseum()
  sections.library.extra = (id, year) =>
    id === 'maps' && year === '1980' && !log.includes('overlay')
      ? async () => {
          log.push('overlay')
        }
      : undefined
  await agent.plan('maps', '1920')!()
  agent.arrived('maps')
  assert.deepEqual(log, ['shelves', 'build library'])
  assert.equal(agent.plan('books', '1980'), undefined)
  await agent.plan('maps', '1980')!()
  assert.equal(agent.plan('maps', '1980'), undefined)
  assert.deepEqual(log, ['shelves', 'build library', 'overlay'])
})

test('a superseded trip neither prepares details nor reports its failure', async () => {
  const gate = Promise.withResolvers<void>()
  const { agent, sections } = visitMuseum(gate.promise)
  let prepared = false
  sections.library.extra = () => async () => {
    prepared = true
  }
  const older = agent.plan('maps', '1980')!()
  const newer = agent.plan('dome', '1950')!
  gate.reject(Error('offline'))
  await assert.rejects(older, SupersededVisit)
  assert.equal(agent.state.failed, undefined)
  assert.equal(agent.state.pending, 'dome')
  assert.equal(prepared, false)
  await newer()
  agent.arrived('dome')
})

test('a replacement closes an unstarted plan without admitting queued work between visits', async () => {
  const { agent, network, log } = visitMuseum()
  const abandoned = agent.plan('books', '1980')!
  network.hint('hint', async () => log.push('hint'), 'likely', 'plan')
  const next = agent.plan('dome', '1980')!
  assert.deepEqual(log, ['shelves', 'lens'])
  await next()
  agent.arrived('dome')
  assert.deepEqual(log, ['shelves', 'lens', 'build tower', 'hint'])
  assert.equal(network.visiting, false)
  await assert.rejects(abandoned(), SupersededVisit)
  assert.equal(agent.state.current, 'dome')
  network.hint('later', async () => log.push('later'), 'likely', 'plan')
  assert.equal(log.at(-1), 'later')
})

test('hints follow the selected year and fetch only what the shared section still needs', async () => {
  const { agent, sections, log } = visitMuseum()
  sections.library.detailJobs = (id, year) =>
    id === 'maps' && year === '1980' ? [{ key: 'scan', run: async () => log.push('scan') }] : []
  agent.consider('approach', ['maps'], '1920', 'approach')
  agent.consider('approach', ['maps'], '1920', 'approach')
  await setImmediate()
  assert.deepEqual(log, ['shelves'])
  agent.consider('approach', ['maps'], '1980', 'approach')
  await setImmediate()
  assert.deepEqual(log, ['shelves', 'scan'])
  await agent.plan('books', '1980')!()
  assert.deepEqual(log, ['shelves', 'scan', 'build library'])
  agent.consider('plan', ['books', 'dome'], '1980', 'likely')
  await setImmediate()
  assert.deepEqual(log, ['shelves', 'scan', 'build library', 'lens'])
})

test('a deferred module skips approach but starts on preview or entry', async () => {
  for (const preview of [false, true]) {
    const { agent, sections, log } = visitMuseum()
    const jobs = sections.library.jobs
    sections.library.jobs = () => [
      { key: 'code', skipApproach: true, run: async () => log.push('import') },
      ...jobs(),
    ]
    agent.consider('approach', ['books'], '1920', 'approach')
    await setImmediate()
    assert.deepEqual(log, ['shelves'])
    if (preview) {
      agent.consider('plan', ['books'], '1920', 'likely')
      await setImmediate()
      assert.deepEqual(log, ['shelves', 'import'])
    }
    await agent.plan('books', '1920')!()
    assert.deepEqual(log, ['shelves', 'import', 'build library'])
  }
})

test('idle preparation follows connection changes and pauses for an active visit', async () => {
  const link = { downlink: 10, saveData: false }
  const network = createNetwork({ connection: () => link })
  const sections = museumSections()
  const log: boolean[] = []
  for (const section of Object.values(sections)) {
    section.preload = (_, gpu) => {
      log.push(gpu)
      return true
    }
  }
  const agent = travelAgent({ network, routes, sections })
  const idle = () => agent.idle('1980', 'lobby')
  assert.ok(agent.idle('1980', 'welcome'))
  link.saveData = true
  assert.ok(!idle())
  link.saveData = false
  link.downlink = 1
  agent.connectionChanged()
  assert.ok(!idle())
  link.downlink = 10
  agent.connectionChanged()
  const visit = agent.plan('maps', '1920')!
  assert.ok(!idle())
  await visit()
  agent.arrived('maps')
  assert.ok(agent.idle('1980', 'maps'))
  assert.deepEqual(log, [true, true])
})

test('background downloads pause on slow connections and yield to a visit without UI updates', async () => {
  const log: string[] = []
  const connection: Connection = { downlink: 1 }
  const network = createNetwork({ connection: () => connection })
  const slow = Promise.withResolvers<void>()
  const agent = travelAgent({
    network,
    sections: {
      ...museumSections(),
      tower: {
        jobs: () => [{ key: 'lens', run: async () => log.push('lens') }],
        ready: () => false,
        async prepare() {
          log.push('tower')
        },
      },
    },
    backgroundJobs: () => [
      {
        key: 'first',
        run: async () => {
          log.push('first')
          await slow.promise
        },
      },
      { key: 'second', run: async () => log.push('second') },
    ],
  })
  let updates = 0
  agent.subscribe(() => updates++)
  agent.startBackground()
  assert.deepEqual(log, [])
  delete connection.downlink
  connection.effectiveType = '3g'
  agent.connectionChanged()
  assert.deepEqual(log, [])
  // Chrome's Slow 4G preset reports 3G with a downlink above the idle threshold.
  connection.downlink = 1.5
  agent.connectionChanged()
  assert.deepEqual(log, ['first'])
  assert.equal(network.state('second'), 'queued')
  connection.saveData = true
  agent.connectionChanged()
  assert.equal(network.state('second'), undefined)
  connection.saveData = false
  agent.connectionChanged()
  assert.equal(updates, 1, 'only the initial subscription snapshot')
  const visit = agent.plan('dome', '1950')!
  slow.resolve()
  await setImmediate()
  assert.deepEqual(log, ['first', 'lens'])
  await visit()
  await setImmediate()
  assert.deepEqual(log, ['first', 'lens', 'tower', 'second'])
})

test('entry tracks downloads, construction, uploads and activation without rebuilding', async () => {
  const network = createNetwork()
  const jobs = ['wall', 'sign'].map((key) => ({ key, run: async () => key }))
  const { section, load } = lazySection(
    () => jobs,
    async () => ({}),
    { nearby: true }
  )
  let uploaded = false
  let active = false
  section.viewReady = () => uploaded
  section.release = () => {
    uploaded = false
  }
  const agent = travelAgent({
    network,
    routes,
    sections: { ...museumSections(), foyer: section },
    isActive: () => active,
  })
  const entry = () => agent.entry('lobby', '1980')
  assert.equal(entry().stage, 'idle')
  await network.need('wall', jobs[0].run)
  assert.equal(entry().done, 1)
  await network.need('sign', jobs[1].run)
  assert.equal(entry().stage, 'downloaded')
  await load()
  assert.equal(entry().stage, 'built')
  uploaded = true
  assert.equal(entry().stage, 'prepared')
  active = true
  agent.arrived('lobby')
  assert.equal(entry().stage, 'active')
  active = false
  agent.arrived('maps')
  agent.idle('1980', 'maps')
  assert.equal(entry().stage, 'prepared')
  assert.deepEqual(section.nearby?.(), [])
})

test('a diagnostic snapshot reads readiness, detail and jobs once without starting work', () => {
  const reads: string[] = []
  const section: MuseumSection = {
    ready() {
      reads.push('ready')
      return false
    },
    extra() {
      reads.push('detail')
      return undefined
    },
    jobs() {
      reads.push('jobs')
      return [{ key: 'asset', run: async () => assert.fail() }]
    },
    prepare: async () => assert.fail(),
  }
  const travel = travelAgent({
    network: createNetwork(),
    sections: { ...museumSections(), library: section },
  })
  assert.deepEqual(travel.entry('books', '1950'), {
    section: 'library',
    stage: 'idle',
    jobs: ['asset'],
    done: 0,
  })
  assert.deepEqual(reads.sort(), ['detail', 'jobs', 'ready'])
})

test('unfinished years here never delay hints, and need neither routes nor downloads', () => {
  const connection = { saveData: false }
  const network = createNetwork({
    connection: () => connection,
    limits: { likely: 0, approach: 0, idle: 0 },
  })
  const sections = museumSections()
  let working = true
  let warmed = 0
  sections.foyer.prepareYears = () => working
  sections.library.nearby = () => [{ key: 'books', run: async () => true }]
  sections.library.preload = () => {
    warmed++
    return true
  }
  const travel = createTravel(museum)({ network, sections, routes })
  assert.ok(travel.idle('1920', 'lobby'))
  assert.deepEqual(network.queued(), [{ key: 'books', priority: 'idle' }])
  assert.equal(warmed, 0)
  working = false
  assert.ok(travel.idle('1920', 'lobby'))
  assert.equal(warmed, 1)
  travel.dispose()

  working = true
  connection.saveData = true
  const metered = createTravel(museum)({ network, sections, routes })
  assert.ok(metered.idle('1920', 'lobby'))
  assert.deepEqual(network.queued(), [])
  working = false
  assert.equal(metered.idle('1920', 'lobby'), false)
  working = true
  connection.saveData = false
  assert.ok(createTravel(museum)({ network, sections }).idle('1920', 'lobby'))
  assert.deepEqual(network.queued(), [])
  assert.equal(warmed, 1)
})

test('a visit retires cold sections only after placement and leaves download hints available', async () => {
  const network = createNetwork({ connection: () => ({ downlink: 10 }) })
  const sections = museumSections()
  sections.foyer.opening = true
  const released: string[] = []
  const warmed: string[] = []
  for (const [id, section] of Object.entries(sections)) {
    section.release = () => released.push(id)
    section.preload = () => {
      warmed.push(id)
      return false
    }
  }
  const agent = travelAgent({
    network,
    routes,
    sections,
    retentionLimit: (_, visited) => (visited ? 1 : 2),
  })
  agent.idle('1920', 'welcome')
  assert.deepEqual(warmed, ['library'])
  assert.deepEqual(agent.retainedSections, ['foyer', 'library'])
  await agent.plan('garden', '1920')!()
  agent.idle('1920', 'garden')
  assert.deepEqual(released, [])
  agent.fail('garden')
  assert.deepEqual(released, [])
  const stale = agent.plan('maps', '1920')!
  const visit = agent.plan('dome', '1950')!
  await assert.rejects(stale, SupersededVisit)
  await visit()
  assert.deepEqual(released, [])
  agent.arrived('dome')
  assert.deepEqual(released, ['foyer', 'library'])
  agent.consider('plan', ['books'], '1920', 'likely')
  agent.idle('1950', 'dome')
  assert.deepEqual(agent.retainedSections, ['tower'])
  assert.deepEqual(warmed, ['library'])
  agent.opening()
  agent.idle('1920', 'welcome')
  assert.deepEqual(released, ['foyer', 'library', 'tower'])
  assert.deepEqual(agent.retainedSections, ['foyer'])
  assert.deepEqual(warmed, ['library'])
})

test('direct arrivals and opening returns release even when idle work is disabled', () => {
  const sections = museumSections()
  const released: string[] = []
  sections.foyer.opening = true
  sections.foyer.release = () => released.push('foyer')
  sections.tower.release = () => released.push('tower')
  const agent = travelAgent({
    sections,
    routes,
    network: createNetwork({ connection: () => ({ saveData: true }) }),
    retentionLimit: () => 1,
  })
  agent.arrived('dome')
  agent.arrived('dome')
  agent.opening()
  agent.opening()
  assert.deepEqual(released, ['foyer', 'tower'])
})

test('a cached trip holds the current selection until placement', () => {
  const sections = museumSections()
  sections.foyer.opening = true
  sections.library.ready = () => true
  const agent = travelAgent({ sections, network: createNetwork(), routes, retentionLimit: () => 1 })
  assert.equal(agent.plan('books', '1920'), undefined)
  agent.idle('1920', 'books')
  assert.deepEqual(agent.retainedSections, ['foyer'])
  agent.arrived('books')
  assert.deepEqual(agent.retainedSections, ['library'])
})

test('without a retention policy a cached plan preserves legacy idle work', () => {
  const sections = museumSections()
  sections.library.ready = () => true
  sections.library.preload = () => true
  const agent = travelAgent({ sections, network: createNetwork(), routes })
  assert.equal(agent.plan('books', '1920'), undefined)
  assert.ok(agent.idle('1920', 'lobby'))
})
