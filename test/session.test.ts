import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCalendar, createNetwork, createWalkthroughSession, definePlace } from '@/core'
import { museum, museumSections } from './museum.ts'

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
