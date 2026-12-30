export type Point = Readonly<{ x: number; y: number; z: number }>
export type SpatialPoint<MapId, Year> = Point & { map: MapId; year: Year }
export type Extent = number | readonly [min: number, max: number]
export type Volume = { x: Extent; y: Extent; z: Extent }
export type Arrival = { x: number; y: number; z: number; yaw: number; pitch: number }
export type Pin = { x: number; top: number }

export function lookAt({ x, y, z }: Point, target: Point): Arrival {
  return {
    x,
    y,
    z,
    yaw: Math.atan2(x - target.x, z - target.z),
    pitch: Math.atan2(target.y - y, Math.hypot(target.x - x, target.z - z)),
  }
}

export type Bearing = {
  kind: 'bearing'
  yaw: readonly [start: number, end: number]
  maxPitch: number
}
export type Facade = {
  kind: 'facade'
  axis: 'x' | 'z'
  at: number
  span: readonly [number, number]
  // An optional parallel opening between the viewer and the target.
  through?: { at: number; span: readonly [number, number] }
  maxPitch: number
}

export function center({ x, y, z }: Volume): Point {
  const mid = (axis: Extent) => (typeof axis === 'number' ? axis : (axis[0] + axis[1]) / 2)
  return { x: mid(x), y: mid(y), z: mid(z) }
}
