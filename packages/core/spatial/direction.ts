import type { Arrival, Bearing, Facade } from '@/core/spatial/coordinates.js'
export function createDirection() {
  return { dx: 0, dz: 0, x: 0, y: 0, z: 0 }
}

export function viewDirection(
  { yaw, pitch }: Pick<Arrival, 'yaw' | 'pitch'>,
  out = createDirection()
) {
  const dx = -Math.sin(yaw)
  const dz = -Math.cos(yaw)
  const horizontal = Math.cos(pitch)
  out.dx = dx
  out.dz = dz
  out.x = dx * horizontal
  out.y = Math.sin(pitch)
  out.z = dz * horizontal
  return out
}

export function facesDirection(
  player: Arrival,
  target: Bearing | Facade,
  direction?: ReturnType<typeof viewDirection>
) {
  const { x, z, yaw, pitch } = player
  if (Math.abs(pitch) >= target.maxPitch) return false
  if (target.kind === 'bearing') {
    const [start, end] = target.yaw
    const turn = 2 * Math.PI
    const offset = (((yaw - start) % turn) + turn) % turn
    return offset > 0 && offset < end - start
  }
  const { dx, dz } = direction ?? viewDirection(player)
  const across = target.axis === 'x'
  const origin = across ? x : z
  const normal = across ? dx : dz
  const distance = (target.at - origin) / normal
  if (!Number.isFinite(distance) || distance <= 0) return false
  const { through } = target
  if (through) {
    const depth = (through.at - origin) / normal
    if (depth > 0 && depth < distance) {
      const offset = across ? z + dz * depth : x + dx * depth
      if (offset < through.span[0] || offset > through.span[1]) return false
    }
  }
  const hit = across ? z + dz * distance : x + dx * distance
  return hit >= target.span[0] && hit <= target.span[1]
}

// Compare the view direction with the target, allowing a slightly wider
// angle on exit so small movements at the edge don't restart the timer.
export function facingTarget(
  direction: ReturnType<typeof viewDirection>,
  dx: number,
  dy: number,
  dz: number,
  degrees: number,
  alreadyLooking: boolean
) {
  const forward = dx * direction.x + dy * direction.y + dz * direction.z
  const angle = degrees + (alreadyLooking ? 4 : 0)
  return forward > Math.cos((angle * Math.PI) / 180) * Math.hypot(dx, dy, dz)
}
