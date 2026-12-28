import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCalendar, createNetwork, createWalkthroughSession, definePlace } from '@/core'
import { museum, museumSections, routes } from './museum.ts'

test('local idle work gets first choice and only still frames can prepare neighbors', (t) => {
  t.mock.method(performance, 'now', () => 1)
  const connection = { saveData: false }
  const network = createNetwork({ connection: () => connection })
  const sections = museumSections()
  const events: string[] = []
  let moving = true
  let remaining = 3
  sections.library.preload = () => {
    events.push('library')
    return true
  }
  const session = createWalkthroughSession({
    place: museum,
    sections,
    routes,
    network,
    frame() {},
    idle: {
      eligible: () => !moving,
      prepare(download, revealing) {
        events.push(`${revealing ? 'reveal' : 'local'} ${download}`)
        return remaining-- > 0
      },
    },
  })
  session.idle('1920', 'lobby')
  moving = false
  network.beginVisit()
  session.idle('1920', 'lobby')
  network.endVisit()
  assert.deepEqual(events, [])
  session.idle('1920', 'lobby')
  assert.deepEqual(events, ['local true'])
  events.length = 0
  session.idle('1920', 'lobby', true)
  assert.deepEqual(events, ['reveal true', 'reveal true', 'reveal true'])
  events.length = 0
  session.idle('1920', 'lobby')
  assert.deepEqual(events, ['local true', 'library'])
  events.length = 0
  connection.saveData = true
  session.idle('1920', 'lobby')
  session.dispose()
  session.idle('1920', 'lobby')
  assert.deepEqual(events, ['local false'])
})

test('approach suggestions refresh on pose or year changes and withdraw during entry', (t) => {
  const network = createNetwork({ limits: { likely: 0, approach: 0, idle: 0 } })
  const sections = museumSections()
  sections.library.jobs = () => [{ key: 'books', run: async () => true }]
  const approaching = t.mock.fn(() => ['maps'] as const)
  const session = createWalkthroughSession({
    place: museum,
    sections,
    network,
    approaching,
    frame() {},
  })
  session.approach('1920', false)
  session.approach('1920', false)
  assert.equal(approaching.mock.callCount(), 1)
  assert.deepEqual(network.queued(), [{ key: 'books', priority: 'approach' }])
  session.approach('1920', true)
  session.approach('1980', false)
  assert.equal(approaching.mock.callCount(), 3)
  session.approach('1980', false, true)
  assert.deepEqual(network.queued(), [])
  session.approach('1980', false, false)
  assert.equal(approaching.mock.callCount(), 4)
  assert.equal(network.queued().length, 1)
  session.dispose()
})

test('a cached arrival started by input holds that same frame and any pending resize', () => {
  const events: string[] = []
  let placing = false
  const session = createWalkthroughSession({
    place: museum,
    network: createNetwork(),
    sections: museumSections(),
    hold: () => placing,
    update() {
      events.push('input')
      if (events.length === 1) {
        placing = true
        session.resize()
      }
    },
    resize: () => events.push('resize'),
    frame: () => events.push('draw'),
  })
  session.start(0)
  session.start(16)
  assert.deepEqual(events, ['input'])
  placing = false
  session.start(32)
  assert.deepEqual(events, ['input', 'input', 'resize', 'draw'])
  session.dispose()
})

test('arrivals hold input and drawing while layout changes keep controls live', async () => {
  const events: string[] = []
  let arriving = false
  let width = 300
  const session = createWalkthroughSession({
    place: museum,
    network: createNetwork(),
    sections: museumSections(),
    hold: () => arriving,
    resize: () => events.push(`resize ${width}`),
    update: (seconds) => events.push(`input ${seconds}`),
    maxDeltaSeconds: 0.05,
    frame: (_, seconds, ms) => events.push(`draw ${seconds} ${ms}`),
    redraw: () => events.push('redraw'),
  })
  session.start(0)
  arriving = true
  session.start(500)
  session.resize()
  session.start(900)
  assert.deepEqual(events, ['input 0', 'draw 0 0'])
  events.length = 0
  arriving = false
  const gate = Promise.withResolvers<void>()
  const switching = session.layout.change({ apply() {}, prepare: () => gate.promise })
  session.start(920)
  session.resize()
  width = 800
  session.resize()
  session.start(940)
  assert.deepEqual(events, ['input 0.02', 'input 0.02'])
  events.length = 0
  gate.resolve()
  await switching
  session.start(1040)
  session.start(1056)
  assert.deepEqual(events, [
    'redraw',
    'input 0.05',
    'resize 800',
    'draw 0.05 100',
    'input 0.016',
    'draw 0.016 16',
  ])
  events.length = 0
  session.resize()
  session.dispose()
  session.resize()
  session.start(1100)
  assert.deepEqual(events, ['resize 800', 'redraw'])
})

test('a custom frame uses the same travel lifecycle and releases queued work on disposal', () => {
  const place = definePlace({
    calendar: createCalendar(['2001']),
    start: 'studio',
    locations: { studio: { label: 'Studio', section: 'room', years: ['2001'] } },
  })
  const frames: number[] = []
  const session = createWalkthroughSession({
    place,
    network: createNetwork(),
    sections: { room: { jobs: () => [], ready: () => true, async prepare() {} } },
    frame: (now) => frames.push(now),
  })
  session.start(10)
  assert.equal(session.travel.state.current, 'studio')
  session.dispose()
  session.start(20)
  assert.deepEqual(frames, [10])
  assert.ok(session.signal.aborted)
})
