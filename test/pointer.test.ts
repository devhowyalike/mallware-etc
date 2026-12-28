import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pointerControls } from '@/core'

test('hover uses the last move per frame while taps and drag look stay immediate', () => {
  const frames = new Map<number, FrameRequestCallback>()
  let id = 0
  const doc = Object.assign(new EventTarget(), {
    pointerLockElement: null as unknown,
    defaultView: {
      requestAnimationFrame(callback: FrameRequestCallback) {
        frames.set(++id, callback)
        return id
      },
      cancelAnimationFrame(key: number) {
        frames.delete(key)
      },
    },
  })
  const hits: number[] = []
  const taps: number[] = []
  const turns: number[] = []
  let hover = false
  let writes = 0
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    focus() {},
    setPointerCapture() {},
    classList: {
      toggle(_: string, on: boolean) {
        writes++
        hover = on
      },
    },
  })
  const controls = pointerControls(canvas as unknown as HTMLCanvasElement, {
    targetAt(event) {
      hits.push(event.clientX)
      return event.clientX
    },
    activate: (target) => taps.push(target),
    inverted: () => false,
    look: (x) => turns.push(x),
    dragSensitivity: 1,
    walking() {},
    lockedAction() {},
    dismissHint() {},
    reset() {},
  })
  function pointer(action: string, clientX: number) {
    canvas.dispatchEvent(
      Object.assign(new Event(`pointer${action}`), {
        pointerType: 'mouse',
        pointerId: 1,
        button: 0,
        clientX,
        clientY: 0,
      })
    )
  }
  pointer('move', 3)
  pointer('move', 5)
  assert.equal(frames.size, 1)
  frames.get(id)!(0)
  frames.clear()
  assert.deepEqual(hits, [5])
  assert.ok(hover)
  pointer('move', 9)
  controls.clearHover()
  assert.equal(frames.size, 0)
  assert.equal(hover, false)
  controls.clearHover()
  assert.equal(writes, 2)
  pointer('move', 9)
  pointer('down', 10)
  pointer('up', 10)
  assert.equal(frames.size, 0)
  assert.deepEqual(taps, [10])
  pointer('down', 12)
  pointer('move', 24)
  controls.clearHover()
  pointer('move', 20)
  pointer('up', 20)
  assert.deepEqual(turns, [12, -4])
  assert.deepEqual(hits, [5, 10])
  for (const cancel of [() => pointer('leave', 0), controls.reset, controls.dispose]) {
    pointer('move', 9)
    cancel()
    assert.equal(frames.size, 0)
    assert.equal(hover, false)
  }
})

test('locked movement uses configured sensitivity, inversion and cleanup', () => {
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown })
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    classList: { toggle() {} },
  })
  doc.pointerLockElement = canvas
  const moves: number[][] = []
  const controls = pointerControls(canvas as unknown as HTMLCanvasElement, {
    look: (x, y) => moves.push([x, y]),
    walking() {},
    dismissHint() {},
    reset() {},
    inverted: () => true,
    targetAt: () => undefined,
    activate() {},
    lockedAction() {},
    lockSensitivity: 0.5,
  })
  const move = () =>
    doc.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 4, movementY: 2 }))
  move()
  controls.dispose()
  move()
  assert.deepEqual(moves, [[2, -1]])
})
