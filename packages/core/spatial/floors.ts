// Bind one height rule for arrival, movement and changes of layout.
// Use numeric coordinates so walking does not allocate temporary points.
export function defineFloor<Layout = void>({
  height,
  eyeHeight,
}: {
  height: number | ((x: number, z: number, layout: Layout) => number)
  eyeHeight: number
}) {
  const sample = typeof height === 'number' ? () => height : height
  return {
    height: sample,
    eyeY: (x: number, z: number, layout: Layout) => sample(x, z, layout) + eyeHeight,
  }
}

// Measure distance from the first riser along the direction of travel.
// Some places follow each tread. Others smooth the camera along the slope.
export function stairFlight({
  steps,
  tread,
  rise,
}: {
  steps: number
  tread: number
  rise: number
}) {
  const slope = rise / tread
  const height = steps * rise
  return {
    steps,
    tread,
    rise,
    slope,
    height,
    stepped: (distance: number) => Math.min(steps, Math.max(0, Math.ceil(distance / tread))) * rise,
    incline: (distance: number) => Math.min(height, Math.max(0, distance) * slope),
  }
}
