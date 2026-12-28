import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blocked, bounds, createMovement, makeRoom, move, radius, within } from '@/core/movement.ts'
import { mainFloor, spatial, walkable } from '@/starter/place.ts'

test('the same movement follows a stepped floor going forward and backward', () => {
  const player = spatial.resolve('atrium', '1975').arrival
  const motion = createMovement(player, {
    moveBy: (dx, dz) => move(player, dx, dz, walkable),
    eyeY: mainFloor.eyeY,
  })
  for (const z of [0.1, -0.175, -0.525, -0.85, -2, -0.85, -0.525, -0.175, 0.1, 3]) {
    motion.walk(1, 0, player.z - z)
    assert.ok(Math.abs(player.z - z) < 1e-9)
    assert.equal(player.y, mainFloor.eyeY(0, z))
  }
  motion.look(-Math.PI / 2, 3)
  assert.equal(player.pitch, -1.49)
  motion.look(0, -3, 1)
  assert.equal(player.pitch, 1)
  const { x } = player
  motion.walk(0.25, 0, 1)
  assert.ok(Math.abs(player.x - x + 0.25) < 1e-9)
})

test('a blocked step keeps the intended approach without walking through a rail or counting footsteps', () => {
  const player = { x: 0, y: 1.6, z: 1, yaw: 0, pitch: 0 }
  const rail = [bounds(0, 0, 10, 0.02)]
  const allowed = (x: number, z: number) => !blocked(x, z, radius, rail)
  const motion = createMovement(player, {
    stride: 0.5,
    moveBy: (dx, dz) => move(player, dx, dz, allowed),
    eyeY: () => 1.6,
  })
  assert.ok(motion.walk(1, 0, 4))
  const stopped = player.z
  assert.ok(stopped > radius)
  assert.equal(motion.walk(1, 0, 1), false)
  assert.equal(motion.dz, -1)
  assert.equal(player.z, stopped)
  motion.walk(1, 1, 1)
  assert.ok(Math.abs(player.x - Math.SQRT1_2) < 1e-9)
  assert.ok(player.z > radius)
})

test('layout recovery respects the surface, preserves the pose and reports a blocked search', () => {
  const player = { x: 0, y: 2, z: 0, yaw: 0.7, pitch: -0.1 }
  const original = { ...player }
  assert.ok(makeRoom(player, () => true, 1))
  assert.deepEqual(player, original)
  assert.equal(
    makeRoom(player, () => false, 0.3),
    false
  )
  assert.equal(
    makeRoom(player, () => false, Infinity),
    false
  )
  assert.deepEqual(player, original)
  const clear = (x: number, z: number) => z < -0.1 || x >= 0.25
  assert.ok(makeRoom(player, clear, 0.5, (_, z) => z >= -0.05))
  assert.ok(player.x >= 0.25 && player.x <= 0.3)
  assert.deepEqual({ ...player, x: 0, z: 0 }, original)
})

test('tangent edges remain walkable and straight travel only checks the moving axis', () => {
  const area = bounds(0, 0, 10, 4)
  assert.ok(within(5 - radius, 2 - radius, radius, area))
  assert.equal(within(5 - radius + 0.001, 0, radius, area), false)
  const player = { x: 0, z: 0 }
  let checks = 0
  const allowed = (x: number, z: number) => {
    checks++
    return within(x, z, radius, area)
  }
  move(player, 0, 0, allowed)
  move(player, 0, Infinity, allowed)
  assert.equal(checks, 0)
  move(player, 0, 0.12, allowed)
  assert.equal(checks, 2)
  assert.equal(player.z, 0.12)
})

test('cardinal views stay exactly still when a wall blocks forward motion', () => {
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const player = { x: 0, y: 1.6, z: 0, yaw, pitch: 0 }
    const allowed = (x: number, z: number) => Math.abs(x) < 0.01 && Math.abs(z) < 0.01
    const movement = createMovement(player, {
      moveBy: (dx, dz) => move(player, dx, dz, allowed),
      eyeY: () => 1.6,
    })
    for (let i = 0; i < 60; i++) movement.walk(1, 0, 0.15)
    assert.equal(player.x, 0)
    assert.equal(player.z, 0)
    // A deliberate diagonal still lets the visitor slide along the wall.
    movement.look(0.05, 0)
    movement.walk(1, 0, 0.05)
    assert.ok(Math.hypot(player.x, player.z) > 0)
  }
})

test('round visitor bounds allow tangency at a wall and clear the corner diagonally', () => {
  const wall = [bounds(1, 2, 2, 4)]
  assert.ok(!blocked(2.5, 2, 0.5, wall))
  assert.ok(blocked(2.49, 2, 0.5, wall))
  assert.ok(!blocked(2.4, 4.4, 0.5, wall))
  assert.ok(blocked(2.3, 4.3, 0.5, wall))
})
