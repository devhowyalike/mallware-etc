import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Texture } from 'three'
import { areaPreparation } from '@/three'

test('arrival resumes idle work without waiting for unrelated loads or repeating a cached visit', async () => {
  const gate = Promise.withResolvers<void>()
  const submitted: string[] = []
  let requests = 0
  const area = areaPreparation((key: string) => ({
    arrival: [
      {
        *prepare() {
          for (let i = 0; i < 14; i++) {
            submitted.push(key)
            yield
          }
        },
      },
    ],
    progressive: [
      {
        load: () => {
          requests++
          return gate.promise
        },
        *prepare() {
          submitted.push('art')
          yield
        },
      },
    ],
    idle: [
      {
        *prepare() {
          submitted.push('preview')
          yield new Texture()
          submitted.push('next')
          yield
        },
      },
    ],
  }))
  area.configure('A', 1)
  assert.ok(area.idle(false))
  assert.equal(area.ready(), false)
  assert.ok(submitted.length <= 6)
  assert.equal(requests, 0)
  area.begin(true)
  await area.prepare(true)
  await area.prepare(true)
  assert.equal(area.ready(), true)
  assert.equal(requests, 1)
  assert.deepEqual(submitted, Array(14).fill('A'))
  area.configure('B', 1)
  gate.resolve()
  await area.prepare(false)
  assert.deepEqual(submitted.slice(14), Array(14).fill('B'))
  area.configure('A', 1)
  await area.prepare(false)
  assert.deepEqual(submitted.slice(28), ['art'])
  assert.ok(area.idle(false))
  assert.equal(submitted.at(-1), 'preview')
  assert.ok(area.idle(false))
  assert.equal(submitted.at(-1), 'next')
  area.configure('A', 2)
  assert.equal(area.ready(), false)
  await area.prepare(false)
  assert.deepEqual(submitted.slice(31), Array(14).fill('A'))
})

test('a stale foreground loop cannot resume after a rapid round trip or profile replacement', async () => {
  let steps = 0
  const area = areaPreparation(() => ({
    arrival: [
      {
        *prepare() {
          steps++
          yield
          steps++
          yield
        },
      },
    ],
  }))
  area.configure('A', 1)
  const stale = area.prepare(true)
  area.configure('B', 1)
  area.configure('A', 1)
  await stale
  assert.equal(steps, 1)
  await area.prepare(false)
  assert.equal(steps, 2)
  area.configure('A', 2)
  const discarded = area.prepare(false)
  area.configure('A', 3)
  await discarded
  assert.equal(steps, 3)
  await area.prepare(false)
  assert.equal(steps, 5)
})

test('failed optional work retries on travel without repeating successful resources', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  let loads = 0,
    buffers = 0
  const area = areaPreparation(() => ({
    arrival: [
      {
        *prepare() {
          buffers++
          yield
        },
      },
    ],
    progressive: [
      {
        async load() {
          if (++loads === 1) throw Error('offline')
        },
        *prepare() {
          buffers++
          yield
        },
      },
    ],
  }))
  area.configure(0, 0)
  await area.prepare(true)
  assert.equal(buffers, 1)
  assert.equal(warn.mock.callCount(), 1)
  assert.equal(area.idle(true), false)
  assert.equal(loads, 1)
  await area.prepare(true)
  area.idle(true)
  assert.equal(buffers, 2)
  assert.equal(loads, 2)
})

test('foreground work pauses idle submissions and an unavailable target pauses its iterator', async () => {
  const calls: string[] = []
  let available = true
  const area = areaPreparation(() => ({
    arrival: [
      {
        *prepare() {
          calls.push('arrival')
          yield
        },
      },
    ],
    idle: [
      {
        ready: () => available,
        *prepare() {
          calls.push('first')
          yield new Texture()
          calls.push('last')
          yield
        },
      },
    ],
  }))
  area.configure(0, 0)
  const pending = area.prepare(true)
  assert.equal(area.idle(true), false)
  await pending
  assert.ok(area.idle(true))
  available = false
  assert.equal(area.idle(true), false)
  assert.deepEqual(calls, ['arrival', 'first'])
  available = true
  assert.ok(area.idle(true))
  assert.deepEqual(calls, ['arrival', 'first', 'last'])
})

test('draining adjacent tasks preserves a waiting sibling and stops checking the empty queue', () => {
  const submitted: number[] = []
  let available = false
  const area = areaPreparation(() => ({
    arrival: [],
    idle: [0, 1, 2, 3].map((id) => ({
      ready: () => id !== 1 || available,
      *prepare() {
        submitted.push(id)
        yield
      },
    })),
  }))
  area.configure(0, 0)
  while (area.idle(false)) {}
  assert.deepEqual(submitted, [0, 2, 3])
  available = true
  while (area.idle(false)) {}
  assert.deepEqual(submitted, [0, 2, 3, 1])
  area.configure(0, 0)
  assert.equal(area.idle(false), false)
})

test('entrance preparation advances only arrival resources and resumes under cover', async () => {
  const log: string[] = []
  function resource(id: string) {
    return {
      *prepare() {
        log.push(id)
        yield new Texture()
        log.push(id + ' done')
      },
    }
  }
  const area = areaPreparation(() => ({
    arrival: [resource('court')],
    progressive: [resource('art')],
    idle: [resource('optional')],
  }))
  area.configure('2026', 1)
  assert.ok(area.idle(false, true))
  assert.deepEqual(log, ['court'])
  await area.prepare(false)
  assert.deepEqual(log, ['court', 'court done', 'art', 'art done'])
  assert.equal(area.idle(false, true), false)
  assert.ok(area.idle(false))
  assert.equal(log.at(-1), 'optional')
})

test('an idle upload slice stops at the first texture, the deadline or six steps', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const texture = new Texture()
  let count = 0
  const area = areaPreparation(() => ({
    arrival: [
      {
        *prepare() {
          while (count < 10) {
            count++
            if (count === 2) now += 2
            yield count === 3 ? texture : undefined
          }
        },
      },
    ],
  }))
  area.configure('court', 1)
  for (const expected of [2, 3, 9, 10]) {
    assert.ok(area.idle(false))
    assert.equal(count, expected)
  }
  assert.equal(area.idle(false), false)
})
