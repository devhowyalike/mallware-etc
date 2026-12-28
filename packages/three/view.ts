import { PerspectiveCamera, type Scene, Vector2 } from 'three'
import { createMovement, move, type Walkable } from '@/core/movement.js'
import type { Arrival } from '@/core/spatial/coordinates.js'
import { setCameraPose } from '@/three/camera.js'
import { drawingRatio } from '@/three/quality.js'
import { createRenderer } from '@/three/renderer.js'
import { frameViewport } from '@/three/viewport.js'

// Keep the view independent of the page's controls and travel transitions.
export function createView({
  canvas,
  scene,
  arrival,
  walkable,
  eyeY,
  requestDraw,
  acceptStep,
}: {
  canvas: HTMLCanvasElement
  scene: Scene
  arrival: Arrival
  walkable: Walkable
  eyeY(x: number, z: number): number
  requestDraw?(): void
  acceptStep?(next: Readonly<Arrival>): boolean
}) {
  const renderer = createRenderer(canvas)
  const camera = new PerspectiveCamera(66, 1, 0.05, 100)
  const player = { ...arrival }
  const movement = createMovement(player, {
    moveBy: (dx, dz) => move(player, dx, dz, walkable),
    eyeY,
  })
  const size = new Vector2()
  let dirty = true
  function invalidate() {
    dirty = true
    requestDraw?.()
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const ratio = drawingRatio(2, w, h, devicePixelRatio)
    // The initial observer notification can repeat the synchronous resize.
    // Rewriting either canvas dimension would clear the backing buffer.
    renderer.getSize(size)
    if (
      size.x === w &&
      size.y === h &&
      renderer.getPixelRatio() === ratio &&
      camera.aspect === w / h
    )
      return
    frameViewport(camera, w, h)
    renderer.setDrawingBufferSize(w, h, ratio)
    invalidate()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  return {
    player,
    arrive(pose: Arrival) {
      Object.assign(player, pose)
      invalidate()
    },
    advance(forward: number, turn: number, tilt = 0) {
      if (!turn && !forward && !tilt) return
      const { x, y, z, pitch } = player
      if (turn || tilt) movement.look(-turn, tilt)
      if (forward) movement.walk(1, 0, forward)
      // An asynchronous transition can defer this step while it prepares the
      // next scene. Keep any look input from the same frame.
      if (acceptStep && (x !== player.x || z !== player.z) && !acceptStep(player)) {
        player.x = x
        player.y = y
        player.z = z
      }
      if (turn || player.pitch !== pitch || player.x !== x || player.y !== y || player.z !== z)
        invalidate()
    },
    invalidate,
    draw() {
      if (!dirty) return
      setCameraPose(camera, player)
      renderer.render(scene, camera)
      dirty = false
    },
    get stats() {
      return renderer.info.render
    },
    dispose() {
      observer.disconnect()
      renderer.dispose()
    },
  }
}
