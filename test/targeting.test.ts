import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, Mesh, PerspectiveCamera, Vector2, Vector3 } from 'three'
import { DestinationSelector, pickVisibleMesh, setupFocus, volumeBox } from '@/three'

test('a display behind a partition remains eligible but cannot be selected', () => {
  const player = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
  const selector = new DestinationSelector<string, typeof player, boolean>()
  const box = volumeBox({ x: [-1, 1], y: [-1, 1], z: -4 })
  const target = { kind: 'bounds' as const }
  const entries = [
    { id: 'display', targets: [{ target, boxes: [box], eligible: (enabled: boolean) => enabled }] },
  ]
  const view = { entries, player, areas: true }
  assert.equal(selector.select({ ...view, obstacles: [] }), 'display')
  assert.equal(
    selector.select({ ...view, obstacles: [box.clone().translate(new Vector3(0, 0, 2))] }),
    undefined
  )
  assert.ok(selector.eligible('display'))
})

test('a visitor can inspect a visible display and leave zoom with reduced motion', () => {
  const camera = new PerspectiveCamera()
  const display = new Mesh(new BoxGeometry())
  display.position.z = -4
  display.updateMatrixWorld()
  assert.equal(pickVisibleMesh(camera, new Vector2(), display), display)
  const focus = setupFocus({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, camera)
  focus.focusOn(display.position, 1)
  focus.advance(0, false, true)
  assert.ok(camera.zoom > 1)
  focus.advance(0, true, true)
  assert.equal(camera.zoom, 1)
})
