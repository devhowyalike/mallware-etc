import type { Arrival } from '@/core/spatial/coordinates.js'

export const radius = 0.218
export const maxWalkStep = 0.065

export type Footprint = { x: number; z: number; width: number; depth: number }
export type Bounds = [x0: number, z0: number, x1: number, z1: number]

export function bounds(x: number, z: number, width: number, depth: number): Bounds {
  return [x - width / 2, z - depth / 2, x + width / 2, z + depth / 2]
}

// Inset an outside boundary by the visitor radius. At a shared edge
// use the place's own opening rule instead of insetting both rooms.
export function within(x: number, z: number, radius: number, [x0, z0, x1, z1]: Bounds) {
  return x >= x0 + radius && x <= x1 - radius && z >= z0 + radius && z <= z1 - radius
}

// A visitor can brush a corner or stand tangent to an edge.
export function blocked(x: number, z: number, radius: number, obstacles: readonly Bounds[]) {
  for (const [x0, z0, x1, z1] of obstacles) {
    const dx = Math.max(x0 - x, 0, x - x1)
    const dz = Math.max(z0 - z, 0, z - z1)
    if (dx * dx + dz * dz < radius * radius) return true
  }
  return false
}

// The place decides which level is active and what blocks it. Keep that
// decision outside the movement math so it can change while walking.
export type Walkable = (x: number, z: number) => boolean

export function move(p: { x: number; z: number }, dx: number, dz: number, allowed: Walkable) {
  // Substep so even fast movement cannot tunnel through a narrow rail.
  const n = Math.ceil(Math.hypot(dx, dz) / maxWalkStep)
  if (!n || !Number.isFinite(n)) return
  const stepX = dx / n,
    stepZ = dz / n
  // Ignore rounding in sin and cos at right angles so a visitor stopped
  // at a wall stays still instead of drifting sideways by a fraction of a pixel.
  const moveX = Math.abs(stepX) >= Number.EPSILON
  const moveZ = Math.abs(stepZ) >= Number.EPSILON
  for (let i = 0; i < n; i++) {
    if (moveX && allowed(p.x + stepX, p.z)) p.x += stepX
    if (moveZ && allowed(p.x, p.z + stepZ)) p.z += stepZ
  }
}

export function createMovement(
  player: Arrival,
  {
    moveBy,
    eyeY,
    stride,
  }: {
    moveBy(dx: number, dz: number): void
    eyeY(x: number, z: number): number
    stride?: number
  }
) {
  let sinceStep = 0
  const movement = { look, walk, dz: 0 }

  function look(x: number, y: number, maxPitch = 1.49) {
    player.yaw -= x
    player.pitch = Math.max(-1.49, Math.min(maxPitch, player.pitch - y))
  }

  function walk(forward: number, right: number, distance: number) {
    const scale = distance / Math.max(1, Math.hypot(right, forward))
    const { x, z, yaw } = player
    const c = Math.cos(yaw),
      s = Math.sin(yaw)
    // A door can react to the intended direction even if collision stops the step.
    movement.dz = (-s * right - c * forward) * scale
    moveBy((c * right - s * forward) * scale, movement.dz)
    player.y = eyeY(player.x, player.z)
    if (!stride) return false

    // Count distance actually covered, carrying the remainder into the next frame.
    sinceStep += Math.hypot(player.x - x, player.z - z)
    if (sinceStep < stride) return false
    sinceStep %= stride
    return true
  }
  return movement
}

// A layout change can put furniture around a visitor. Search outward
// from the original pose, facing the same way, within the permitted area.
// Leave the visitor in place if no reachable point is clear.
export function makeRoom(
  player: { x: number; z: number },
  allowed: Walkable,
  maxDistance: number,
  reachable?: Walkable
) {
  if (allowed(player.x, player.z)) return true
  if (!Number.isFinite(maxDistance)) return false
  for (let r = 0.05; r < maxDistance; r += 0.05) {
    for (let i = 0; i < 32; i++) {
      const a = (i * Math.PI) / 16
      const x = player.x + r * Math.sin(a),
        z = player.z - r * Math.cos(a)
      if ((!reachable || reachable(x, z)) && allowed(x, z)) {
        player.x = x
        player.z = z
        return true
      }
    }
  }
  return false
}
