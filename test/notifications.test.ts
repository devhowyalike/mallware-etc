import assert from 'node:assert/strict'
import { type TestContext, test } from 'node:test'
import { createNotifications } from '@/core/notifications.js'

type Item = { kind: 'guide' | 'art' | 'tour'; key: string }

function gallery(t: TestContext, accepted?: () => void) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let locked = false
  let checks = 0
  let changes = 0
  const chosen: Item[] = []
  const notices = createNotifications<Item>(
    {
      duration: 6000,
      priority: ['guide', 'art', 'tour'],
      onAccept(item) {
        chosen.push(item)
        accepted?.()
      },
    },
    { read() {}, changed: () => changes++ }
  )
  const guide = notices.source<string>('guide', {
    dwell: 100,
    describe: (key) => ({ kind: 'guide', key }),
  })
  const art = notices.source<string>('art', {
    dwell: 200,
    switch: 300,
    describe: (key) => ({ kind: 'art', key }),
  })
  const tour = notices.context<string>('tour', {
    cooldown: 15000,
    locked: () => {
      checks++
      return locked
    },
    describe: (id, variant) => ({ kind: 'tour', key: `${id}-${variant}` }),
  })
  const visit = (
    id: string,
    options: { variant?: string; enabled?: boolean; eligible?: boolean } = {}
  ) =>
    tour.visit(id, {
      context: id === 'print' || id === 'vase' ? 'hall' : id,
      delay: id === 'print' ? 8000 : 20000,
      variant: 'day',
      ...options,
    })
  const key = () => notices.active?.key
  const keys = () => notices.entries.map((item) => item.key)
  return {
    notices,
    tour,
    guide,
    art,
    chosen,
    visit,
    key,
    keys,
    advance: notices.advance,
    lock: (value: boolean) => {
      locked = value
    },
    stats: () => ({ checks, changes }),
  }
}

test('accept finishes navigation before promoting a held suggestion', (t) => {
  const { notices, guide, art, keys, key } = gallery(t, () => {
    notices.suspended = true
  })
  art.update('print')
  t.mock.timers.tick(200)
  notices.hold(true)
  guide.update('catalog')
  t.mock.timers.tick(100)
  notices.accept()
  assert.deepEqual(keys(), ['print'])
  assert.equal(notices.restorableCount, 1)
  notices.suspended = false
  assert.equal(key(), 'catalog')
})

test('a view change drops the old context before recording any queued offer', (t) => {
  const { art, guide, notices, visit, advance, keys, key, stats } = gallery(t)
  art.update('print')
  t.mock.timers.tick(200)
  visit('vase')
  advance(20000)
  const before = stats().changes
  notices.batch(() => {
    art.reset()
    guide.reset()
    visit('vase', { variant: 'night' })
  })
  assert.equal(stats().changes, before + 1)
  assert.deepEqual(keys(), ['print'])
  assert.equal(notices.restorableCount, 1)
  visit('print', { variant: 'night' })
  advance(8000)
  assert.equal(key(), undefined)
})

test('only active exploration counts, unchanged frames do not publish, and lock is checked only when ready', (t) => {
  const { notices, visit, tour, key, advance, lock, stats } = gallery(t)
  assert.equal(tour.pending, false)
  visit('vase')
  assert.equal(tour.pending, true)
  const before = stats()
  for (let i = 0; i < 19; i++) {
    visit('vase')
    advance(1000)
  }
  assert.deepEqual(stats(), before)
  notices.pause(true)
  advance(30000)
  notices.pause(false)
  lock(true)
  advance(1000)
  assert.equal(stats().checks, 1)
  assert.equal(key(), undefined)
  lock(false)
  advance(1)
  assert.equal(key(), 'vase-day')
  const shown = stats()
  visit('print')
  advance(5000)
  assert.equal(key(), 'vase-day')
  assert.deepEqual(stats(), shown)
  notices.hold(true)
  advance(30000)
  notices.hold(false)
  notices.suspended = true
  notices.dismiss()
  notices.accept()
  advance(30000)
  assert.equal(key(), undefined)
  notices.suspended = false
  assert.equal(key(), 'vase-day')
  advance(1000)
  assert.equal(tour.pending, false)
  assert.equal(notices.restorableCount, 1)
})

