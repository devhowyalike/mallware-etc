import assert from 'node:assert/strict'
import { type TestContext, test } from 'node:test'
import { createAnnouncementTimer } from '@/core/announcement-timer.js'
import { noticeKey, notificationHistory, type PromptNotice } from '@/core/notification-history.js'
import { createNotifications } from '@/core/notifications.js'

type Item = { kind: 'guide' | 'art' | 'tour'; key: string }

function gallery(
  t: TestContext,
  accepted?: (saved: boolean) => void,
  resumeOnClose = false,
  maxBanners = 1
) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let locked = false
  let checks = 0
  let changes = 0
  const chosen: Item[] = []
  const notices = createNotifications<Item>(
    {
      duration: 6000,
      maxBanners,
      resumeOnClose,
      priority: ['guide', 'art', 'tour'],
      onAccept(item, saved) {
        chosen.push(item)
        accepted?.(saved)
      },
    },
    { read() {}, changed: () => changes++ }
  )
  const guide = notices.source('guide', {
    dwell: 100,
    describe: (key) => ({ kind: 'guide', key }),
  })
  const art = notices.source('art', {
    dwell: 200,
    switch: 300,
    describe: (key) => ({ kind: 'art', key }),
  })
  const tour = notices.context('tour', {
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

test('a stack preserves independent visible time across displacement, modals and holds', (t) => {
  const { notices, visit, advance, art, guide, keys } = gallery(t, undefined, true, 3)
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const tick = (ms: number) => {
    now += ms
    t.mock.timers.tick(ms)
  }
  const rows = () => notices.banners.map((item) => item.key)
  visit('print')
  advance(8000)
  advance(2000)
  art.update('urn')
  tick(200)
  tick(900)
  guide.update('catalog')
  tick(100)
  assert.deepEqual(rows(), ['catalog', 'urn', 'print-day'])
  notices.pause(true)
  tick(8000)
  assert.equal(notices.front, undefined)
  notices.hold(true)
  notices.pause(false)
  tick(7000)
  assert.deepEqual(rows(), ['catalog', 'urn', 'print-day'])
  notices.hold(false)
  tick(2999)
  assert.equal(rows().length, 3)
  tick(1)
  assert.deepEqual(rows(), ['catalog', 'urn'])
  tick(2000)
  assert.deepEqual(rows(), ['catalog'])
  tick(1000)
  assert.deepEqual(rows(), [])
  assert.deepEqual(keys(), ['catalog', 'urn', 'print-day'])
})

test('a held saved banner keeps focus and defers new offers after the live one closes', (t) => {
  const { notices, visit, advance, art, guide, chosen } = gallery(t, undefined, true, 3)
  visit('print')
  advance(8000)
  art.update('urn')
  t.mock.timers.tick(200)
  notices.dismiss()
  const saved = notices.front!
  assert.equal(saved.key, 'print-day')
  assert.equal(notices.active, undefined)
  notices.hold(true)
  guide.update('catalog')
  t.mock.timers.tick(7000)
  assert.equal(notices.front, saved)
  notices.hold(false)
  assert.equal(notices.front?.key, 'catalog')
  notices.dismiss()
  notices.accept()
  assert.deepEqual(chosen, [saved])
  assert.equal(notices.front, undefined)
})

test('stack limits, individual dismissal, clearing and reset release only the affected timers', (t) => {
  const { notices, art, keys, stats } = gallery(t, undefined, true, 3)
  for (const key of ['urn', 'vase', 'bowl', 'cup']) {
    art.update(key)
    t.mock.timers.tick(300)
  }
  const rows = () => notices.banners.map((item) => item.key)
  assert.deepEqual(rows(), ['cup', 'bowl', 'vase'])
  notices.dismissBanner(notices.banners[1])
  assert.deepEqual(rows(), ['cup', 'vase'])
  assert.deepEqual(keys(), ['cup', 'bowl', 'vase', 'urn'])
  notices.open = true
  notices.clear(notices.entries[2])
  notices.open = false
  assert.deepEqual(rows(), ['cup'])
  notices.reset()
  const before = stats()
  t.mock.timers.tick(8000)
  assert.deepEqual(stats(), before)
  assert.deepEqual(rows(), [])
})

test('a saved action keeps its original destination and the panel can retire the whole stack', (t) => {
  const accepted: boolean[] = []
  const { notices, visit, advance, art, guide } = gallery(
    t,
    (saved) => accepted.push(saved),
    false,
    3
  )
  visit('print')
  advance(8000)
  art.update('urn')
  t.mock.timers.tick(200)
  notices.acceptBanner(notices.banners[1])
  assert.equal(notices.front?.key, 'urn')
  notices.accept()
  assert.deepEqual(accepted, [true, false])
  art.update('vase')
  t.mock.timers.tick(200)
  guide.update('catalog')
  t.mock.timers.tick(100)
  assert.equal(notices.banners.length, 2)
  notices.open = true
  notices.open = false
  assert.deepEqual(notices.banners, [])
})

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
  assert.equal(notices.restorableCount, 1)
  notices.open = false
  assert.equal(key(), undefined)
  notices.restore()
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

test('an announcement spends only visible time and expires once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.mock.method(performance, 'now', () => Date.now())
  const expire = t.mock.fn()
  const timer = createAnnouncementTimer(3000, expire)
  timer.resume()
  t.mock.timers.tick(900)
  timer.resume()
  t.mock.timers.tick(100)
  timer.pause()
  t.mock.timers.tick(5000)
  timer.pause()
  timer.resume()
  t.mock.timers.tick(1999)
  assert.equal(expire.mock.callCount(), 0)
  t.mock.timers.tick(1)
  timer.resume()
  t.mock.timers.tick(5000)
  assert.equal(expire.mock.callCount(), 1)
})

test('overlapping overlays and the panel preserve a banner without a second unread event', (t) => {
  const { notices, art, chosen, keys, key } = gallery(t, undefined, true)
  let now = 0
  t.mock.method(performance, 'now', () => now)
  art.update('print')
  t.mock.timers.tick(200)
  const item = notices.active
  now += 2000
  t.mock.timers.tick(2000)
  notices.overlayOpen = true
  assert.equal(notices.unread, true)
  assert.equal(art.visible, undefined)
  assert.equal(notices.active, undefined)
  assert.equal(notices.presented, item)
  notices.accept()
  notices.dismiss()
  assert.deepEqual(chosen, [])
  notices.open = true
  notices.overlayOpen = false
  assert.equal(notices.covered, true)
  notices.pause(true)
  notices.open = false
  t.mock.timers.tick(10000)
  notices.pause(false)
  assert.equal(notices.unread, false)
  assert.equal(notices.active, item)
  assert.deepEqual(keys(), ['print'])
  t.mock.timers.tick(3999)
  assert.equal(key(), 'print')
  t.mock.timers.tick(1)
  assert.equal(key(), undefined)
})

test('only the owning source can dismiss a covered banner', (t) => {
  const { notices, tour, art, visit, advance, keys } = gallery(t, undefined, true)
  visit('print')
  advance(8000)
  notices.open = true
  notices.dismiss()
  assert.equal(notices.presented?.key, 'print-day')
  tour.dismiss()
  notices.open = false
  assert.equal(notices.active, undefined)

  art.update('map')
  t.mock.timers.tick(200)
  notices.overlayOpen = true
  notices.dismiss()
  assert.equal(notices.presented?.key, 'map')
  art.dismiss()
  notices.overlayOpen = false
  assert.equal(notices.active, undefined)
  assert.deepEqual(keys(), ['map', 'print-day'])
})

test('frame-driven offers wait for the overlay and discard obsolete contexts', (t) => {
  const { notices, tour, visit, advance, key, keys } = gallery(t, undefined, true)
  visit('print')
  advance(8000)
  advance(2000)
  notices.open = true
  advance(20000)
  notices.open = false
  advance(3999)
  assert.equal(key(), 'print-day')
  advance(1)
  assert.equal(key(), undefined)
  visit('garden')
  advance(20000)
  notices.overlayOpen = true
  tour.visit()
  notices.overlayOpen = false
  assert.equal(key(), undefined)
  assert.deepEqual(keys(), ['garden-day', 'print-day'])
})

test('clearing an interrupted item never revives it and waiting items get their full time', (t) => {
  const { notices, guide, art, key, keys } = gallery(t, undefined, true)
  art.update('print')
  t.mock.timers.tick(200)
  notices.open = true
  guide.update('map')
  t.mock.timers.tick(9000)
  assert.deepEqual(keys(), ['print'])
  notices.clear(notices.entries[0])
  notices.open = false
  assert.deepEqual(keys(), ['map'])
  assert.equal(notices.unread, true)
  t.mock.timers.tick(5999)
  assert.equal(key(), 'map')
  t.mock.timers.tick(1)
  assert.equal(key(), undefined)
  notices.overlayOpen = true
  notices.reset()
  assert.equal(notices.covered, false)
  assert.deepEqual(keys(), [])
})

test('persistent history saves exposures once and resumes only durable state', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let data = '{'
  let writes = 0
  function start(maxBanners = 1) {
    const notices = createNotifications<Item>({
      maxBanners,
      duration: 1000,
      priority: ['guide', 'tour'],
      persistence: {
        read: () => data,
        write(value) {
          writes++
          data = value
        },
        validEntry: (item): item is Item =>
          !!item && typeof item === 'object' && 'key' in item && item.key === 'east',
        validTarget: (kind, id) => id === (kind === 'guide' ? 'east' : 'floor'),
      },
    })
    const guide = notices.source('guide', {
      dwell: 10,
      describe: (key) => ({ kind: 'guide', key }),
    })
    const tour = notices.context('tour', {
      cooldown: 500,
      describe: (key) => ({ kind: 'tour', key }),
    })
    tour.visit('studio', { variant: 'day', context: 'floor', delay: 100 })
    return { notices, guide, tour }
  }
  const { notices, guide } = start()
  notices.advance(100)
  notices.dismiss()
  guide.update('east')
  t.mock.timers.tick(10)
  notices.hold(true)
  notices.hold(false)
  for (let i = 0; i < 1000; i++) notices.advance(16)
  assert.equal(writes, 2)
  const next = start()
  next.notices.reset()
  assert.ok(!next.notices.presented)
  assert.equal(next.notices.unread, true)
  assert.deepEqual(
    next.notices.entries.map((item) => item.key),
    ['east']
  )
  assert.equal(next.notices.restorableCount, 2)
  next.guide.update('east')
  t.mock.timers.tick(20)
  assert.ok(!next.notices.presented)
  next.notices.open = true
  assert.equal(start().notices.unread, false)
  next.notices.clear(next.notices.entries[0])
  assert.equal(start().notices.entries.length, 0)
  assert.equal(start().tour.pending, false)
  next.notices.restore()
  assert.equal(start().tour.pending, true)
  next.notices.open = false
  assert.equal(next.notices.active?.key, 'east')
  next.notices.open = true
  next.notices.clear()
  assert.equal(start().notices.restorableCount, 1)
  assert.equal(start().notices.entries.length, 0)
  next.notices.restore()
  assert.equal(start().notices.restorableCount, 0)
})

