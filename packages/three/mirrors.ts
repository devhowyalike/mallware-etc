import { type Box3, type Camera, Frustum, Matrix4, type Scene, type Vector3 } from 'three'
import type { Reflector } from 'three/addons/objects/Reflector.js'
import { restrictMirror } from '@/three/restrict-mirror.js'
import { viewFrustum, visibleMeshes } from '@/three/visibility.js'

type Reflection<Room> = { room: Room; panes: Box3[]; crop: Matrix4 }

// One pass per surface, even when several disjoint panes share its plane.
export function mirrorPasses<Room, Surface extends Reflector = Reflector>(
  scene: Scene,
  viewer: Camera,
  {
    refresh,
    select,
    prepare,
    restore,
  }: {
    refresh?: (camera: Camera) => boolean
    select?: (frustum: Frustum) => boolean
    prepare?: (camera: Camera, reflection?: Reflection<Room>) => void
    restore?: () => void
  } = {}
) {
  type Visible = (eye: Vector3, pane: Box3) => boolean
  const walls: {
    surface: Surface
    visible: Visible
    panes: Box3[]
    reflection: Reflection<Room>
    width: number
    height: number
  }[] = []
  const projection = new Matrix4()
  const frustum = new Frustum()
  const reflections = new Map<Camera, Reflection<Room>>()
  function add(surface: Surface, visible: Visible, room: Room, panes: Box3[]) {
    const reflection = { room, panes: [] as Box3[], crop: new Matrix4() }
    reflections.set(surface.camera, reflection)
    scene.add(surface)
    if (refresh) {
      const reflect = surface.onBeforeRender
      surface.onBeforeRender = (...args) => {
        if (refresh(surface.camera)) reflect.apply(surface, args)
      }
    }
    const { width, height } = surface.getRenderTarget()
    walls.push({ surface, visible, panes, reflection, width, height })
  }

  let renderedMirror: Surface | undefined
  function before(camera: Camera) {
    if (camera === viewer) return selectViewer()
    renderedMirror ??= walls.find(({ surface }) => surface.camera === camera)?.surface
    prepare?.(camera, reflections.get(camera))
  }
  function selectViewer() {
    const camera = viewer
    viewFrustum(camera, frustum, projection)
    const enabled = select?.(frustum) ?? true
    for (const { surface, visible, panes, reflection } of walls) {
      reflection.panes.length = 0
      if (enabled) {
        for (const pane of panes) {
          if (frustum.intersectsBox(pane) && visible(camera.position, pane))
            reflection.panes.push(pane)
        }
      }
      surface.visible = reflection.panes.length > 0
      if (surface.visible) restrictMirror(surface, reflection.panes, projection, reflection.crop)
    }
  }
  return {
    add,
    before,
    selectViewer,
    reflected(surface: Surface) {
      try {
        prepare?.(surface.camera, reflections.get(surface.camera))
        return visibleMeshes(scene, surface.camera).visible
      } finally {
        restore?.()
      }
    },
    activeMirror: () => renderedMirror,
    release() {
      renderedMirror = undefined
      for (const { surface } of walls) surface.getRenderTarget().dispose()
    },
    setScale(scale: number) {
      renderedMirror = undefined
      for (const { surface, width, height } of walls) {
        surface.getRenderTarget().setSize(width * scale, height * scale)
      }
    },
  }
}