test('loss of eligibility, leaving all areas, disabling or switching rooms restarts dwell', (t) => {
  const { visit, tour, key, advance } = gallery(t)
  for (const interrupt of [
    () => visit('print', { enabled: false }),
    () => visit('print', { eligible: false }),
    () => tour.visit(undefined),
  ]) {
    visit('print')
    advance(7000)
    interrupt()
    assert.equal(tour.pending, false)
    advance(30000)
    assert.equal(key(), undefined)
  }
  visit('print')
  advance(7000)
  visit('vase')
  advance(19000)
  visit('print')
  advance(7000)
  assert.equal(key(), undefined)
  advance(1000)
  visit('print', { eligible: false })
  assert.equal(key(), 'print-day')
  visit('print', { enabled: false })
  assert.equal(key(), undefined)
  visit('vase')
  advance(30000)
  assert.equal(key(), undefined)
})

test('a local variant change suppresses an unshown offer even when ready behind lock', (t) => {
  const { visit, advance, lock, tour, key, notices } = gallery(t)
  lock(true)
  visit('print')
  advance(8000)
  visit('vase', { variant: 'night' })
  lock(false)
  visit('print')
  advance(30000)
  assert.equal(tour.pending, false)
  assert.equal(notices.restorableCount, 0)
  visit('garden', { variant: 'night' })
  advance(20000)
  assert.equal(key(), 'garden-night')
  visit('garden')
  assert.equal(key(), undefined)
  visit('garden', { variant: 'night' })
  advance(30000)
  assert.equal(key(), undefined)
})

for (const end of ['accept', 'dismiss', 'leave', 'expire'] as const) {
  test(`${end} starts one context cooldown in parallel with the next countdown`, (t) => {
    const { notices, advance, visit, key, chosen, keys } = gallery(t)
    visit('print')
    advance(1000)
    visit('garden')
    advance(20000)
    if (end === 'expire') advance(9000)
    else if (end !== 'leave') notices[end]()
    visit('print', { variant: 'night' })
    assert.equal(key(), undefined)
    advance(end === 'expire' ? 11999 : 14999)
    assert.equal(key(), undefined)
    advance(1)
    assert.equal(key(), 'print-night')
    assert.equal(chosen.length, end === 'accept' ? 1 : 0)
    visit('garden')
    advance(30000)
    visit('vase')
    advance(30000)
    assert.deepEqual(keys(), ['print-night', 'garden-day'])
    assert.equal(key(), undefined)
  })
}

test('a ready offer behind another banner has no reading time or retirement until it is displayed', (t) => {
  const { art, guide, visit, advance, notices, key, keys } = gallery(t)
  art.update('urn')
  t.mock.timers.tick(200)
  notices.hold(true)
  guide.update('audio')
  t.mock.timers.tick(100)
  visit('print')
  advance(30000)
  advance(30000)
  assert.deepEqual(keys(), ['urn'])
  notices.hold(false)
  assert.equal(key(), 'audio')
  assert.equal(notices.restorableCount, 1)
  notices.open = true
  assert.equal(key(), undefined)
  assert.equal(notices.unread, false)
  assert.equal(notices.restorableCount, 2)
  notices.open = false
  assert.equal(key(), 'print-day')
  assert.equal(notices.unread, true)
  advance(5999)
  assert.equal(key(), 'print-day')
  advance(1)
  assert.equal(key(), undefined)
  assert.deepEqual(keys(), ['print-day', 'audio', 'urn'])
})

test('leaving drops a queued tour, interruption retires a displayed one and restore rearms the current context', (t) => {
  const { art, guide, visit, advance, notices, tour, key, keys } = gallery(t)
  guide.update('audio')
  t.mock.timers.tick(100)
  visit('print')
  advance(8000)
  tour.visit()
  notices.dismiss()
  assert.equal(key(), undefined)
  visit('print')
  advance(8000)
  assert.equal(key(), 'print-day')
  art.update('vase')
  t.mock.timers.tick(200)
  notices.dismiss()
  advance(30000)
  assert.equal(key(), undefined)
  assert.equal(notices.restorableCount, 3)
  guide.update()
  art.update()
  notices.restore()
  advance(7999)
  assert.equal(key(), undefined)
  advance(1)
  assert.equal(key(), 'print-day')
  assert.deepEqual(keys(), ['print-day', 'vase', 'audio'])
})

