import { type Box3, type Camera, type Frustum, type InstancedMesh, Matrix4, type Mesh } from 'three'
import { viewFrustum } from '@/three/visibility.js'

// Borrow only for synchronous queries. Reflection cameras can change between draws.
const view = new Matrix4()
const projection = new Matrix4()
const combined = new Matrix4()
let cached: Frustum | undefined
export function cachedFrustum(camera: Camera) {
  if (
    !cached ||
    !view.equals(camera.matrixWorldInverse) ||
    !projection.equals(camera.projectionMatrix)
  ) {
    view.copy(camera.matrixWorldInverse)
    projection.copy(camera.projectionMatrix)
    cached = viewFrustum(camera, cached, combined)
  }
  return cached
}

export type DrawSection = { box: Box3; end: number }

// Consecutive world-space sections starting at zero, with exclusive ends.
// Own both render hooks. Keep gaps in one draw and restore for picking and shadows.
export function trimDrawRange(mesh: Mesh, sections: readonly DrawSection[]) {
  const geometry = mesh.geometry
  const { start, count } = geometry.drawRange
  mesh.onBeforeRender = (_, __, camera) => {
    const view = cachedFrustum(camera)
    let first = 0,
      last = sections.length - 1
    while (first <= last && !view.intersectsBox(sections[first].box)) first++
    while (last > first && !view.intersectsBox(sections[last].box)) last--
    const offset = first ? sections[first - 1].end : 0
    const end = first > last ? offset : Math.min(start + count, sections[last].end)
    const from = Math.max(start, offset)
    geometry.setDrawRange(from, Math.max(0, end - from))
  }
  mesh.onAfterRender = () => geometry.setDrawRange(start, count)
}

// Static instances only. Preserve order and avoid uploading a new matrix buffer.
export function trimInstanceTail(
  batch: InstancedMesh,
  {
    boxes,
    stride = 1,
    padding = 0,
  }: {
    boxes?: readonly Box3[]
    stride?: number
    padding?: number
  } = {}
) {
  const count = batch.count
  if (
    !Number.isInteger(stride) ||
    stride < 1 ||
    (boxes ? boxes.length * stride !== count : stride !== 1)
  )
    throw new RangeError('Expected one world box per instance group')
  const bounds = boxes ?? instanceBounds(batch, padding)
  batch.onBeforeRender = (_, __, camera) => {
    const view = cachedFrustum(camera)
    let end = bounds.length
    while (end && !view.intersectsBox(bounds[end - 1])) end--
    batch.count = end * stride
  }
  batch.onAfterRender = () => {
    batch.count = count
  }
}

function instanceBounds(batch: InstancedMesh, padding: number) {
  const geometry = batch.geometry
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  batch.updateWorldMatrix(true, false)
  const matrix = new Matrix4()
  return Array.from({ length: batch.count }, (_, i) => {
    batch.getMatrixAt(i, matrix)
    return geometry
      .boundingBox!.clone()
      .applyMatrix4(matrix.premultiply(batch.matrixWorld))
      .expandByScalar(padding)
  })
}
