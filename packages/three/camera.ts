import { MathUtils, type PerspectiveCamera } from 'three'
import type { Arrival } from '@/core/spatial/coordinates.js'

export function setCameraPose(camera: PerspectiveCamera, pose: Arrival) {
  camera.position.set(pose.x, pose.y, pose.z)
  camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
}

export function fitWidth(aspect: number, halfWidth: number, min: number, max: number) {
  return MathUtils.clamp(MathUtils.radToDeg(2 * Math.atan(halfWidth / aspect)), min, max)
}
