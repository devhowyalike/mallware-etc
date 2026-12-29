# Walkthrough input

[GET BUSY](../apps/starter/controls.ts) connects input samples to its own menus, focus rules and actions. Shared input code takes events and Gamepad API data directly and has no renderer or Svelte dependency.

## Movement keys

[Movement keys](../packages/core/input/keyboard.ts) update on press and release. The render loop reads the resulting axes. W and the up arrow both mean forward. Releasing W while the arrow is still held keeps the visitor moving.

```ts
import { modified, movementKeys } from 'mallware-etc/core'

const keys = movementKeys({ KeyA: 'turnLeft', KeyD: 'turnRight' })
window.addEventListener('keydown', event => {
  if (modified(event) || event.target instanceof HTMLSelectElement) return
  if (keys.press(event.code, event.repeat)) event.preventDefault()
})
window.addEventListener('keyup', event => keys.release(event.code))
window.addEventListener('blur', keys.reset)
```

Use the defaults for strafing with A and D. Set an entry to `undefined` to remove a binding. The left and right arrows turn by default. Pass a pointer ID as the third argument to `press` for an on-screen button. Release that ID on cancellation or loss of capture. Reset held inputs when a dialog opens so a held key cannot move the visitor behind the dialog.

## Pointer controls

Use [`pointerControls`](../packages/core/input/controls.ts) from `mallware-etc/core` to bind a focusable canvas. Set `touch-action: none` on the canvas for touch dragging. This example connects a walkthrough to an app's picking function. Each hit supplies an action to run on a tap.

```ts
import { pointerControls } from 'mallware-etc/core'

export function bindLook(
  canvas: HTMLCanvasElement,
  tour: { advance(forward: number, turn: number, tilt: number): void },
  pick: (x: number, y: number) => (() => void) | undefined,
  interactAhead: () => void,
  dismissHint: () => void,
  resetInput: () => void
) {
  return pointerControls(canvas, {
    look: (x, y) => tour.advance(0, -x, y),
    inverted: () => false,
    walking: dismissHint,
    dismissHint,
    reset: resetInput,
    targetAt: event => pick(event.clientX, event.clientY),
    activate: action => action(),
    lockedAction: interactAhead,
  })
}
```

- `targetAt` receives the latest mouse move once per animation frame during hover. Return a truthy target for a hit and `undefined` for a miss. Style the canvas's `interactive` class or set `hoverClass`. A tap checks the release position immediately.
- A mouse tap on empty space requests pointer lock when available. Dragging still works if the browser denies the request. While locked, a primary press calls `lockedAction` and mouse movement calls `dismissHint` and `look`.
- Each captured move updates `look` immediately. Movement beyond the drag threshold also calls `walking`. Set `dragSensitivity` and `lockSensitivity` independently. `inverted()` reverses the vertical delta when true.
- A pointer lock change clears hover and invokes the app's `reset` callback. The returned `reset()` method clears hover and drag state without calling that callback. Use `clearHover()` to preserve a drag when a target changes and `dispose()` to remove the listeners. See [component cleanup](controls.md#pointer-movement-and-hints).

- `dragging` stays true from a press until that pointer lifts, including while it rests. A second finger cannot end the drag. `releasedAt` is the time the last drag ended on the animation frame clock, or `-Infinity` before the first one.

Use both to hold optional work until the visitor pauses. A frame without a pointer event can still fall in the middle of a turn. Record the time of the last movement from any input as `movedAt` and give the session an `eligible` check.

```ts
const paused = (now: number) =>
  !controls.dragging && now - Math.max(movedAt, controls.releasedAt) >= 250
```

For custom event handling, [`pointerDrag()`](../packages/core/input/pointer.ts) tracks one pointer without installing listeners. [GET BUSY](../apps/starter/controls.ts) captures the pointer when `start(event)` succeeds and reads the deltas from `move(event)`. Call `tap(event)` on release to end tracking and test whether cumulative movement stayed below the threshold (default 4 CSS pixels). Call `reset(event.pointerId)` on cancellation or lost capture. A second finger can still operate a joystick.

## Control preferences

To remember a control setting, use `storedPreference(key)` from `mallware-etc/core`. It defaults to local storage. Pass `'sessionStorage'` as the second argument to limit persistence to the tab. `read()` returns a string or `null`. Keep the current value in the app because `write(value)` can silently fail when storage is blocked.

## Gamepads

[Controller input](../packages/core/input/gamepad.ts) reads a standard gamepad. Give `createGamepadReader` the action names and button indices for your app. Each reader keeps independent button history, so diagnostics cannot consume an action before the controls see it. A held button produces just one press. The analog sticks use a radial dead zone by default.

```ts
import { createGamepadReader, pollGamepads } from 'mallware-etc/core'

const read = createGamepadReader({ history: { index: 0 }, back: { index: 1 } })
const poll = pollGamepads(navigator, read)
```

Call `poll()` once per frame. The result is absent when there is no controller or access is denied. The reader reuses the sample and its two sticks. Read values before the next poll and copy individual fields if you need a recording. Check focus and dialog state before applying input. GET BUSY also accepts the axes of unmapped controllers and keeps its original independent turn and walk speeds.
