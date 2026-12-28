import type { Box3, Vector3 } from 'three'

// Project both depth extremes of the box onto a solid plane. Keep
// grazing rays whenever either end can clear an edge of the occluder.
export function projectedBounds(eye: Vector3, { min, max }: Box3, near: number, far: number) {
  return (axis: 'x' | 'y' | 'z', low: number, high: number) => {
    const origin = eye[axis]
    const a = min[axis] - origin,
      b = max[axis] - origin
    return origin + Math.min(a * near, a * far) > low && origin + Math.max(b * near, b * far) < high
  }
}

// Test a box against the four edges of a vertical opening as seen from the
// eye. Extend each edge to both ends of the box's depth interval. This errs
// on the side of keeping an instance when only a corner could be visible.
export function through(eye: Vector3, opening: Box3, box: Box3) {
  const depth = opening.min.x === opening.max.x ? 'x' : 'z'
  const across = depth === 'x' ? 'z' : 'x'
  const distance = opening.min[depth] - eye[depth]
  if (Math.abs(distance) < 0.01) return true
  const a = (box.min[depth] - eye[depth]) / distance
  const b = (box.max[depth] - eye[depth]) / distance
  const near = Math.max(1, Math.min(a, b))
  const far = Math.max(a, b)
  if (far < 1) return false
  function overlaps(axis: 'x' | 'y' | 'z') {
    const low = opening.min[axis] - eye[axis]
    const high = opening.max[axis] - eye[axis]
    return (
      box.max[axis] >= eye[axis] + Math.min(low * near, low * far) - 0.02 &&
      box.min[axis] <= eye[axis] + Math.max(high * near, high * far) + 0.02
    )
  }
  return overlaps(across) && overlaps('y')
}
