import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Vector2, Vector3 } from 'three'
import {
  DestinationSelector,
  pickIntersection,
  pickVisibleMesh,
  setupFocus,
  volumeBox,
} from '@/three'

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

test('interrupting a turn toward a display preserves the new heading', () => {
  const player = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
  const focus = setupFocus(player, new PerspectiveCamera())
  focus.focusOn({ x: 4, y: 1, z: -1 })
  assert.ok(focus.advance(0.1, false))
  player.yaw += 0.2
  const manual = { ...player }
  assert.ok(!focus.advance(0.1, true))
  assert.ok(!focus.advance(0.1, false))
  assert.deepEqual(player, manual)
})

test('mesh picking respects parent visibility and caller-supplied reach for 3D objects', () => {
  const camera = new PerspectiveCamera()
  const group = new Group()
  const box = new Mesh(new BoxGeometry())
  group.add(box)
  group.position.z = -6
  group.updateMatrixWorld()
  const center = new Vector2()
  assert.equal(pickVisibleMesh(camera, center, box, 4), undefined)
  // A nearby artwork check must not limit the next group pick.
  assert.equal(pickIntersection(camera, center, group)?.object, box)
  assert.equal(pickVisibleMesh(camera, center, box)?.geometry.parameters.depth, 1)
  group.visible = false
  assert.equal(pickIntersection(camera, center, group), undefined)
  assert.equal(pickVisibleMesh(camera, center, box), undefined)
})

test('inspection zoom fits narrow and wide artwork and holds without requesting extra frames', () => {
  for (const width of [0.138, 0.26]) {
    const camera = new PerspectiveCamera(77, 390 / 844)
    const player = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
    const focus = setupFocus(player, camera)
    const target = new Vector3(0, 0, -1.6)
    focus.focusOn(target, width)
    assert.ok(focus.advance(0.2, false))
    const halfway = camera.zoom
    assert.ok(halfway > 1)
    assert.ok(focus.advance(0.2, false))
    assert.ok(camera.zoom > halfway && camera.zoom <= 4)
    camera.updateProjectionMatrix()
    assert.ok(new Vector3(width / 2, 0, target.z).project(camera).x <= 0.701)
    assert.ok(focus.inspecting)
    assert.ok(!focus.advance(0.1, false))
    const fullZoom = camera.zoom
    assert.ok(focus.advance(0.125, true))
    assert.ok(Math.abs(camera.zoom - (1 + fullZoom) / 2) < 1e-6)
    player.yaw += 0.2
    assert.ok(focus.advance(0.125, true))
    assert.equal(player.yaw, 0.2)
    player.yaw = 0
    assert.equal(camera.zoom, 1)
    assert.ok(!focus.advance(0.1, true))
    assert.ok(!focus.inspecting)

    focus.focusOn(target, width)
    assert.ok(focus.advance(0.01, false, true))
    assert.ok(camera.zoom > halfway)
    assert.ok(!focus.advance(0.01, false, true))
    focus.focusOn()
    assert.ok(focus.advance(0.01, false, true))
    assert.equal(camera.zoom, 1)
  }
})
