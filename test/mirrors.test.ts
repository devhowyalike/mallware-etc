import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, PerspectiveCamera, PlaneGeometry, Scene, Vector3 } from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { mirrorPasses, solidFaces } from '@/three'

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
