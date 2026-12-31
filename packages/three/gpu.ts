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
import { runViewSlice, shadersPending, sleepingBudget, waitForShaders } from '@/three/slice.js'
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

type Program = NonNullable<WebGLRenderer['info']['programs']>[number] & {
  isReady?: () => boolean
}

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
  // Compile against the same format without allocating the full mirror.
  transientTarget?: boolean
}

export type FirstView = Omit<Preparation, 'mirror'> & {
  compileScene?: Scene
  select?: () => void
  reflection?: (mesh: Mesh) => MirrorProjection | undefined
}

// Collect programs before yielding. The renderer reorders its list when one is
// released and replaces the list after a lost context.
function collectPrograms(renderer: Renderer, fresh: Program[], compile: () => void) {
  const count = renderer.info.programs?.length ?? 0
  compile()
  fresh.push(...(renderer.info.programs?.slice(count) ?? []))
}

// Compile the linear shader variant without drawing or clearing the target.
function compileMirror(
  renderer: Renderer,
  scene: Scene,
  surface: MirrorTarget,
  group: Group,
  transient = false
) {
  const previous = renderer.getRenderTarget()
  const face = renderer.getActiveCubeFace?.()
  const level = renderer.getActiveMipmapLevel?.()
  const target = surface.getRenderTarget()
  const temporary = transient ? target.clone() : undefined
  try {
    temporary?.setSize(1, 1)
    renderer.setRenderTarget(temporary ?? target)
    renderer.compile(group, surface.camera, scene)
  } finally {
    try {
      renderer.setRenderTarget(previous, face, level)
    } finally {
      temporary?.dispose()
    }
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
  const { checkpoint, sleep } = sleepingBudget(options.opening ? 14 : 8)
  for (const step of firstViewSteps(renderer, scene, camera, options))
    await (step === shadersPending ? sleep(waitForShaders) : checkpoint())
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
  const fresh: Program[] = []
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
        collectPrograms(renderer, fresh, () =>
          compileMirror(renderer, compileScene, surface, group, pass.transientTarget)
        )
        visit?.record('shader', start)
        for (const child of group.children) resources.add(child as Mesh)
      } finally {
        if (prior) surface.camera.copy(prior)
      }
      yield
    }
  }
  yield* submit(renderer, compileScene, camera, meshes, options, resources, fresh)
}

// Both arrival and idle work advance this iterator. A yield separates shader
// batches, individual uploads and driver queries. It yields shadersPending
// while the driver is still linking.
export function* prepareMeshes(
  renderer: Renderer,
  scene: Scene,
  camera: Camera,
  meshes: Mesh[],
  options: Preparation = {}
) {
  yield* submit(renderer, scene, camera, meshes, options, meshes, [])
}

function* submit(
  renderer: Renderer,
  scene: Scene,
  camera: Camera,
  meshes: Mesh[],
  { opening, timings, mirror }: Preparation,
  resources: Iterable<Mesh>,
  fresh: Program[]
) {
  const group = new Group()
  for (let i = 0; i < meshes.length; i += 12) {
    group.children = meshes.slice(i, i + 12)
    const visit = timings?.visit
    const start = visit?.start()
    collectPrograms(renderer, fresh, () => {
      if (mirror) compileMirror(renderer, scene, mirror(), group)
      else renderer.compile(group, camera, scene)
    })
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
  if (!opening) yield* resolvePrograms(renderer, fresh, timings)
}

// Give up when no link finishes for this long. The first draw then waits for
// the driver, so a visit is never held behind a program that never reports.
const linkTimeout = 3000
const pollInterval = 4
// After a timeout, later batches skip the wait for this long at most.
const retryAfter = 30_000
// Programs that ran out of time, by the renderer's program list. A restored
// context starts a new list, so its links get the full wait again.
const timedOut = new WeakMap<Program[], { late: Program[]; retry: number }>()

// Without KHR_parallel_shader_compile, Three reports every program as ready.
// An adapter that cannot answer leaves the program to the first draw.
function linkState(program: Program): 'ready' | 'linking' | 'unknown' {
  if (typeof program.isReady !== 'function') return 'ready'
  try {
    return program.isReady() === true ? 'ready' : 'linking'
  } catch {
    return 'unknown'
  }
}

// Skip the wait while the driver has yet to finish any of the programs that
// timed out. One late link shows that it does report, only slowly.
function skipsWait(programs: Program[]) {
  const timeout = timedOut.get(programs)
  if (!timeout) return false
  const stuck = timeout.late.every(
    (program) => programs.includes(program) && linkState(program) === 'linking'
  )
  if (stuck && performance.now() < timeout.retry) return true
  timedOut.delete(programs)
  return false
}

// Three resolves uniforms and attributes lazily on first use, which blocks
// until the link finishes. Query finished programs one step at a time.
function* resolvePrograms(renderer: Renderer, fresh: Program[], timings?: VisitRecorder) {
  let waiting = fresh
  let expires: number | undefined
  while (waiting.length) {
    const linking: Program[] = []
    for (const program of waiting) {
      // A lost context finishes nothing. The next draw after its restoration
      // compiles again.
      if (renderer.getContext?.()?.isContextLost?.()) return
      // A released program leaves nothing to query.
      const { programs } = renderer.info
      if (!programs?.includes(program)) continue
      const state = linkState(program)
      if (state === 'linking') linking.push(program)
      if (state !== 'ready') continue
      expires = undefined
      timedOut.delete(programs)
      const visit = timings?.visit
      const start = visit?.start()
      program.getUniforms()
      visit?.record('shader', start)
      yield
    }
    waiting = linking
    const { programs } = renderer.info
    if (!waiting.length || !programs) return
    const now = performance.now()
    if (expires === undefined) {
      if (skipsWait(programs)) return
      expires = now + linkTimeout
    }
    if (now >= expires) {
      timedOut.set(programs, { late: waiting, retry: now + retryAfter })
      return
    }
    // Several slices can share a frame. Ask the driver only once.
    do yield shadersPending
    while (performance.now() < now + pollInterval)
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
  let linking = false
  let worked = false

  function nextStep() {
    const step = steps?.next()
    if (step?.done) steps = undefined
    linking = step?.value === shadersPending
    return step
  }

  function advance(id: string, start: () => ReturnType<typeof firstViewSteps>) {
    return withShadowMap(renderer, shadows, () => {
      try {
        if (key !== id) {
          steps = start()
          key = id
        }
        worked = !!steps && (runViewSlice(nextStep) || !linking)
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
    get complete() {
      return key !== undefined && !steps
    },
    ready: (id: string) => key === id && !steps,
    // Whether the last advance did anything besides wait for the driver.
    worked: () => worked,
    async finish(id: string, start: () => ReturnType<typeof firstViewSteps>) {
      const { checkpoint, sleep } = sleepingBudget()
      while (advance(id, start)) {
        const pending = steps
        await (linking ? sleep(waitForShaders) : checkpoint())
        // Another camera or a release may have retired this iterator.
        if (steps !== pending) return
      }
    },
  }
}
