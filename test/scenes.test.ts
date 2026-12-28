import assert from 'node:assert/strict'
import { test } from 'node:test'
import { retainSections, VisitTiming } from '@/core'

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
