import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type AssetPolicy,
  areaAssets,
  assetPlan,
  createCalendar,
  definePlace,
  visitAsset,
} from '@/core'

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

test('an asset belongs to one year, each listed year or every year', () => {
  const calendar = createCalendar(['1900', '1930', '1960', '2000'], { '1960': ['2000'] })
  const policy = { arrival: 'await', switch: 'visible', idle: 'warm' } as const
  const clock = { ...policy, name: 'clock', year: ['1930', '2000'] } as const
  const kiosk = { ...policy, name: 'kiosk', year: '1900' } as const
  const bench = { ...policy, name: 'bench' } as const
  const ticker = { ...policy, name: 'ticker', year: ['1900', '1930'], idle: 'none' } as const
  const place = definePlace({
    calendar,
    start: 'depot',
    locations: {
      depot: {
        floor: 'ground',
        section: 'station',
        years: ['1900', '1930', '2000'],
        label: 'Depot',
        assets: [clock],
      },
    },
  })
  const floors = { ground: [kiosk, bench, ticker, clock] }
  const plan = assetPlan(place.locations, floors, place.locationYear)
  const names = (year: (typeof calendar.years)[number]) => [
    ...new Set(plan.at('depot', year).map((asset) => asset.name)),
  ]

  assert.deepEqual(names('1900'), ['kiosk', 'bench', 'ticker'])
  assert.deepEqual(names('1930'), ['clock', 'bench', 'ticker'])
  assert.deepEqual(names('2000'), ['clock', 'bench'])
  // The depot has no 1960 layout. The calendar sends it to a listed year.
  assert.deepEqual(names('1960'), ['clock', 'bench'])
  assert.deepEqual(
    plan.required('depot', '1960', 'switch', (name) => name === 'clock'),
    [clock, clock]
  )

  // Background jobs take one year, so a list offers its first.
  const background: Map<string, (typeof calendar.years)[number] | undefined> = plan.background
  assert.deepEqual(
    [...background],
    [
      ['clock', '1930'],
      ['kiosk', '1900'],
      ['bench', undefined],
    ]
  )

  assert.deepEqual(plan.area('ground', '1930'), {
    active: ['bench', 'ticker', 'clock'],
    idle: ['kiosk'],
  })
  assert.deepEqual(plan.area('ground', '2000'), { active: ['bench', 'clock'], idle: ['kiosk'] })
  // An idle policy of none keeps an unlisted year out of both lists.
  assert.deepEqual(areaAssets([clock, clock, ticker], '1960'), { active: [], idle: ['clock'] })
})

test('a name declared for several rooms is never both active and idle', () => {
  const policy = { name: 'clock', arrival: 'await', switch: 'visible', idle: 'warm' } as const
  const lobby = { ...policy, year: ['1900', '1930'] } as const
  const attic = { ...policy, year: '2000' } as const
  for (const assets of [
    [lobby, attic],
    [attic, lobby],
  ]) {
    assert.deepEqual(areaAssets(assets, '1930'), { active: ['clock'], idle: [] })
    assert.deepEqual(areaAssets(assets, '2000'), { active: ['clock'], idle: [] })
    assert.deepEqual(areaAssets<'clock', string>(assets, '1960'), { active: [], idle: ['clock'] })
  }
})

test('an empty year list from unchecked data fails with a clear error', () => {
  for (const idle of ['none', 'warm'] as const) {
    const asset = { name: 'clock', arrival: 'await', switch: 'await', idle, year: [] }
    const assets = [asset] as unknown as AssetPolicy<'clock', '1930'>[]
    assert.throws(() => areaAssets(assets, '1930'), /at least one year/)
    assert.throws(
      () => assetPlan({ hall: { floor: 'main', assets } }, { main: [] }, (_, year) => year),
      /at least one year/
    )
  }
})

test('a list of asset years names at least one known year', () => {
  type Policy = AssetPolicy<'clock', '1930' | '2000'>
  const policy = { name: 'clock', arrival: 'await', switch: 'await', idle: 'warm' } as const
  void ({ ...policy, year: ['2000', '1930'] } satisfies Policy)
  // @ts-expect-error An empty list would hide the asset in every year.
  void ({ ...policy, year: [] } satisfies Policy)
  // @ts-expect-error Each listed year comes from the calendar.
  void ({ ...policy, year: ['2000', '1950'] } satisfies Policy)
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