test('blocked storage keeps dismissals and read state in memory', () => {
  const notices = createNotifications<Item>({
    priority: ['tour'],
    duration: 1000,
    persistence: {
      read() {
        throw new Error('blocked')
      },
      write() {
        throw new Error('read only')
      },
      validEntry: (_): _ is Item => false,
      validTarget: () => false,
    },
  })
  const tour = notices.context('tour', {
    cooldown: 10,
    describe: (key) => ({ kind: 'tour', key }),
  })
  tour.visit('studio', { variant: 'day', delay: 100 })
  notices.advance(100)
  notices.open = true
  notices.reset()
  assert.equal(notices.unread, false)
  assert.equal(notices.entries[0]?.key, 'studio')
  assert.equal(notices.restorableCount, 1)
})

function sharedGallery(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let raw: string | null = null
  const listeners = new Set<() => void>()
  function start(maxBanners = 1) {
    const notices = createNotifications<Item>({
      maxBanners,
      duration: 1000,
      priority: ['guide', 'tour'],
      resumeOnClose: true,
      persistence: {
        validEntry: (item): item is Item => !!item && typeof item === 'object' && 'key' in item,
        validTarget: () => true,
        read: () => raw,
        write(value) {
          raw = value
        },
        listen(fn) {
          listeners.add(fn)
          return () => listeners.delete(fn)
        },
      },
    })
    const guide = notices.source('guide', {
      dwell: 10,
      describe: (key) => ({ kind: 'guide', key }),
    })
    function tour() {
      const source = notices.context('tour', {
        cooldown: 50,
        describe: (key) => ({ kind: 'tour', key }),
      })
      source.visit('studio', { variant: 'day', delay: 10 })
      return source
    }
    return { notices, guide, tour }
  }
  return {
    start,
    notify: () => {
      for (const fn of listeners) fn()
    },
  }
}

