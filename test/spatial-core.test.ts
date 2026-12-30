import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCalendar, definePlace } from '@/core/place.ts'
import { lookAt, type Point } from '@/core/spatial/coordinates.ts'
import { defineFloor, stairFlight } from '@/core/spatial/floors.ts'
import { createSpatial, floorLocator } from '@/core/spatial/registry.ts'
import { getBusy, mainFloor, roomAt, spatial } from '@/starter/place.ts'

test('GET BUSY resolves the room and the shared map independently', () => {
  for (const preferred of getBusy.calendar.years) {
    const gallery = spatial.resolve('gallery', preferred)
    assert.equal(gallery.year, preferred)
    assert.equal(gallery.map, 'hall')
    assert.equal(roomAt(gallery.arrival), 'gallery')
    assert.equal(gallery.arrival.y, mainFloor.eyeY(0, -2))
    const point = spatial.point(gallery.map, preferred, gallery.position)
    assert.equal(point.year, preferred)
    assert.deepEqual(spatial.project(point), { x: 0, top: -2 })
    const atrium = spatial.resolve('atrium', preferred)
    assert.equal(atrium.year, preferred)
    assert.equal(roomAt(atrium.arrival), 'atrium')
    assert.equal(roomAt({ ...atrium.arrival, z: 0 }), 'atrium')
    // Changing the camera must leave the next visitor's starting pose intact.
    gallery.arrival.z = 0
    assert.equal(spatial.resolve('gallery', preferred).arrival.z, -2)
  }
  void (() => {
    // @ts-expect-error Room IDs come from the supplied place.
    spatial.resolve('restaurant', '1975')
    // @ts-expect-error Maps cannot be borrowed from another place.
    spatial.point('mall', '1999', { x: 0, y: 0, z: 0 })
    // @ts-expect-error Only years declared by this place can be selected.
    spatial.resolve('gallery', '1968')
  })
})

test('site callbacks receive local years and orientation, and features use their own map', () => {
  const calendar = createCalendar(['1910', '1920', '1930'], { '1910': ['1930'] })
  const position = { x: 4, y: 1, z: -5 }
  const place = definePlace({
    calendar,
    start: 'room',
    locations: {
      room: {
        label: 'Room',
        years: ['1920', '1930'],
        section: 'inside',
        floor: 'main',
        site: (year: (typeof calendar.years)[number], portrait: boolean) => ({
          map: 'inside' as const,
          position,
          arrival: lookAt({ x: 4, y: 1, z: portrait ? 0 : 2 }, position),
          yearSeen: year,
        }),
      },
    },
  })
  const registry = createSpatial(
    place,
    {
      inside: { years: calendar.years, project: ({ x, z }) => ({ x: x + 2, top: z - 1 }) },
      yard: { years: ['1920', '1930'] },
    },
    (id: 'sign' | 'missing') =>
      id === 'sign' ? { kind: 'bounds', map: 'yard', year: '1930', volumes: [position] } : undefined
  )
  const site = registry.resolve('room', '1910', true)
  assert.equal(site.yearSeen, '1930')
  assert.deepEqual(site.arrival, { x: 4, y: 1, z: 0, yaw: 0, pitch: 0 })
  assert.equal(registry.resolve('room', '1910').arrival.z, 2)
  assert.deepEqual(registry.project({ ...site.position, map: site.map }), { x: 6, top: -6 })
  assert.equal(registry.resolve('sign', '1910')?.year, '1930')
  assert.equal(registry.resolve('sign', '1920'), undefined)
  assert.equal(registry.resolve('missing', '1910'), undefined)
})

test('room lookup uses the first matching zone within a floor and requires one fallback', () => {
  const locations = {
    entry: { floor: 'lower', inside: 'default' },
    west: { floor: 'lower', inside: ({ x }: Point) => x < 0 },
    north: { floor: 'lower', inside: ({ z }: Point) => z < 0 },
    balcony: { floor: 'upper', inside: 'default' },
  } as const
  const position = { x: -1, y: 0, z: -1 }
  const lower = floorLocator(locations, 'lower')
  const upper = floorLocator(locations, 'upper')
  assert.equal(lower(position), 'west')
  assert.equal(upper(position), 'balcony')
  assert.equal(lower({ ...position, x: 1 }), 'north')
  assert.equal(lower({ ...position, x: 1, z: 1 }), 'entry')
  assert.throws(() => floorLocator({ west: locations.west }, 'lower'), /Missing default/)
  assert.throws(
    () => floorLocator({ ...locations, other: locations.entry }, 'lower'),
    /Multiple default/
  )
})

test('fixed and layout-dependent floors use the same surface for feet and eyes', () => {
  const lobby = defineFloor({ height: -1, eyeHeight: 1.5 })
  assert.equal(lobby.height(8, 9), -1)
  assert.equal(lobby.eyeY(8, 9), 0.5)

  const terrace = defineFloor({
    eyeHeight: 1.5,
    height: (x, z, stage: 'raised' | 'flat') => (stage === 'raised' && x < 1 && z > 2 ? 0.25 : 0),
  })
  assert.equal(terrace.eyeY(0, 3, 'raised'), 1.75)
  assert.equal(terrace.eyeY(0, 3, 'flat'), 1.5)
  assert.equal(terrace.eyeY(1, 3, 'raised'), 1.5)
  void (() => {
    // @ts-expect-error An era-dependent surface needs the current layout.
    terrace.eyeY(0, 3)
  })
})

test('stairs have bounded step and incline profiles in either direction', () => {
  const flight = stairFlight({ steps: 3, tread: 0.5, rise: 0.25 })
  const samples = [-3, 0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 5]
  assert.deepEqual(samples.map(flight.stepped), [0, 0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75, 0.75])
  assert.deepEqual(
    samples.reverse().map(flight.incline),
    [0.75, 0.75, 0.625, 0.5, 0.375, 0.25, 0.125, 0, 0]
  )
})
