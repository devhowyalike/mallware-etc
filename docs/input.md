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

## Looking and walking

[Pointer drag](../packages/core/input/pointer.ts) tracks one pointer and accumulates distance in CSS pixels. Use capture on the canvas. Pass its moves to `move`, call `tap` on release to detect a short click, and call `reset` on cancellation. A finger on a different control can still move the visitor.

[Controller input](../packages/core/input/gamepad.ts) reads a standard gamepad. Give `createGamepadReader` the action names and button indices for your app. Each reader keeps independent button history, so diagnostics cannot consume an action before the controls see it. A held button produces just one press. The analog sticks use a radial dead zone by default.

```ts
import { createGamepadReader, pollGamepads } from 'mallware-etc/core'

const read = createGamepadReader({ history: { index: 0 }, back: { index: 1 } })
const poll = pollGamepads(navigator, read)
```

Call `poll()` once per frame. The result is absent when there is no controller or access is denied. The reader reuses the sample and its two sticks. Read values before the next poll and copy individual fields if you need a recording. Check focus and dialog state before applying input. GET BUSY also accepts the axes of unmapped controllers and keeps its original independent turn and walk speeds.