test('Restore in a modal waits for visibility, including dwell and interrupted offers', (t) => {
  const { start } = sharedGallery(t)
  const { notices, guide } = start()
  notices.pause(true)
  guide.update('east')
  t.mock.timers.tick(10)
  assert.equal(notices.entries.length, 0)
  notices.pause(false)
  assert.equal(start().notices.restorableCount, 1)
  notices.pause(true)
  notices.restore()
  assert.equal(start().notices.restorableCount, 0)
  notices.pause(false)
  assert.equal(start().notices.restorableCount, 1)
  notices.dismiss()
  notices.pause(true)
  notices.restore()
  assert.equal(notices.active, undefined)
  assert.equal(start().notices.restorableCount, 0)
  notices.pause(false)
  assert.equal(start().notices.restorableCount, 1)
})

test('unregistered sources survive writes and participate in Restore', (t) => {
  const { start } = sharedGallery(t)
  const first = start()
  first.tour()
  first.notices.advance(10)
  const next = start()
  next.guide.dismiss('east')
  assert.equal(start().tour().pending, false)
  next.notices.restore()
  assert.equal(next.tour().pending, true)
  assert.equal(start().tour().pending, true)
})

test('other tabs share rows, read status and dismissals without reviving cleared choices', (t) => {
  const { start, notify } = sharedGallery(t)
  const a = start()
  const b = start()
  const stop = a.notices.listen()
  b.notices.listen()
  b.guide.update('east')
  a.guide.dismiss('east')
  notify()
  t.mock.timers.tick(10)
  assert.equal(b.notices.entries.length, 0)
  b.guide.update('west')
  t.mock.timers.tick(10)
  notify()
  assert.equal(a.notices.unread, true)
  a.notices.open = true
  notify()
  assert.equal(b.notices.unread, false)
  assert.equal(start().notices.restorableCount, 2)
  b.notices.open = true
  b.notices.clear(b.notices.entries[0])
  assert.equal(b.notices.presented, undefined)
  notify()
  a.notices.clear()
  notify()
  assert.equal(b.notices.presented, undefined)
  b.guide.dismiss('south')
  notify()
  assert.equal(start().notices.entries.length, 0)
  assert.equal(a.notices.restorableCount, 3)
  stop?.()
  b.notices.restore()
  notify()
  assert.equal(a.notices.restorableCount, 3)
})

