import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pointerControls } from '@/core'

test('locked movement uses configured sensitivity, inversion and cleanup', () => {
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown })
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    classList: { remove() {} },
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
