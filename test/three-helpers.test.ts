import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Box3,
  BoxGeometry,
  Color,
  Frustum,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
} from 'three'
import {
  canvasY,
  drawList,
  frameViewport,
  MirrorBatches,
  setCameraPose,
  viewFrustum,
  viewportY,
  visibleMeshes,
} from '@/three'

test('a cropped reflection does not affect the next full camera pass', () => {
  const camera = new PerspectiveCamera(90, 1, 0.1, 50)
  const frustum = new Frustum()
  const projection = new Matrix4()
  const edge = new Box3(new Vector3(3, 0, -5), new Vector3(4, 1, -4))
  const crop = new Matrix4().makeScale(2, 1, 1)
  assert.ok(viewFrustum(camera, frustum, projection).intersectsBox(edge))
  assert.ok(!viewFrustum(camera, frustum, projection, crop).intersectsBox(edge))
  assert.ok(viewFrustum(camera, frustum, projection).intersectsBox(edge))
})

test('camera helpers share a pose and frustum without taking ownership of visible objects', () => {
  const view = new PerspectiveCamera(70, 1, 0.1, 100)
  frameViewport(view, 900, 600)
  assert.equal(view.aspect, 1.5)
  setCameraPose(view, { x: 1, y: 2, z: 0, yaw: Math.PI / 2, pitch: 0 })
  view.updateMatrixWorld()
  const frustum = new Frustum()
  assert.equal(viewFrustum(view, frustum, new Matrix4()), frustum)
  const scene = new Scene()
  const box = new BoxGeometry()
  const material = new MeshBasicMaterial()
  const front = new Mesh(box, material)
  front.position.set(-4, 2, 0)
  const behind = front.clone()
  behind.position.x = 5
  const hidden = front.clone()
  hidden.visible = false
  const otherLayer = front.clone()
  otherLayer.layers.set(3)
  scene.add(front, behind, hidden, otherLayer)
  scene.updateMatrixWorld()
  assert.ok(frustum.intersectsBox(new Box3().setFromObject(front)))
  assert.deepEqual(visibleMeshes(scene, view).visible.children, [front])
  assert.deepEqual(visibleMeshes(scene, view, () => false).visible.children, [])
  assert.equal(front.parent, scene)
  assert.equal(scene.children.length, 4)
})

test('Safari toolbar extensions preserve framing and touch rays across rotation', () => {
  const camera = new PerspectiveCamera(77)
  for (const [width, height, screen] of [
    [393, 695, 852],
    [852, 285, 393],
    [393, 852, 852],
  ]) {
    const base = new PerspectiveCamera(77, width / height)
    const frame = frameViewport(camera, width, height, screen)
    assert.equal(frame.height, screen)
    for (const y of [-1, -0.25, 0, 0.75, 1]) {
      const point = new Vector3(0.25, y, 0.5).unproject(base)
      const actual = new Vector3(0.25, canvasY(camera, y), 0.5).unproject(camera)
      assert.ok(actual.distanceTo(point) < 1e-9)
      const projected = point.project(camera).y
      assert.ok(Math.abs(viewportY(camera, projected) - y) < 1e-9)
      assert.ok(
        Math.abs(((1 - projected) * screen) / 2 - frame.top - ((1 - y) * height) / 2) < 1e-9
      )
    }
  }
})

test('instance selection shares transforms and skips uploads when the order is unchanged', () => {
  const geometry = new BoxGeometry()
  const first = new InstancedMesh(geometry, new MeshBasicMaterial(), 3)
  const second = new InstancedMesh(geometry, new MeshBasicMaterial(), 3)
  const matrices = [0, 1, 2].map((x) => new Matrix4().makeTranslation(x, 0, 0))
  const colors = [0xff0000, 0xffffff, 0x0000ff].map((c) => new Color(c))
  for (const [i, c] of colors.entries()) first.setColorAt(i, c)
  const list = drawList([first, second], 3, matrices)
  assert.equal(first.instanceMatrix, second.instanceMatrix)
  for (let pass = 0; pass < 2; pass++) {
    list.add(2, matrices[2])
    list.add(0, matrices[0])
    list.finish()
    assert.equal(first.instanceMatrix.version, 1)
    assert.equal(first.instanceColor!.version, 1)
    assert.equal(first.count, 2)
    assert.equal(second.count, 2)
    const matrix = new Matrix4()
    second.getMatrixAt(0, matrix)
    assert.deepEqual(matrix, matrices[2])
    assert.deepEqual(Array.from(first.instanceColor!.array.slice(0, 6)), [0, 0, 1, 1, 0, 0])
  }
  list.finish()
  assert.equal(first.visible, false)
  list.add(0, matrices[0])
  list.finish()
  assert.equal(second.visible, true)
  assert.equal(first.instanceMatrix.version, 2)
})

test('restoring a reflection only unhides objects that the pass itself hid', () => {
  const mirror = new MirrorBatches()
  const camera = new PerspectiveCamera(60, 1, 0.1, 100)
  const visible = new Mesh(new BoxGeometry().translate(0, 0, -5), new MeshBasicMaterial())
  const outside = new Mesh(new BoxGeometry().translate(0, 0, 5), visible.material)
  const hidden = outside.clone()
  hidden.visible = false
  for (const mesh of [visible, outside, hidden]) mirror.addStatic(mesh)
  mirror.prepare(viewFrustum(camera), true)
  assert.equal(visible.visible, true)
  assert.equal(outside.visible, false)
  assert.equal(hidden.visible, false)
  mirror.restore()
  assert.equal(outside.visible, true)
  assert.equal(hidden.visible, false)
})
