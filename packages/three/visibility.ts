import { type Camera, Frustum, Group, Matrix4, Mesh, type Scene } from 'three'

// Render loops can pass their own scratch frustum and matrix.
export function viewFrustum(
  camera: Camera,
  frustum = new Frustum(),
  projection = new Matrix4(),
  crop?: Matrix4
) {
  projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  if (crop) projection.premultiply(crop)
  return frustum.setFromProjectionMatrix(projection)
}

export function visibleMeshes(scene: Scene, camera: Camera, include?: (mesh: Mesh) => boolean) {
  const frustum = viewFrustum(camera)
  const visible = new Group()
  scene.traverseVisible((object) => {
    if (!(object instanceof Mesh) || !object.layers.test(camera.layers)) return
    if (include && !include(object)) return
    if (!Array.isArray(object.material) && !object.material.visible) return
    if (object.frustumCulled && !frustum.intersectsObject(object)) return
    // compile() traverses hidden descendants too. Borrow the visible meshes
    // without reparenting them or changing their world transforms.
    visible.children.push(object)
  })
  return { visible, frustum }
}
