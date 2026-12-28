import {
  type Camera,
  Group,
  type Material,
  type Mesh,
  type Scene,
  Texture,
  type WebGLRenderer,
} from 'three'
import type { VisitRecorder } from '@/core/scenes/timing.js'
import { frameBudget, runViewSlice } from '@/three/slice.js'
import { visibleMeshes } from '@/three/visibility.js'

export type TextureRenderer = Pick<WebGLRenderer, 'initTexture'> & {
  properties?: Pick<WebGLRenderer['properties'], 'get'>
  textureReady?: (texture: Texture) => boolean
}

export function textureReady(renderer: TextureRenderer, texture: Texture) {
  if (renderer.textureReady) return renderer.textureReady(texture)
  // Stock WebGLTextures records the uploaded version per context. Disposal
  // and context restoration clear it. An unknown version still needs initTexture.
  const record = renderer.properties?.get?.(texture) as { __version?: number } | undefined
  return record?.__version === texture.version
}

// Stock Three initializes geometry on first draw.
type Renderer = WebGLRenderer & TextureRenderer & { initGeometry?: (mesh: Mesh) => void }

type Preparation = {
  opening?: boolean
  timings?: VisitRecorder
  mirror?: () => MirrorTarget
}

export type MirrorTarget = {
  camera: Camera
  getRenderTarget(): NonNullable<ReturnType<WebGLRenderer['getRenderTarget']>>
}

export type MirrorProjection = {
  surface: MirrorTarget & { project(viewer: Camera): boolean }
  reflected?: () => Group
  restoreCamera?: boolean
}

export type FirstView = Omit<Preparation, 'mirror'> & {
  compileScene?: Scene
  select?: () => void
  reflection?: (mesh: Mesh) => MirrorProjection | undefined
}

// Compile the linear shader variant without drawing or clearing the target.
function compileMirror(renderer: Renderer, scene: Scene, surface: MirrorTarget, group: Group) {
  const previous = renderer.getRenderTarget()
  const face = renderer.getActiveCubeFace?.()
  const level = renderer.getActiveMipmapLevel?.()
  try {
    renderer.setRenderTarget(surface.getRenderTarget())
    renderer.compile(group, surface.camera, scene)
  } finally {
    renderer.setRenderTarget(previous, face, level)
  }
}

// Only touch loaded assets. Render targets must be initialized by their own
// passes. Shared uniforms and repeated materials often point to the same map.
export function* meshUploads(meshes: Iterable<Mesh>) {
  const seen = new Set<Texture>()
  const materials = new Set<Material>()
  const values: unknown[] = []
  for (const mesh of meshes) {
    yield mesh
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      // Instances still need their own buffers. Only the maps are shared.
      if (materials.has(material)) continue
      materials.add(material)
      values.length = 0
      for (const key in material) {
        if (key === 'map' || key.endsWith('Map')) values.push(material[key as keyof Material])
      }
      if ('uniforms' in material) {
        for (const uniform of Object.values(
          material.uniforms as Record<string, { value: unknown }>
        ))
          values.push(uniform.value)
      }
      for (const map of values) {
        if (
          !(map instanceof Texture) ||
          seen.has(map) ||
          map.isRenderTargetTexture ||
          'isDepthTexture' in map ||
          !map.version ||
          !map.image ||
          map.image.complete === false
        )
          continue
        seen.add(map)
        yield map
      }
    }
  }
}

// Submit links first so the driver can work while buffers and maps arrive.
// The regular draw still owns shadows, mirror passes and all render callbacks.
export async function prepareFirstView(
  renderer: Renderer,
  scene: Scene,
  camera: Camera,
  options: FirstView = {}
) {
  const checkpoint = frameBudget(options.opening ? 14 : 8)
  for (const _ of firstViewSteps(renderer, scene, camera, options)) await checkpoint()
}

