import { Box3, Raycaster, Vector3 } from 'three'
import type { Arrival, Bearing, Extent, Facade, Volume } from '@/core/spatial/coordinates.js'
import { createDirection, facesDirection, viewDirection } from '@/core/spatial/direction.js'

function limit(axis: Extent, side: 0 | 1) {
  return typeof axis === 'number' ? axis : axis[side]
}

export function volumeBox({ x, y, z }: Volume) {
  return new Box3(
    new Vector3(limit(x, 0), limit(y, 0), limit(z, 0)),
    new Vector3(limit(x, 1), limit(y, 1), limit(z, 1))
  )
}

export type DestinationTarget<Id, Player, Areas> = {
  id: Id
  assist?: (
    player: Player,
    current: boolean,
    direction: ReturnType<typeof viewDirection>
  ) => boolean
  targets: readonly {
    target: Bearing | Facade | { kind: 'bounds' }
    eligible: (areas: Areas) => boolean
    boxes: readonly Box3[]
  }[]
}

export class DestinationSelector<Id extends string, Player extends Arrival, Areas> {
  private obstacles: readonly Box3[] = []
  private readonly aim = createDirection()
  private readonly ray = new Raycaster().ray
  private readonly point = new Vector3()
  private readonly sight = new Raycaster().ray
  private readonly hit = new Vector3()

  // Cache the first obstruction for all targets along the camera ray.
  private obstructionDistance() {
    const { ray, hit } = this
    let squared = Infinity
    for (const blocker of this.obstacles) {
      if (ray.intersectBox(blocker, hit))
        squared = Math.min(squared, hit.distanceToSquared(ray.origin))
    }
    return Math.sqrt(squared) + 0.001
  }

  private clear(point: Vector3) {
    const { sight, hit, ray } = this
    sight.origin.copy(ray.origin)
    sight.direction.subVectors(point, ray.origin)
    const distance = sight.direction.length()
    if (distance <= 0) return false
    sight.direction.divideScalar(distance)
    for (const blocker of this.obstacles) {
      if (sight.intersectBox(blocker, hit) && hit.distanceTo(ray.origin) < distance - 0.001)
        return false
    }
    return true
  }

  private angleToPoint() {
    const { point } = this
    if (!this.clear(point)) return Infinity
    return this.sight.direction.angleTo(this.ray.direction)
  }

  private approachAngle(box: Box3, limit = Infinity) {
    const { point, ray } = this
    // Project the sight line to the target depth and clamp to the nearest edge.
    box.getCenter(point)
    const depth = point.sub(ray.origin).dot(ray.direction)
    if (depth <= 0 || depth > limit) return Infinity
    ray.at(depth, point)
    box.clampPoint(point, point)
    const angle = this.angleToPoint()
    if (angle < Infinity) return angle

    // An obstacle can hide the middle of a target while leaving either end visible.
    const axis = box.min.x === box.max.x ? 'z' : 'x'
    point[axis] = box.min[axis]
    const first = this.angleToPoint()
    point[axis] = box.max[axis]
    return Math.min(first, this.angleToPoint())
  }

  private readonly available: Id[] = []

  // Reuse the area checks from the latest selection during the grace period.
  eligible(id: Id) {
    return this.available.includes(id)
  }

  select({
    player,
    areas,
    entries,
    obstacles,
    facing,
    allowEdges = false,
    exclude,
    maxApproachAngle = Math.PI / 6,
    retentionAngle = Math.PI / 90,
  }: {
    player: Player
    areas: Areas
    entries: readonly DestinationTarget<Id, Player, Areas>[]
    obstacles: readonly Box3[]
    facing?: Id
    allowEdges?: boolean
    exclude?: Box3
    maxApproachAngle?: number
    retentionAngle?: number
  }): Id | undefined {
    const aim = viewDirection(player, this.aim)
    this.available.length = 0
    const { ray, point } = this
    this.obstacles = obstacles
    ray.origin.copy(player)
    ray.direction.copy(aim)
    if (exclude && ray.intersectsBox(exclude)) return
    let limit: number | undefined
    let closestSquared = Infinity
    let bestAngle = maxApproachAngle
    let selected: Id | undefined
    let direction: Id | undefined
    for (const { id, targets, assist } of entries) {
      const current = facing === id
      let approaching: boolean | undefined
      for (const { target, eligible, boxes } of targets) {
        if (!eligible(areas)) continue
        if (this.available.at(-1) !== id) this.available.push(id)
        if (target.kind !== 'bounds') {
          if (!direction && facesDirection(player, target, aim)) direction = id
          continue
        }
        for (const box of boxes) {
          if (ray.intersectBox(box, point)) {
            const squared = point.distanceToSquared(ray.origin)
            limit ??= this.obstructionDistance()
            if (squared < closestSquared && squared <= limit * limit) {
              closestSquared = squared
              selected = id
            }
          }
          if (closestSquared < Infinity || !assist) continue
          approaching ??= assist(player, current, aim)
          if (!approaching) continue
          // Let callers opt into visible edges around partial obstructions.
          if (!allowEdges) limit ??= this.obstructionDistance()
          const angle =
            this.approachAngle(box, allowEdges ? undefined : limit) - (current ? retentionAngle : 0)
          if (angle < bestAngle) {
            bestAngle = angle
            selected = id
          }
        }
      }
    }
    return selected ?? direction
  }
}
