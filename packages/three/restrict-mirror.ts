import { type Box3, type Matrix4, Vector4 } from 'three'
import type { Reflector } from 'three/addons/objects/Reflector.js'

// A planar reflection reverses the viewer's horizontal screen coordinate.
// Bound the sampled texels, allowing two extra pixels for filtering. If a
// pane crosses the eye plane, its projected corners cannot bound it safely.
const clip = new Vector4()
export function restrictMirror(
  surface: Reflector,
  panes: Box3[],
  projection: Matrix4,
  crop: Matrix4
) {
  crop.identity()
  const target = surface.getRenderTarget()
  const { width, height } = target
  target.scissorTest = false
  let left = width,
    bottom = height,
    right = 0,
    top = 0
  for (const { min, max } of panes) {
    for (let i = 0; i < 4; i++) {
      clip.set(i & 1 ? min.x : max.x, i & 2 ? min.y : max.y, i & 1 ? min.z : max.z, 1)
      clip.applyMatrix4(projection)
      if (clip.w <= 0) return
      const u = ((1 - clip.x / clip.w) * width) / 2
      const v = ((1 + clip.y / clip.w) * height) / 2
      left = Math.min(left, Math.floor(u) - 2)
      right = Math.max(right, Math.ceil(u) + 2)
      bottom = Math.min(bottom, Math.floor(v) - 2)
      top = Math.max(top, Math.ceil(v) + 2)
    }
  }
  left = Math.max(left, 0)
  bottom = Math.max(bottom, 0)
  right = Math.min(right, width)
  top = Math.min(top, height)
  if (right <= left || top <= bottom) return
  target.scissor.set(left, bottom, right - left, top - bottom)
  target.scissorTest = true
  // Map the padded scissor to clip space for culling only. The camera and
  // texture projection still cover the full target, including at the eye plane.
  const w = right - left
  const h = top - bottom
  crop.makeScale(width / w, height / h, 1)
  crop.setPosition((width - left - right) / w, (height - bottom - top) / h, 0)
}
