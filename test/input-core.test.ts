import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGamepadReader, pollGamepads, readStick } from '@/core/input/gamepad.ts'
import { modified, movementKeys } from '@/core/input/keyboard.ts'
import { pointerDrag } from '@/core/input/pointer.ts'

test('movement bindings follow key edges and independent pointer sources', () => {
  const keys = movementKeys()
  assert.equal(keys.press('KeyI'), false)
  assert.equal(keys.press('KeyW'), true)
  keys.press('ArrowUp')
  keys.press('KeyW', false, 9)
  keys.release('KeyW')
  keys.release('ArrowUp')
  assert.equal(keys.forward, 1)
  keys.press('KeyS', false, 10)
  assert.equal(keys.forward, 0)
  keys.release(9)
  assert.equal(keys.forward, -1)
  keys.press('KeyD')
  keys.press('ArrowLeft')
  assert.equal(keys.right, 1)
  assert.equal(keys.turn, -1)
  keys.press('ShiftLeft')
  keys.press('ShiftRight')
  keys.release('ShiftLeft')
  assert.ok(keys.shift)
  keys.reset()
  assert.equal(keys.active, false)
  assert.ok(keys.press('KeyW', true))
  assert.equal(keys.forward, 0)
  const custom = movementKeys({ KeyA: 'turnLeft', KeyD: 'turnRight', ArrowLeft: undefined })
  assert.equal(custom.press('ArrowLeft'), false)
  custom.press('KeyA')
  assert.equal(custom.turn, -1)
  assert.equal(custom.right, 0)
  const normal = { ctrlKey: false, altKey: false, metaKey: false, isComposing: false }
  assert.equal(modified(normal), false)
  for (const key of Object.keys(normal)) assert.ok(modified({ ...normal, [key]: true }))
})

test('a drag keeps its first pointer and counts travel even on a return to its origin', () => {
  const drag = pointerDrag()
  const start = { pointerId: 1, clientX: 30, clientY: 12 }
  const other = { ...start, pointerId: 2 }
  assert.ok(drag.start(start))
  assert.equal(drag.start(other), false)
  assert.equal(drag.move(other), undefined)
  assert.equal(drag.tap(other), false)
  drag.reset(2)
  assert.ok(drag.active)
  assert.deepEqual(drag.move({ ...start, clientY: 15 }), { x: 0, y: 3, dragging: false })
  assert.deepEqual(drag.move(start), { x: 0, y: -3, dragging: true })
  assert.equal(drag.tap(start), false)
  assert.ok(!drag.active)
  assert.ok(drag.start(other))
  assert.ok(drag.tap(other))
  assert.ok(drag.start(start))
  drag.reset()
  assert.equal(drag.tap(start), false)
})

test('both sticks ignore drift, preserve analog speed and limit diagonals', () => {
  const read = createGamepadReader({})
  const pad = {
    id: 'Controller',
    connected: true,
    index: 1,
    mapping: 'standard' as const,
    buttons: [],
    axes: [0.08, -0.1, -0.02, 0.1],
  }
  const idle = read([null, pad])!
  assert.equal(idle.active, false)
  assert.deepEqual(idle.move, { x: 0, y: 0 })
  assert.deepEqual(idle.look, { x: 0, y: 0 })
  pad.axes = [1, -1, 0, -0.58]
  const input = read([pad])!
  assert.ok(input.active)
  assert.ok(Math.abs(input.move.x - Math.SQRT1_2) < 1e-6)
  assert.equal(input.move.x, -input.move.y)
  assert.ok(Math.abs(input.look.y + 0.5) < 1e-6)
})

test('controller bindings follow the chosen mapping and keep axes when buttons are unmapped', () => {
  const read = createGamepadReader({ jump: { index: 3 } }, { allowUnmapped: true })
  const pad = {
    id: 'Controller',
    connected: true,
    index: 0,
    mapping: 'standard' as GamepadMappingType,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 3, touched: false, value: 0 })),
    axes: [1, 0],
  }
  const sample = read([pad])!
  assert.equal(sample.pressed('jump'), true)
  assert.equal(sample.move.x, 1)
  assert.equal(sample.look.y, 0)
  assert.equal(read([pad])!.pressed('jump'), false)
  assert.equal(read([{ ...pad, id: 'Replacement' }])!.pressed('jump'), true)
  const axes = read([{ ...pad, mapping: '' }])!
  assert.equal(axes.pressed('jump'), false)
  assert.equal(axes.move.x, 1)
  assert.equal(read([null]), undefined)
  assert.equal(read([pad])!.pressed('jump'), true)
  void (() => {
    // @ts-expect-error Only configured actions are available.
    sample.pressed('visit')
  })
})

test('gamepad polling stops when a host frame denies access', () => {
  let polls = 0
  const poll = pollGamepads(
    {
      getGamepads() {
        polls++
        throw new Error('Gamepad access denied')
      },
    },
    createGamepadReader({ next: { index: 0 } })
  )
  assert.equal(poll(), undefined)
  assert.equal(poll(), undefined)
  assert.equal(polls, 1)
})

test('a touch joystick uses the full radius and stays in its circular range', () => {
  const stick = { x: 0, y: 0 }
  readStick(stick, 0.125, -0.375, 0)
  assert.deepEqual(stick, { x: 0.125, y: -0.375 })
  readStick(stick, 3, 4, 0)
  assert.ok(Math.abs(Math.hypot(stick.x, stick.y) - 1) < 1e-12)
  readStick(stick, 0, 0, 0)
  assert.deepEqual(stick, { x: 0, y: 0 })
})
