import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCalendar, createNetwork, createWalkthroughSession, definePlace } from '@/core'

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