test('looking away preserves qualified and displayed choices without extending the reading budget', (t) => {
  const { guide, art, key, notices } = gallery(t)
  guide.update('audio')
  art.update('urn', true)
  t.mock.timers.tick(299)
  assert.equal(key(), 'audio')
  t.mock.timers.tick(1)
  art.update()
  guide.update()
  assert.equal(art.target, undefined)
  notices.dismiss()
  assert.equal(key(), 'urn')
  t.mock.timers.tick(3000)
  art.update('urn')
  art.update()
  t.mock.timers.tick(2999)
  assert.equal(key(), 'urn')
  t.mock.timers.tick(1)
  assert.equal(key(), undefined)
})

test('saved choices clear independently, restore respects preferences and reset cancels pending work', (t) => {
  const { art, guide, notices, keys, key } = gallery(t)
  art.update('urn')
  t.mock.timers.tick(200)
  notices.open = true
  const item = notices.entries[0]
  assert.equal(notices.clear(item), 0)
  assert.equal(notices.clear(item), -1)
  assert.equal(notices.restorableCount, 1)
  art.enabled = false
  notices.restore()
  notices.open = false
  assert.equal(art.target, 'urn')
  assert.equal(key(), undefined)
  art.enabled = true
  assert.equal(key(), 'urn')
  notices.open = true
  notices.clear()
  assert.deepEqual(keys(), [])
  assert.equal(notices.restorableCount, 0)
  notices.open = false
  assert.equal(key(), 'urn')
  guide.update('audio')
  notices.reset()
  t.mock.timers.tick(30000)
  assert.equal(key(), undefined)
  assert.deepEqual(keys(), [])
  assert.equal(notices.restorableCount, 0)
})

test('a held banner survives a stale replacement and an incomplete new dwell', (t) => {
  const { art, key, keys, notices } = gallery(t)
  art.update('urn')
  t.mock.timers.tick(200)
  notices.hold(true)
  art.update('vase')
  t.mock.timers.tick(300)
  art.update('print')
  notices.hold(false)
  assert.equal(key(), 'urn')
  t.mock.timers.tick(299)
  assert.equal(key(), 'urn')
  t.mock.timers.tick(1)
  assert.deepEqual(keys(), ['print', 'urn'])
  assert.equal(notices.restorableCount, 1)
})

test('blocking one target never retires a different active suggestion', (t) => {
  const { art, key, notices } = gallery(t)
  art.update('print')
  t.mock.timers.tick(200)
  art.blocked = 'exit'
  art.update('exit')
  t.mock.timers.tick(350)
  assert.equal(key(), 'print')
  art.update('print')
  art.blocked = undefined
  assert.equal(key(), 'print')
  assert.equal(notices.restorableCount, 0)
})

test('a blocked target that left reach cannot appear when the conflict ends', (t) => {
  const { art, keys } = gallery(t)
  art.blocked = 'exit'
  art.update('exit')
  t.mock.timers.tick(200)
  art.update()
  art.blocked = undefined
  assert.deepEqual(keys(), [])
})

test('a temporarily blocked source retains reach, and a view reset drops queued work', (t) => {
  const { art, key, notices } = gallery(t)
  art.blocked = 'urn'
  art.update('urn')
  t.mock.timers.tick(200)
  assert.equal(art.target, 'urn')
  assert.equal(key(), undefined)
  art.blocked = undefined
  assert.equal(key(), 'urn')
  notices.suspended = true
  art.update('vase')
  t.mock.timers.tick(200)
  art.reset()
  notices.suspended = false
  assert.equal(key(), undefined)
  assert.equal(notices.restorableCount, 1)
  art.update('vase')
  t.mock.timers.tick(200)
  assert.equal(key(), 'vase')
})

test('a ready countdown waiting for cooldown is lost on return to a retired context', (t) => {
  const { visit, advance, notices, tour, key } = gallery(t)
  visit('garden')
  advance(20000)
  notices.dismiss()
  visit('print')
  advance(10000)
  visit('garden')
  advance(10000)
  assert.equal(tour.pending, false)
  visit('print')
  advance(7999)
  assert.equal(key(), undefined)
  advance(1)
  assert.equal(key(), 'print-day')
})
