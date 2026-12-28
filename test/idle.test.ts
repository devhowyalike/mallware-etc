import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type IdleJob, idleScheduler, runIdleFrame, runSlices } from '@/core'

test('idle jobs share one slot by priority, then registration order, with one entry per ID', () => {
  const log: string[] = []
  const job = (id: string, priority: number): IdleJob<boolean> => ({
    id,
    priority,
    key: () => 0,
    run() {
      log.push(id)
      return true
    },
  })
  const jobs = [job('promoted', 0), job('first', 1), job('second', 1), job('promoted', 2)]
  const tick = idleScheduler(jobs)
  assert.ok(tick(false))
  assert.deepEqual(log, ['promoted'])
  assert.ok(tick(false))
  assert.ok(tick(false))
  assert.equal(tick(false), false)
  assert.deepEqual(log, ['promoted', 'first', 'second'])
  assert.equal(jobs[0].priority, 0)
  assert.ok(idleScheduler(jobs)(false))
})

test('ineligible and deferred work leave the slot open and do not consume a key', () => {
  let ready = false,
    attempts = 0,
    slices = 0
  const tick = idleScheduler<{ active: boolean; variant: boolean }>([
    {
      id: 'setup',
      priority: 2,
      eligible: ({ active }) => active,
      key: ({ variant }) => variant,
      run() {
        attempts++
        return ready
      },
    },
    {
      id: 'recurring',
      priority: 1,
      run() {
        slices++
        return true
      },
    },
  ])
  tick({ active: false, variant: false })
  assert.deepEqual([attempts, slices], [0, 1])
  tick({ active: true, variant: false })
  assert.deepEqual([attempts, slices], [1, 2])
  ready = true
  for (const variant of [false, true, false, true]) tick({ active: true, variant })
  assert.deepEqual([attempts, slices], [3, 4])
})

test('only an inert reveal can reuse the idle slot, bounded by time and slice count', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  let slices = 0
  function tick(cost: number) {
    slices++
    now += cost
    return true
  }
  runIdleFrame(tick, 1, false)
  assert.equal(slices, 1)
  runIdleFrame(tick, 1, true)
  assert.equal(slices, 4)
  runIdleFrame(tick, 0, true)
  assert.equal(slices, 20)
  runIdleFrame(
    () => {
      slices++
      return false
    },
    0,
    true
  )
  assert.equal(slices, 21)
})

test('live preparation leaves a timer gap while covered travel prefers scheduler.yield', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const timer = t.mock.method(globalThis, 'setTimeout')
  const scheduler = { yield: t.mock.fn(async () => {}) }
  const browser = globalThis as typeof globalThis & { scheduler?: typeof scheduler }
  for (const key of ['scheduler', 'requestAnimationFrame'] as const) {
    const original = Object.getOwnPropertyDescriptor(browser, key)
    t.after(() => {
      if (original) Object.defineProperty(browser, key, original)
      else Reflect.deleteProperty(browser, key)
    })
  }
  browser.requestAnimationFrame = () => assert.fail('should not wait for a full frame')
  browser.scheduler = scheduler

  let completed = 0
  function* work() {
    now += 8
    yield
    completed++
  }
  await runSlices(work(), 'travel')
  assert.equal(scheduler.yield.mock.callCount(), 1)
  assert.equal(timer.mock.callCount(), 0)

  let current = true
  const pending = runSlices(work(), 'live', () => current)
  current = false
  await pending
  assert.equal(completed, 1, 'a superseded live change must stop after yielding')
  assert.equal(scheduler.yield.mock.callCount(), 1)
  assert.equal(timer.mock.callCount(), 1)
  assert.equal(timer.mock.calls[0].arguments[1], 0)

  delete browser.scheduler
  await runSlices(work(), 'travel')
  assert.equal(timer.mock.callCount(), 2)
  assert.equal(completed, 2)
})
