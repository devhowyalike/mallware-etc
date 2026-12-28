import {
  MathUtils,
  type Mesh,
  type Object3D,
  type PerspectiveCamera,
  Raycaster,
  type Vector2,
  Vector3,
  type Vector3Like,
} from 'three'
import type { Arrival } from '@/core/spatial/coordinates.js'
import { viewportY } from '@/three/viewport.js'

const ray = new Raycaster()
ray.layers.enableAll()

export function pickIntersection(
  camera: PerspectiveCamera,
  pointer: Vector2,
  object: Object3D,
  maxDistance = Infinity,
  recursive = true
) {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return
  }
  ray.far = maxDistance
  ray.setFromCamera(pointer, camera)
  return ray.intersectObject(object, recursive)[0]
}

export function pickVisibleMesh<T extends Mesh>(
  camera: PerspectiveCamera,
  pointer: Vector2,
  mesh: T | undefined,
  maxDistance = Infinity
) {
  if (mesh && pickIntersection(camera, pointer, mesh, maxDistance, false)) return mesh
}

export function setupFocus(player: Arrival, camera: PerspectiveCamera) {
  let turn: ((t: number) => void) | undefined
  let elapsed = 0
  let inspecting = false
  let startZoom = 1

  function focusOn(target?: Vector3Like, width?: number) {
    turn = undefined
    elapsed = 0
    startZoom = camera.zoom
    inspecting = width !== undefined
    if (!target) return

    const point = new Vector3().copy(target)
    const distance = point.distanceTo(camera.position)
    point.project(camera)
    // An explicit inspection zooms even if the artwork is already centered.
    if (
      !inspecting &&
      Math.abs(point.z) <= 1 &&
      Math.abs(point.x) < 0.6 &&
      Math.abs(viewportY(camera, point.y)) < 0.6
    )
      return

    const { x, y, z, yaw, pitch } = player
    const angle = Math.atan2(x - target.x, z - target.z) - yaw
    const delta = Math.atan2(Math.sin(angle), Math.cos(angle))
    const tilt = Math.atan2(target.y - y, Math.hypot(x - target.x, z - target.z))
    const span = 2 * distance * Math.tan(MathUtils.degToRad(camera.fov / 2))
    const zoom = width
      ? MathUtils.clamp((0.7 * span * Math.min(camera.aspect, 1)) / width, 1, 4)
      : 1
    turn = (t) => {
      player.yaw = yaw + delta * t
      player.pitch = MathUtils.lerp(pitch, MathUtils.clamp(tilt, -1.49, 1.49), t)
      camera.zoom = MathUtils.lerp(startZoom, zoom, t)
    }
  }

  function advance(dt: number, interrupted: boolean, reducedMotion = false) {
    // Release the viewing direction immediately. Held movement must not restart the zoom-out.
    if ((turn || inspecting) && (interrupted || (reducedMotion && !inspecting))) focusOn()
    if (!turn) {
      if (inspecting || camera.zoom === 1) return false
      elapsed += dt
      const t = reducedMotion ? 1 : MathUtils.smoothstep(elapsed, 0, 0.25)
      camera.zoom = MathUtils.lerp(startZoom, 1, t)
      return true
    }
    elapsed += dt
    const t = reducedMotion ? 1 : MathUtils.smoothstep(elapsed, 0, 0.4)
    turn(t)
    if (t === 1) turn = undefined
    return true
  }

  return {
    focusOn,
    advance,
    get inspecting() {
      return inspecting
    },
  }
}
