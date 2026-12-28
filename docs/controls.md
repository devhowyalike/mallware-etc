# Svelte controls

The components under [packages/svelte](../packages/svelte) receive data and callbacks from the app. Use the named exports from `mallware-etc/svelte` with a Svelte-aware bundler. Choose a Svelte version in the `peerDependencies` range in [package.json](../package.json). With Vite, install `@sveltejs/vite-plugin-svelte` and add `svelte()` to your plugins. Use TypeScript's `bundler` module resolution. For server rendering, include `mallware-etc` in `ssr.noExternal` so Vite can compile the components.

| Component | Caller supplies |
| --- | --- |
| [FloorPlan](../packages/svelte/FloorPlan.svelte) | SVG view box, projected pins, optional visitor marker and an artwork snippet. Use the pin snippet for insets. Supply the CSS colors `--ink` and `--yellow`. Pair the map with accessible destination buttons. |
| [Destinations](../packages/svelte/Destinations.svelte) | An ordered list of `id`, `label` and numeric `shortcut` values, plus the current location. Use `prefix` to scope button IDs, `events` to bind actions and the optional `extra` snippet for a year action. |
| [YearPicker](../packages/svelte/YearPicker.svelte) | The parent dialog ID, available previews, current preview and a callback. Each preview has a year, image, caption and description. Use `immediate` to depart on selection. |
| [LoadingScreen](../packages/svelte/LoadingScreen.svelte) | A heading snippet, initial status, follow-up messages and the two startup failure messages. A place can supply IDs for the screen and error templates. |
| [History](../packages/svelte/History.svelte) | Paragraphs and an optional year action with a hint. The parent dialog handles focus, closing and layout. |
| [HistoryDialog](../packages/svelte/HistoryDialog.svelte) | A title, optional caption and paragraphs. A native dialog pairs the heading with the dialog's accessible name. Bind `dialog` to call `showModal()` from a mounted component. |

## Choosing when to render

Update the displayed location or year when a visit succeeds. An open map can receive the visitor marker while the player moves. Keep the camera pose out of component state when the map is closed.

GET BUSY uses [server rendering](../apps/starter/entry-server.ts) to put its initial destination, year options and history in the HTML. No Svelte runtime ships in the starter browser bundle. The [entry script](../apps/starter/main.ts) uses native events and updates the heading and current button only when their values change. The [place](../apps/starter/place.ts) supplies the order for both the buttons and the keyboard bindings.

## Styling and checks

The components leave styling to each app. GET BUSY has a [separate stylesheet](../apps/starter/style.css).

Run `node --import tsx --test test/starter.test.ts` to exercise the production page, its markup before JavaScript runs and the development server.

## Pointer movement and hints

Bind [`pointerControls`](input.md#pointer-controls) once when the canvas mounts.
Choose the cleanup method according to what changed.

- Call `clearHover()` when the view changes under the cursor. It cancels the queued hit test and removes the hover class while preserving an active drag.
- Call `reset()` when a dialog interrupts input. It also forgets the active pointer. Reset any held keys or joystick state separately.
- Call `dispose()` on unmount to reset pointer state and remove the canvas and document listeners.

Bind a reactive stick to `Joystick` so the component can update its axes and
reset the pointer on release or cancellation. The movement loop reads the
same object. Supply an accessible label and optionally an ID, radius in pixels
and hint snippet. Apply `touch-action: none` to the joystick and style its
child span as the knob.

```svelte
<script lang="ts">
  import { Joystick } from 'mallware-etc/svelte'

  let stick = $state({ x: 0, y: 0, pointer: null as number | null })
</script>

<Joystick label="Move around the gallery" bind:stick />
```

Use `createHint` with a reactive preference and a shared `SvelteSet` of
dismissed IDs. Set `duration` and the `timing` fields in milliseconds.
Call `hint.update(id)` when the target changes. Render `hint.visible` and
use `{@attach hint.timer}` on its row to pause expiry on hover and focus.

To keep an action available briefly when the visitor turns away, create
`const reach = promptGrace(hint, secondsFor)` with durations in seconds.
Drive the hint through `reach.update(id, allowGrace)` and read `reach.target`
for actions. Pass `undefined` for a missed target and allow grace only
while the visitor remains in range. See the [controls example](../test/Controls.svelte).

## Optional performance panel

Mount `StatsPanel` from `mallware-etc/svelte` with the scene canvas. After
mounting, call `rendererStats(renderer, panel.readouts(), options)` from `mallware-etc/three`.
Call `sample(now)` before each frame and `finish()` after drawing. Call
`resize()` after a viewport change and `dispose()` before unmounting.
The sampler counts nested passes together and paints at most four times
per second. F3 toggles visibility. Use `?stats=0` to start hidden.
Supply `options.record` to enable Shift+R. It returns a [frame log](framework.md#sound-and-diagnostics),
`input()`, `snapshot()` for the player, year and quality level, and `stop()`
for cleanup. Press Shift+R again to stop and save the CSV.

The host styles `#walkthrough-stats` and positions it at the viewport origin
when `.placed` is set. Supply `activeDialog` for modal interaction and a
children snippet receiving a picker for application settings.
