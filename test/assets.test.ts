import assert from 'node:assert/strict'
import { test } from 'node:test'
import { areaAssets, assetPlan, createCalendar, definePlace, visitAsset } from '@/core'

test('a place resolves floor and location policies independently of the active camera', () => {
  const calendar = createCalendar(['1900', '1930', '2000'])
  const room = { floor: 'main', section: 'hall', years: ['1900', '2000'], label: 'Room' } as const
  const mural = {
    name: 'mural',
    year: '2000',
    arrival: 'progressive',
    switch: 'visible',
    idle: 'warm',
  } as const
  const sign = { name: 'sign', arrival: 'await', switch: 'await', idle: 'download' } as const
  const place = definePlace({
    calendar,
    start: 'east',
    locations: {
      east: { ...room, assets: [sign] },
      west: room,
      cafe: { ...room, floor: 'upper' },
    },
  })
  const floors = { main: [mural], upper: [] }
  const plan = assetPlan(place.locations, floors, place.locationYear)
  assert.deepEqual([...plan.background.keys()], ['sign', 'mural'])
  assert.deepEqual(plan.at('east', '1930'), [sign])
  assert.deepEqual(plan.at('cafe', '2000'), [])
  assert.deepEqual(plan.required('east', '2000', 'arrival'), [sign])
  assert.deepEqual(
    plan.required('east', '2000', 'switch', () => false),
    [sign]
  )
  assert.deepEqual(
    plan.required('west', '2000', 'switch', () => true),
    [mural]
  )
  assert.deepEqual(areaAssets(floors.main, '1900'), { active: [], idle: ['mural'] })
  assert.deepEqual(areaAssets(floors.main, '2000'), { active: ['mural'], idle: [] })
})

test('a failed optional asset retries only on a new visit and shares pending work', async () => {
  const pending = Promise.withResolvers<void>()
  let calls = 0
  const failures: unknown[] = []
  const owner = visitAsset(
    async () => {
      if (++calls === 1) await pending.promise
    },
    (error) => failures.push(error)
  )
  const first = owner.preload()
  owner.beginVisit()
  assert.equal(first, owner.preload())
  pending.reject('offline')
  await first
  assert.equal(owner.ready(), false)
  assert.equal(first, owner.preload())
  assert.deepEqual(failures, ['offline'])
  owner.beginVisit()
  await owner.preload()
  assert.equal(owner.ready(), true)
  owner.beginVisit()
  await owner.preload()
  assert.equal(calls, 2)
})
