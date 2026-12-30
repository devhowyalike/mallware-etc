import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color, InstancedMesh, Matrix4 } from 'three'
import { move, radius } from '@/core/movement.ts'
import { createCalendar, definePlace } from '@/core/place.ts'
import { createTravel } from '@/core/travel/agent.ts'
import { createNetwork } from '@/core/travel/network.ts'
import { buildHall } from '@/starter/hall.ts'
import {
  displays,
  flight,
  getBusy,
  mainFloor,
  palettes,
  roomAt,
  spatial,
  walkable,
} from '@/starter/place.ts'

test('a place owns its fallback order and resolves visits without changing preferred years', async () => {
  const calendar = createCalendar(['1900', '1910', '1990'], { '1900': ['1990'] })
  const place = definePlace({
    calendar,
    start: 'east',
    locations: {
      east: { section: 'shared', label: 'East', years: ['1900'] },
      west: {
        section: 'shared',
        label: 'West',
        years: ['1910', '1990'],
        yearLabels: { '1990': 'Annex' },
      },
    },
  })
  const arrival = place.arrival('west', '1900')
  assert.deepEqual(arrival, { preferred: '1900', destination: 'west', name: 'Annex', year: '1990' })
  const visits: string[] = []
  const travel = createTravel(place)({
    network: createNetwork(),
    sections: {
      shared: {
        jobs: () => [],
        ready: (year) => visits.at(-1) === year,
        async prepare(year) {
          visits.push(year)
        },
      },
    },
  })
  assert.equal(travel.state.current, 'east')
  await travel.plan('west', arrival.preferred)?.()
  travel.arrived('west')
  assert.equal(travel.plan('west', '1990'), undefined)
  await travel.plan('east', arrival.preferred)?.()
  assert.deepEqual(visits, ['1990', '1900'])
  void (() => {
    // @ts-expect-error The calendar excludes this year.
    travel.plan('east', '2000')
    // @ts-expect-error Only the place's own destinations are valid.
    travel.plan('gallery', '1900')
  })
})

test('a calendar without a matching fallback uses the nearest year and breaks ties in declaration order', () => {
  const { yearAt } = createCalendar(['1900', '1910', '1920', '1980'], { '1900': ['1910'] })
  assert.equal(yearAt(['1980', '1920'], '1900'), '1920')
  assert.equal(yearAt(['1980'], '1900'), '1980')
  assert.equal(yearAt(['1900', '1980'], '1920'), '1900')
  assert.equal(yearAt(['1920', '1900'], '1910'), '1920')
})

test('walk through the opening in both directions and stop at the shop display', () => {
  const p = spatial.resolve('atrium', '1975').arrival
  move(p, 0, -9, walkable)
  assert.equal(roomAt(p), 'gallery')
  assert.equal(mainFloor.height(p.x, p.z), 3 * 0.15)
  move(p, 0, 9, walkable)
  assert.equal(roomAt(p), 'atrium')
  assert.equal(mainFloor.height(p.x, p.z), 0)
  move(p, 3, 0, walkable)
  move(p, 0, -9, walkable)
  const front = displays[1][3] + radius
  assert.ok(p.z >= front && p.z < front + 0.2)
})

test('GET BUSY shares geometry and material across two rooms and optional artwork', () => {
  const hall = buildHall()
  hall.paint([0xffffff])
  for (const year of getBusy.calendar.years) {
    hall.apply(year)
    const batches = hall.scene.children.filter((o) => o instanceof InstancedMesh)
    assert.equal(batches.length, 3)
    for (const batch of batches) assert.ok(batch.count <= batch.instanceMatrix.count)
    assert.equal(new Set(batches.map((b) => b.geometry)).size, 1)
    assert.equal(new Set(batches.map((b) => b.material)).size, 1)
    const triangles = batches.reduce((n, b) => n + (b.count * b.geometry.index!.count) / 3, 0)
    assert.equal(triangles, 4188)
  }
})

test('the hall changes both room palettes in place and keeps the original mural', (t) => {
  const hall = buildHall()
  t.after(hall.dispose)
  hall.paint([0x238e91])
  const [atrium, gallery, mural] = hall.scene.children.filter((o) => o instanceof InstancedMesh)
  const color = new Color()
  function colors(batch: InstancedMesh) {
    return Array.from({ length: batch.count }, (_, i) => {
      batch.getColorAt(i, color)
      return color.getHex()
    })
  }
  hall.apply('1975')
  const rooms = [atrium, gallery]
  const original = rooms.map(colors)
  const fixed = colors(mural)
  const buffers = rooms.map((room) => room.instanceColor!)
  const versions = buffers.map((buffer) => buffer.version)
  hall.apply('1975')
  assert.deepEqual(
    buffers.map((buffer) => buffer.version),
    versions
  )
  hall.apply('1999')
  assert.ok(hall.ready('1999') && !hall.ready('1975'))
  const renovated = rooms.map(colors)
  for (const [i, room] of rooms.entries()) {
    assert.equal(room.instanceColor, buffers[i])
    assert.equal(buffers[i].version, versions[i] + 1)
    const wall = room === gallery ? 'galleryWall' : 'wall'
    assert.ok(original[i].includes(palettes['1975'].colors[wall]))
    assert.ok(renovated[i].includes(palettes['1999'].colors[wall]))
  }
  const before = original.flat()
  const after = renovated.flat()
  const changed = before.flatMap((hex, i) => (hex === after[i] ? [] : [i]))
  assert.deepEqual(
    new Set(changed.map((i) => before[i])),
    new Set(Object.values(palettes['1975'].colors))
  )
  assert.deepEqual(
    new Set(changed.map((i) => after[i])),
    new Set(Object.values(palettes['1999'].colors))
  )
  assert.deepEqual(colors(mural), fixed)
  hall.apply('1975')
  assert.deepEqual(rooms.map(colors), original)
})

test('the gallery landing and every tread match the walking surface', () => {
  const hall = buildHall()
  const matrix = new Matrix4()
  for (let i = 0; i < flight.steps; i++) {
    const z = -(i + 0.5) * flight.tread
    const surfaces: number[] = []
    for (const batch of hall.scene.children) {
      if (!(batch instanceof InstancedMesh)) continue
      for (let j = 0; j < batch.count; j++) {
        batch.getMatrixAt(j, matrix)
        const m = matrix.elements
        if (Math.abs(m[12]) < m[0] / 2 && Math.abs(z - m[14]) < m[10] / 2 && m[13] < 1)
          surfaces.push(m[13] + m[5] / 2)
      }
    }
    assert.equal(surfaces.length, 1)
    assert.ok(Math.abs(surfaces[0] - mainFloor.height(0, z)) < 1e-6)
  }
})
