import {
  Box3,
  type BufferGeometry,
  InstancedMesh,
  Matrix4,
  type Object3D,
  ShaderMaterial,
  type ShaderMaterialParameters,
  type Vector3,
} from 'three'
import { drawList } from '@/three/instances.js'

// Three caches the current program per material. Separate mixed draws
// while sharing the live uniforms and preserving material sort order.
export function shaderPair(parameters: ShaderMaterialParameters, mixed: boolean) {
  const regular = new ShaderMaterial(parameters)
  return { regular, instanced: mixed ? new ShaderMaterial(parameters) : regular }
}

// Group by first appearance, preserving source order within each section.
export function materialBatches<K, S extends string>(
  order: readonly S[],
  merge: (pieces: BufferGeometry[]) => BufferGeometry
) {
  const groups = new Map<K, Map<S, BufferGeometry[]>>()
  return {
    add(key: K, section: S, geometry: BufferGeometry) {
      let group = groups.get(key)
      if (!group) {
        group = new Map(order.map((section) => [section, []]))
        groups.set(key, group)
      }
      group.get(section)!.push(geometry)
    },
    build() {
      return Array.from(groups, ([key, group]) => {
        const ranges = {} as Record<S, number>
        const pieces = order.flatMap((section) => {
          const parts = group.get(section)!
          ranges[section] = parts.reduce<number>(
            (sum, geo) => sum + (geo.index ?? geo.attributes.position).count,
            0
          )
          return parts
        })
        return { key, geometry: merge(pieces), ranges }
      })
    },
  }
}

// Reflection passes can run inside the viewer draw. Each pass needs
// independent transforms and colors but shares geometry and materials.
export function instanceBatch({
  parent,
  locations,
  meshes,
  layer,
  reflectionLayer,
  detail,
}: {
  parent: Object3D
  locations: readonly (Matrix4 | readonly [number, number, number])[]
  meshes: InstancedMesh[]
  layer: number
  reflectionLayer?: number
  detail?: { distant: InstancedMesh[]; near: number; far: number }
}) {
  const transforms = locations.map((p) =>
    p instanceof Matrix4 ? p : new Matrix4().makeTranslation(...p)
  )
  const direct = drawList(meshes, layer, transforms)
  const distant = detail?.distant ?? []
  const far = detail ? drawList(distant, layer, transforms) : undefined
  const reduced = detail ? new Uint8Array(locations.length) : undefined
  const local = new Box3()
  for (const mesh of [...meshes, ...distant]) {
    mesh.geometry.computeBoundingBox()
    local.union(mesh.geometry.boundingBox!)
    mesh.computeBoundingSphere()
    parent.add(mesh)
  }
  const bounds = transforms.map((t) => local.clone().applyMatrix4(t))
  function writer(list: ReturnType<typeof drawList>, low?: typeof far) {
    return {
      add(i: number, mode: 'full' | 'reduced' | Vector3 = 'full') {
        let target = list
        if (low && detail && reduced) {
          if (typeof mode !== 'string') {
            const threshold = reduced[i] ? detail.near : detail.far
            reduced[i] = Number(bounds[i].distanceToPoint(mode) > threshold)
            if (reduced[i]) target = low
          } else if (mode === 'reduced') target = low
        }
        target.add(i, transforms[i])
      },
      finish() {
        list.finish()
        low?.finish()
      },
    }
  }
  const reflected =
    reflectionLayer === undefined
      ? undefined
      : writer(
          drawList(
            meshes.map((mesh) => {
              const copy = new InstancedMesh(mesh.geometry, mesh.material, locations.length)
              if (mesh.instanceColor)
                copy.instanceColor = mesh.instanceColor.clone() as typeof mesh.instanceColor
              copy.boundingSphere = mesh.boundingSphere
              parent.add(copy)
              return copy
            }),
            reflectionLayer
          )
        )
  return { bounds, direct: writer(direct, far), reflected }
}