test('prompt history validates registry IDs, variants, context groups and display keys', () => {
  type Prompt = PromptNotice &
    ({ kind: 'guide'; id: 'audio' } | { kind: 'tour'; id: 'studio'; variant: 'day' | 'night' })
  const rules = notificationHistory<Prompt>('gallery', {
    guide: { ids: { audio: {} } },
    tour: {
      ids: { studio: {} },
      variants: () => ['day', 'night'],
      keyVariants: ['day'],
      targets: ['east'],
    },
  })
  const item = {
    kind: 'tour',
    id: 'studio',
    variant: 'night',
    key: noticeKey('tour', 'studio', 'day'),
    label: 'Tour',
    question: 'Visit?',
  }
  assert.ok(rules.validEntry(item))
  for (const value of [
    null,
    {},
    { ...item, id: 'constructor' },
    { ...item, key: 'bad' },
    { ...item, variant: 'noon' },
    { ...item, description: 1 },
  ])
    assert.equal(rules.validEntry(value), false)
  assert.equal(rules.validTarget('guide', 'audio'), true)
  assert.equal(rules.validTarget('tour', 'studio'), false)
  assert.equal(rules.validTarget('tour', 'east'), true)
})

test('removing one row or all rows keeps proximity and shared invitations quiet until Restore', (t) => {
  const { start } = sharedGallery(t)
  const { notices, guide, tour } = start()
  const invitation = tour()
  invitation.visit('studio', { context: 'floor', variant: 'day', delay: 10 })
  notices.advance(10)
  notices.dismiss()
  guide.update('east')
  t.mock.timers.tick(10)
  notices.open = true
  notices.clear(notices.entries[0])
  assert.equal(start().notices.restorableCount, 2)
  notices.clear()
  notices.reset()
  const next = start()
  next.tour().visit('annex', { context: 'floor', variant: 'day', delay: 10 })
  next.guide.update('east')
  t.mock.timers.tick(10)
  next.notices.advance(100)
  assert.deepEqual(next.notices.entries, [])
  assert.equal(next.notices.restorableCount, 2)
  next.notices.open = true
  next.notices.restore()
  assert.equal(start().notices.restorableCount, 0)
  assert.deepEqual(next.notices.entries, [])
  next.notices.open = false
  assert.equal(next.notices.active?.key, 'east')
  next.notices.dismiss()
  next.notices.advance(10)
  assert.equal(next.notices.active?.key, 'annex')
})

