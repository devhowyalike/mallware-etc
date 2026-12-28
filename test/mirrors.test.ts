import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Box3,
  BoxGeometry,
  Frustum,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
} from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { MirrorBatches, mirrorPasses, solidFaces, through } from '@/three'

test('one pane can keep a shared reflection visible and resizing resets the active target', () => {
  const viewer = new PerspectiveCamera()
  const scene = new Scene()
  const mirror = new Reflector(new PlaneGeometry(), { textureWidth: 128, textureHeight: 64 })
  mirror.position.z = -3
  const front = new Box3(new Vector3(-1, -1, -3), new Vector3(1, 1, -3))
  const behind = front.clone().translate(new Vector3(0, 0, 6))
  let visible = true
  let restored = 0
  const passes = mirrorPasses<string>(scene, viewer, {
    prepare(_, reflection) {
      assert.deepEqual(reflection?.panes, [front])
    },
    restore() {
      restored++
    },
  })
  passes.add(mirror, () => visible, 'studio', [front, behind])
  passes.before(viewer)
  passes.before(mirror.camera)
  assert.equal(passes.activeMirror(), mirror)
  passes.reflected(mirror)
  assert.equal(restored, 1)
  passes.setScale(0.5)
  assert.equal(mirror.getRenderTarget().width, 64)
  assert.equal(passes.activeMirror(), undefined)
  visible = false
  passes.selectViewer()
  assert.ok(!mirror.visible)
  visible = true
  passes.selectViewer()
  assert.ok(mirror.visible)
  passes.release()
})

test('a wall hides a complete box and retains one that crosses its edge', () => {
  const hidden = solidFaces([{ face: 3, left: -1, right: 1, bottom: 0, top: 3 }])
  const box = new Box3(new Vector3(-0.5, 1, 5), new Vector3(0.5, 2, 6))
  assert.ok(hidden(new Vector3(0, 1, 0), box))
  assert.ok(!hidden(new Vector3(3, 1, 0), box))
  box.max.y = 4
  assert.ok(!hidden(new Vector3(0, 1, 0), box))
})

test('a reflected fixture needs a sightline through a pane, including at the frame edge', () => {
  const box = (x: number, y: number, z: number) =>
    new Box3().setFromCenterAndSize(new Vector3(x, y, z), new Vector3(0.4, 0.4, 0.4))

  const pane = new Box3(new Vector3(-1, 1, 0), new Vector3(1, 3, 0))
  const eye = new Vector3(0, 2, -2)
  assert.ok(through(eye, pane, box(2.15, 2, 2)))
  assert.ok(!through(eye, pane, box(3, 2, 2)))
  assert.ok(!through(eye, pane, box(0, 5, 2)))
  assert.ok(!through(eye, pane, box(0, 2, -1)))
  assert.ok(through(new Vector3(0, 2, 2), pane, box(0, 2, -2)))
})

test('mirror bounds follow indexed vertices through the final partial block', () => {
  const left = new BoxGeometry().translate(-4, -3, -5)
  const right = new BoxGeometry().translate(4, 3, 5)
  const geometry = mergeGeometries([left, right])
  const indices = geometry.index!.array
  // Repeat a single triangle to fill one block, then a different triangle
  // from the other box. Unreferenced corners must not enlarge either box.
  const triangle = Array.from(indices.slice(-3))
  geometry.setIndex([...Array.from({ length: 128 }, () => triangle).flat(), ...indices.slice(0, 3)])
  const mesh = new Mesh(geometry)
  const mirrors = new MirrorBatches()
  mirrors.addProxy(mesh, 0)
  const frustum = new Frustum()
  const seen: Box3[] = []
  frustum.intersectsBox = (bounds) => {
    seen.push(bounds.clone())
    return false
  }
  mirrors.prepare(frustum, false)
  const expected = [triangle, Array.from(indices.slice(0, 3))].map((face) => {
    const bounds = new Box3()
    for (const index of face)
      bounds.expandByPoint(new Vector3().fromBufferAttribute(geometry.attributes.position, index))
    return bounds.expandByScalar(0.01)
  })
  assert.deepEqual(seen, expected)
  assert.equal(mesh.visible, false)
  mirrors.restore()
  assert.equal(mesh.visible, true)
})
