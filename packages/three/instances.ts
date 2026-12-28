import type { InstancedMesh, Matrix4 } from 'three'

// Every material on a fixture uses the same transforms. Share a single
// buffer across those draws and only upload it when the selection changes.
export function drawList(meshes: InstancedMesh[], layer: number, initial?: Matrix4[]) {
  const first = meshes[0]
  for (const mesh of meshes) {
    mesh.layers.set(layer)
    mesh.instanceMatrix = first.instanceMatrix
  }
  initial?.forEach((matrix, i) => {
    first.setMatrixAt(i, matrix)
  })
  // Keep per-instance colors paired with the compacted transforms.
  const colors = meshes.flatMap(({ instanceColor }) =>
    instanceColor ? [{ target: instanceColor, source: instanceColor.clone() }] : []
  )
  const order = new Int32Array(first.count).fill(-1)
  let count = 0,
    changed = false
  return {
    add(i: number, matrix: Matrix4) {
      if (order[count] !== i) {
        order[count] = i
        first.setMatrixAt(count, matrix)
        for (const { target, source } of colors) target.copyAt(count, source, i)
        changed = true
      }
      count++
    },
    finish() {
      if (changed) {
        first.instanceMatrix.needsUpdate = true
        for (const { target } of colors) target.needsUpdate = true
      }
      for (const mesh of meshes) {
        mesh.visible = count > 0
        mesh.count = count
      }
      count = 0
      changed = false
    },
  }
}