export function* firstViewSteps(
  renderer: Renderer,
  scene: Scene,
  camera: Camera,
  { select, compileScene = scene, reflection, ...options }: FirstView = {}
) {
  camera.updateMatrixWorld()
  scene.updateMatrixWorld()
  const layers = camera.layers.mask
  let meshes: Mesh[]
  try {
    select?.()
    meshes = visibleMeshes(scene, camera).visible.children as Mesh[]
  } finally {
    if (!options.opening) camera.layers.mask = layers
  }
  const first = renderer.info.programs?.length ?? 0
  const resources = new Set(meshes)
  if (reflection) {
    for (const mesh of meshes) {
      const pass = reflection(mesh)
      if (!pass) continue
      const { surface, reflected, restoreCamera = true } = pass
      const prior = restoreCamera ? surface.camera.clone() : undefined
      try {
        if (!surface.project(camera)) continue
        const group = reflected ? reflected() : visibleMeshes(scene, surface.camera).visible
        const visit = options.timings?.visit
        const start = visit?.start()
        compileMirror(renderer, compileScene, surface, group)
        visit?.record('shader', start)
        for (const child of group.children) resources.add(child as Mesh)
      } finally {
        if (prior) surface.camera.copy(prior)
      }
      yield
    }
  }
  yield* submit(renderer, compileScene, camera, meshes, options, resources, first)
}

// Both arrival and idle work advance this iterator. A yield separates shader
// batches, individual uploads and potentially blocking driver queries.
export function* prepareMeshes(
  renderer: Renderer,
  scene: Scene,
  camera: Camera,
  meshes: Mesh[],
  options: Preparation = {}
) {
  yield* submit(
    renderer,
    scene,
    camera,
    meshes,
    options,
    meshes,
    renderer.info.programs?.length ?? 0
  )
}

function* submit(
  renderer: Renderer,
  scene: Scene,
  camera: Camera,
  meshes: Mesh[],
  { opening, timings, mirror }: Preparation,
  resources: Iterable<Mesh>,
  first: number
) {
  const programs = renderer.info.programs
  const group = new Group()
  for (let i = 0; i < meshes.length; i += 12) {
    group.children = meshes.slice(i, i + 12)
    const visit = timings?.visit
    const start = visit?.start()
    if (mirror) compileMirror(renderer, scene, mirror(), group)
    else renderer.compile(group, camera, scene)
    visit?.record('shader', start)
    yield
  }
  for (const item of meshUploads(resources)) {
    if (item instanceof Texture) {
      if (textureReady(renderer, item)) continue
    } else if (!renderer.initGeometry) continue
    const visit = timings?.visit
    const start = visit?.start()
    if (item instanceof Texture) renderer.initTexture(item)
    else renderer.initGeometry?.(item)
    visit?.record(item instanceof Texture ? 'texture' : 'buffer', start)
    yield item
  }
  // Three resolves uniforms and attributes lazily on first use. Spread the
  // driver queries for new programs across the same travel budget.
  if (!opening && programs) {
    for (const program of programs.slice(first)) {
      const visit = timings?.visit
      const start = visit?.start()
      program.getUniforms()
      visit?.record('shader', start)
      yield
    }
  }
}

// Restore the renderer before the next draw, including when compilation fails.
export function withShadowMap<T>(
  renderer: Pick<WebGLRenderer, 'shadowMap'>,
  enabled: boolean,
  draw: () => T
): T {
  const previous = renderer.shadowMap.enabled
  renderer.shadowMap.enabled = enabled
  try {
    return draw()
  } finally {
    renderer.shadowMap.enabled = previous
  }
}

// A hidden view and a visit consume the same iterator. Keep at most one
// camera/layout alive, and never hold a renderer setting across a yield.
export function stagedView(renderer: Pick<WebGLRenderer, 'shadowMap'>, shadows: boolean) {
  let key: string | undefined
  let steps: ReturnType<typeof firstViewSteps> | undefined

  function nextStep() {
    const step = steps?.next()
    if (step?.done) steps = undefined
    return step
  }

  function advance(id: string, start: () => ReturnType<typeof firstViewSteps>) {
    return withShadowMap(renderer, shadows, () => {
      try {
        if (key !== id) {
          steps = start()
          key = id
        }
        if (steps) runViewSlice(nextStep)
        return !!steps
      } catch (error) {
        clear()
        throw error
      }
    })
  }
  function clear() {
    key = undefined
    steps = undefined
  }
  return {
    advance,
    clear,
    ready: (id: string) => key === id && !steps,
    async finish(id: string, start: () => ReturnType<typeof firstViewSteps>) {
      const checkpoint = frameBudget()
      while (advance(id, start)) {
        const pending = steps
        await checkpoint()
        // Another camera or a release may have retired this iterator.
        if (steps !== pending) return
      }
    },
  }
}