test('displaced banners follow their original target and context variant', (t) => {
  const { notices, visit, advance, art, guide } = gallery(t, undefined, true, 3)
  visit('print')
  advance(8000)
  art.update('urn')
  t.mock.timers.tick(200)
  guide.update('catalog')
  t.mock.timers.tick(100)
  assert.equal(notices.restorableCount, 0)
  notices.restore()
  assert.equal(notices.restorableCount, 0)
  visit('vase', { variant: 'night' })
  assert.deepEqual(
    notices.banners.map((item) => item.key),
    ['catalog', 'urn']
  )
  art.dismiss('urn')
  assert.deepEqual(
    notices.banners.map((item) => item.key),
    ['catalog']
  )
  assert.equal(notices.restorableCount, 2)
})

test('a blocked destination retires even below another banner', (t) => {
  const { notices, art, guide } = gallery(t, undefined, true, 3)
  art.update('urn')
  t.mock.timers.tick(200)
  guide.update('catalog')
  t.mock.timers.tick(100)
  art.blocked = 'urn'
  assert.deepEqual(
    notices.banners.map((item) => item.key),
    ['catalog']
  )
})

test('rows outside the visible limit keep their reading time until promoted', (t) => {
  const { notices, art, guide } = gallery(t, undefined, true, 3)
  t.mock.method(performance, 'now', () => 0)
  notices.visibleLimit = 1
  art.update('urn')
  t.mock.timers.tick(200)
  guide.update('catalog')
  t.mock.timers.tick(100)
  assert.deepEqual(
    notices.banners.map((item) => item.key),
    ['catalog']
  )
  t.mock.timers.tick(6000)
  assert.equal(notices.front?.key, 'urn')
  t.mock.timers.tick(6000)
  assert.equal(notices.front, undefined)
})

test('clearing another tab retires every row and cancels its timer', (t) => {
  const { start, notify } = sharedGallery(t)
  const a = start(3)
  a.notices.listen()
  a.tour()
  a.notices.advance(10)
  for (const id of ['east', 'west']) {
    a.guide.update(id)
    t.mock.timers.tick(10)
  }
  assert.equal(a.notices.banners.length, 3)
  const b = start()
  b.notices.open = true
  b.notices.clear()
  notify()
  assert.deepEqual(a.notices.banners, [])
  t.mock.timers.tick(2000)
  assert.deepEqual(a.notices.entries, [])
})
