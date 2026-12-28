import { Box3, type Frustum, type Mesh, type Object3D, Vector3 } from 'three'

// Only the reflected index buffers can change while the main draw is pending.
// Test contiguous blocks from both ends, retaining one draw and the original
// ordering even when there are hidden blocks between visible ones.
const blockSize = 128 * 3
export class MirrorBatches {
  private tests: ((frustum: Frustum, lights: boolean) => void)[] = []
  private hidden: Object3D[] = []

  // Static vertices must already be in world coordinates.
  addStatic(mesh: Mesh) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const bounds = mesh.geometry.boundingBox!.clone().expandByScalar(0.01)
    this.tests.push((frustum) => {
      if (!frustum.intersectsBox(bounds)) this.hide(mesh)
    })
  }

  addMoving(root: Object3D) {
    const bounds = new Box3()
    this.tests.push((frustum) => {
      if (!frustum.intersectsBox(bounds.setFromObject(root).expandByScalar(0.01))) this.hide(root)
    })
  }

  addProxy(mesh: Mesh, lights: number, skipped?: { reflected: number }) {
    const geometry = mesh.geometry
    const positions = geometry.attributes.position
    const indices = geometry.index!.array
    const blocks: Box3[] = []
    // Accumulate extrema in locals during scene construction. Only the
    // completed bounds need to be stored for subsequent mirror passes.
    for (let start = 0; start < indices.length; start += blockSize) {
      const end = Math.min(start + blockSize, indices.length)
      let x0 = Infinity,
        y0 = Infinity,
        z0 = Infinity
      let x1 = -Infinity,
        y1 = -Infinity,
        z1 = -Infinity
      for (let i = start; i < end; i++) {
        const index = indices[i]
        const x = positions.getX(index)
        const y = positions.getY(index)
        const z = positions.getZ(index)
        x0 = Math.min(x0, x)
        y0 = Math.min(y0, y)
        z0 = Math.min(z0, z)
        x1 = Math.max(x1, x)
        y1 = Math.max(y1, y)
        z1 = Math.max(z1, z)
      }
      blocks.push(new Box3(new Vector3(x0, y0, z0), new Vector3(x1, y1, z1)).expandByScalar(0.01))
    }
    this.tests.push((frustum, showLights) => {
      let first = 0,
        last = blocks.length - 1
      while (first <= last && !frustum.intersectsBox(blocks[first])) first++
      if (first > last) return this.hide(mesh)
      while (last > first && !frustum.intersectsBox(blocks[last])) last--
      const start = Math.max(first * blockSize, showLights ? 0 : lights)
      const end = Math.min((last + 1) * blockSize, indices.length - (skipped?.reflected ?? 0))
      if (end <= start) return this.hide(mesh)
      geometry.setDrawRange(start, end - start)
    })
  }

  private hide(mesh: Object3D) {
    if (mesh.visible) {
      mesh.visible = false
      this.hidden.push(mesh)
    }
  }

  prepare(frustum: Frustum, lights: boolean) {
    for (const test of this.tests) test(frustum, lights)
  }

  // A mirror draws inside the viewer pass. Undo only our own changes before
  // the next camera sees these meshes, leaving era and interaction state alone.
  restore() {
    for (const mesh of this.hidden) mesh.visible = true
    this.hidden.length = 0
  }
}
