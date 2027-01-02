import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, Group, Mesh, PerspectiveCamera, PlaneGeometry, Vector2, Vector3 } from 'three'
import {
  DestinationSelector,
  pickCloserLook,
  pickIntersection,
  pickVisibleMesh,
  setupCloserLook,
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

function print(width: number, z: number) {
  const mesh = new Mesh(new PlaneGeometry(width, 1))
  mesh.position.z = z
  mesh.updateMatrixWorld()
  return mesh
}

test('a closer look frames the nearest visible artwork in reach at its world size', () => {
  const camera = new PerspectiveCamera()
  const center = new Vector2()
  const far = print(2, -6)
  const near = print(0.5, 0)
  // A frame can place, turn and scale its artwork.
  const frame = new Group()
  frame.add(near)
  frame.position.set(0.1, 0, -3)
  frame.rotation.z = Math.PI / 2
  frame.scale.setScalar(2)
  frame.updateMatrixWorld()
  const look = pickCloserLook(camera, center, [far, undefined, near])!
  assert.ok(Math.abs(look.width - 1) < 1e-6)
  assert.ok(new Vector3().copy(look.center).distanceTo(frame.position) < 1e-6)
  assert.deepEqual(pickCloserLook(camera, center, [near, far]), look)
  frame.visible = false
  assert.equal(pickCloserLook(camera, center, [far, near])?.width, 2)
  assert.equal(pickCloserLook(camera, center, [far, near], 5), undefined)
  assert.equal(pickCloserLook(camera, new Vector2(0.9, 0.9), [far]), undefined)
})

test('any input can open a closer look and the next one closes it before other actions', () => {
  const camera = new PerspectiveCamera()
  const focus = setupFocus({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, camera)
  const artwork = print(0.4, -3)
  const door = { opens: 'hall' }
  let picks = 0
  const closer = setupCloserLook(focus, (pointer) => {
    picks++
    return pointer.x ? door : pickCloserLook(camera, pointer, [artwork])
  })
  const center = new Vector2()
  const aside = new Vector2(0.5, 0)
  // Application targets pass through untouched, and nothing is open to close.
  assert.equal(closer.targetAt(aside), door)
  assert.equal(closer.activate(closer.targetAt(aside)), false)
  assert.equal(closer.activate(undefined), false)
  assert.equal(closer.dismiss(), false)
  assert.ok(!focus.inspecting)

  // Select the artwork, then select anywhere to return.
  assert.ok(closer.activate(closer.targetAt(center)))
  focus.advance(0.4, false)
  assert.ok(focus.inspecting && camera.zoom > 1)
  picks = 0
  assert.ok(closer.activate(closer.targetAt(aside)))
  assert.equal(picks, 0, 'the scene is not searched while zoomed in')
  assert.ok(!focus.inspecting)
  focus.advance(0.25, false)
  assert.equal(camera.zoom, 1)

  // A key or button closes it once, then resumes its usual action.
  closer.activate(closer.targetAt(center))
  assert.equal(closer.dismiss(), true)
  assert.equal(closer.dismiss(), false)

  // Walking away first leaves a stale exit with nothing to do.
  closer.activate(closer.targetAt(center))
  const stale = closer.targetAt(center)
  focus.advance(0.1, true)
  assert.ok(closer.activate(stale))
  assert.ok(!focus.inspecting)
})
