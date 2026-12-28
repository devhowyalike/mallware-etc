import type { Box3, BufferGeometry, Camera, Material, Mesh, Texture } from 'three'
import { visitAsset } from '@/core/travel/assets.js'
import type { Open, Use } from '@/core/travel/network.js'
import type { AreaPlan } from '@/three/area.js'
import { type TextureRenderer, textureReady } from '@/three/gpu.js'
import type { PreparationStep } from '@/three/slice.js'
import { viewFrustum } from '@/three/visibility.js'

type Mapped = Material & { map: Texture | null }

// A mesh retains its existing fallback until the map arrives. A factory
// can defer a whole fixture shared by several meshes until decode succeeds.
export type TextureAttachment = {
  bounds?: Box3
  sightLine?: (camera: Camera) => boolean
} & ({ mesh: Mesh<BufferGeometry, Mapped> } | { material: () => Mapped })

type Options = {
  camera: Camera
  renderer: TextureRenderer
  open: Open
  decode: Use<Texture>
  redraw: () => void
  anisotropy?: number
  submit?: (meshes: Mesh[]) => Generator<PreparationStep, void>
}

function attach(url: string, target: TextureAttachment, options: Options) {
  const { camera, renderer, submit } = options
  const mesh = 'mesh' in target ? target.mesh : undefined
  let map: Texture | undefined
  let demanded = false
  const owner = visitAsset(
    async () => {
      const texture = await options.open(url, options.decode)
      if (options.anisotropy !== undefined) texture.anisotropy = options.anisotropy
      const material = 'mesh' in target ? target.mesh.material : target.material()
      material.map = texture
      material.needsUpdate = true
      map = texture
      if (demanded) options.redraw()
    },
    (error) => console.warn('Unable to prepare texture', url, error)
  )

  // Preserve the host's render callback. One real draw is enough to
  // demand the texture, even if speculative downloads are disabled.
  function arm() {
    if (!mesh || map || mesh.onBeforeRender === demand) return
    previous = mesh.onBeforeRender
    mesh.onBeforeRender = demand
  }
  let previous: Mesh['onBeforeRender']
  function demand(this: Mesh, ...args: Parameters<Mesh['onBeforeRender']>) {
    this.onBeforeRender = previous
    previous.apply(this, args)
    if (!map) {
      demanded = true
      void owner.preload()
    }
  }
  arm()

  function visible() {
    // Bounds are in world space. A hidden parent may have prevented the
    // previous draw from ever selecting this mesh.
    camera.updateMatrixWorld()
    if (target.bounds) {
      if (!viewFrustum(camera).intersectsBox(target.bounds)) return false
    } else if (mesh?.frustumCulled) {
      mesh.updateWorldMatrix(true, false)
      if (!viewFrustum(camera).intersectsObject(mesh)) return false
    }
    return target.sightLine?.(camera) ?? true
  }

  function* prepare() {
    if (!map) return
    if (mesh && submit) {
      yield* submit([mesh])
    } else if (!textureReady(renderer, map)) {
      renderer.initTexture(map)
      yield map
    }
  }
  return {
    ...owner,
    visible,
    mesh,
    resource: { ready: owner.ready, load: owner.preload, prepare },
    beginVisit() {
      owner.beginVisit()
      arm()
    },
  }
}

export function textureAssets<Name extends string>(
  files: Record<Name, string>,
  targets: Record<NoInfer<Name>, TextureAttachment>,
  options: Options
) {
  const owners = {} as Record<Name, ReturnType<typeof attach>>
  const entries = new Map<string, ReturnType<typeof attach>>()
  for (const name of Object.keys(files) as Name[]) {
    const owner = attach(files[name], targets[name], options)
    owners[name] = owner
    entries.set(name, owner)
  }
  function resources(names: readonly string[]) {
    return names.flatMap((name) => {
      const owner = entries.get(name)
      return owner ? [owner] : []
    })
  }
  return {
    owners,
    meshes: [...entries.values()].flatMap((owner) => (owner.mesh ? [owner.mesh] : [])),
    beginVisit() {
      for (const owner of entries.values()) owner.beginVisit()
    },
    // Unrelated area resources keep their own order and preparation.
    area(
      plan: AreaPlan,
      selection: { active: readonly string[]; idle: readonly string[] }
    ): AreaPlan {
      const active = resources(selection.active)
      const arrival = [...plan.arrival]
      const submit = options.submit
      if (submit && active.some((owner) => owner.mesh)) {
        arrival.push({
          prepare: () =>
            submit(active.flatMap((owner) => (owner.mesh && !owner.ready() ? [owner.mesh] : []))),
        })
      }
      return {
        arrival,
        progressive: [...(plan.progressive ?? []), ...active.map((owner) => owner.resource)],
        idle: [...(plan.idle ?? []), ...resources(selection.idle).map((owner) => owner.resource)],
      }
    },
  }
}
