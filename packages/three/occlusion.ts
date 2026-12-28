import type { Box3, Vector3 } from 'three'

type Face = { face: number; left: number; right: number; bottom: number; top: number }

// A box within the width of a solid face can peek around its edge at
// the farthest point. Retain anything that might extend above or below.
export function solidFaces(faces: readonly Face[], depth: 'x' | 'z' = 'z', margin = 0.01) {
  const across = depth === 'z' ? 'x' : 'z'
  const firstFace = Math.min(...faces.map(({ face }) => face))
  return function hidden(eye: Vector3, { min, max }: Box3) {
    if (min[depth] < firstFace - margin / 10) return false
    for (const { face, left, right, bottom, top } of faces) {
      if (
        min[across] <= left ||
        max[across] >= right ||
        min[depth] < face - margin / 10 ||
        eye[depth] >= face - 2 * margin
      )
        continue
      const t = (face - margin - eye[depth]) / (max[depth] - eye[depth])
      return (
        Math.min(eye.y, min.y) > bottom &&
        Math.max(eye.y, max.y) < top &&
        eye[across] + t * (min[across] - eye[across]) > left &&
        eye[across] + t * (max[across] - eye[across]) < right
      )
    }
    return false
  }
}
