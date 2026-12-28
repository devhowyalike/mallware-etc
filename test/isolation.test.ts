import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Frustum, PerspectiveCamera } from 'three'
import { createCalendar, createNetwork, createTravel, definePlace, VisitRecorder } from '@/core'
import { viewFrustum } from '@/three'

test('the renderer package uses the same Three.js classes as the app', () => {
  assert.ok(viewFrustum(new PerspectiveCamera()) instanceof Frustum)
})

test('two places can overlap visits to the same file without sharing downloads or measurements', async () => {
  const place = definePlace({
    calendar: createCalendar(['1900', '1950']),
    start: 'room',
    locations: { room: { years: ['1900', '1950'], label: 'Room', section: 'building' } },
  })
  function session() {
    const timings = new VisitRecorder()
    const network = createNetwork({ timings })
    const gate = Promise.withResolvers<string>()
    const key = 'painting'
    const read = () => network.need(key, ({ timed }) => timed!(key, 'fetch', () => gate.promise))
    const travel = createTravel(place)({
      network,
      sections: {
        building: {
          jobs: () => [
            {
              key,
              run: async () => {
                throw new Error('expected to join the download')
              },
            },
          ],
          ready: () => false,
          async prepare() {
            await read()
          },
        },
      },
    })
    return { travel, timings, network, gate, read }
  }
  const a = session()
  const b = session()
  const fileA = a.read()
  const fileB = b.read()
  const visitA = a.travel.plan('room', '1900')!()
  const visitB = b.travel.plan('room', '1950')!()
  a.timings.visit!.phase('covered')
  b.timings.visit!.phase('covered')
  a.gate.resolve('first')
  assert.equal(await fileA, 'first')
  await visitA
  a.timings.visit!.phase('reveal')
  a.travel.arrived('room')
  assert.equal(b.network.visiting, true)
  assert.equal(b.travel.state.loading, true)
  assert.equal(b.network.state('painting'), 'running')
  assert.match(a.timings.visit!.summary(), /^room 1900[\s\S]+Fetch +\d+ ms/)
  assert.equal(b.timings.visit!.summary(), '')
  b.gate.resolve('second')
  assert.equal(await fileB, 'second')
  await visitB
  b.timings.visit!.phase('reveal')
  b.travel.arrived('room')
  assert.match(b.timings.visit!.summary(), /^room 1950[\s\S]+Fetch +\d+ ms/)
  assert.equal(a.timings.visit?.id, 'room')
  assert.equal(createNetwork().timings, undefined)
})
