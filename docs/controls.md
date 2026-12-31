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

GET BUSY uses [server rendering](../apps/starter/entry-server.ts) to put its initial destination, year options, shop prompts and history in the HTML. No Svelte runtime ships in the starter browser bundle. The [entry script](../apps/starter/main.ts) calls the `modal` action directly on the rendered dialog and updates the heading, current button and shop prompt only when their values change. The [place](../apps/starter/place.ts) supplies the order for both the buttons and the keyboard bindings.

## Styling and checks

The components leave styling to each app. GET BUSY has a [separate stylesheet](../apps/starter/style.css).

Run `node --import tsx --test test/starter.test.ts` to exercise the production page, its markup before JavaScript runs and the development server.

## Pointer movement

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

## Notifications

Use one `createNotifications` manager per experience. The core export owns
scheduling, priority and history. The Svelte export adds reactive getters and
DOM attachments. Register one source per kind in the priority list. Use unique
keys across kinds to identify saved choices. All times are milliseconds
except the seconds returned by the optional controller grace callback.

```svelte
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { createNotifications, promptGrace } from 'mallware-etc/svelte'

  type Item = { kind: 'art' | 'tour'; key: string; label: string }
  const notices = createNotifications<Item>({
    priority: ['art', 'tour'], duration: 6000,
    onAccept: item => console.log(item.label)
  })
  const art = notices.source('art', {
    dwell: 750, switch: 1000,
    describe: id => ({ kind: 'art', key: 'art-' + id, label: 'Inspect ' + id })
  })
  const reach = promptGrace(art, () => 0.5)
  const tour = notices.context('tour', {
    cooldown: 15000,
    describe: (id, variant) => ({
      kind: 'tour', key: 'tour-' + id + variant, label: variant + ' tour of ' + id
    })
  })
  onDestroy(() => { reach.clear(); notices.reset() })
</script>

<div {@attach notices.observe}>
  {#if notices.active}
    {#key notices.active.key}
      <aside aria-label="Suggestion" tabindex="-1" style="touch-action: pan-y" {@attach notices.banner}>
        <button onclick={() => notices.accept()}>{notices.active.label}</button>
        <button data-dismiss onclick={notices.dismiss}>Dismiss</button>
      </aside>
    {/key}
  {/if}
</div>
```

- Set `maxBanners` to a positive integer to display multiple suggestions.
  The default is one. Render `notices.banners` newest first, keyed by object identity so a restored item gets fresh swipe state.
  Attach `notices.stack` to the container and `notices.stackRow` to each banner
  with `tabindex="-1"`. Use `notices.row` for panel entries.
  Set `notices.visibleLimit` between one and `maxBanners` to pause and
  hide the oldest banners on short screens.
  The container observes modal dialogs and holds the entire stack during
  hover, touch or focus. Each row keeps its own remaining reading time.
  An interrupted exploration countdown spends its remaining time as a saved
  banner. Eviction leaves the history entry intact.
- Use `notices.front` for shortcuts. It can be an older saved choice after
  the live suggestion ends. `accept()` and `dismiss()` target that first row.
  Individual buttons call `acceptBanner(item)` or `dismissBanner(item)`.
  The second argument to `onAccept(item, saved)` indicates whether the
  selection came from a displaced row. `active` still tracks the live source.
- Drive `reach.update(id, allowGrace, deliberate)` on scene changes. Without
  grace use `art.update(id, deliberate)`. An approach matching `quick(id)`
  uses `approach` instead of the dwell or switch delay. Passing `undefined`
  ends unfinished dwell. Looking away preserves qualified choices and the
  remaining reading time. Use `reach.target` for controller actions and
  `art.target` for immediate reach, including when `art.enabled` is false.
  Set `art.blocked` to the target ID owned by another control. Other
  targets keep their reading time. Update reach before clearing the block
  with `undefined` so a departed target cannot appear on release.
- Call `tour.visit('studio', { context: 'east', variant: 'evening', delay: 8000 })`
  and feed `notices.advance(elapsedMs)` only active exploration time. Read
  `tour.pending` to prepare assets. A new room restarts the countdown while
  the original offer stays stable within its context. A variant change
  within that context suppresses a repeat. Pass `eligible: false` to stop
  a countdown, `enabled: false` to disable the offer or `tour.visit()` to
  leave the area. The optional `locked()` gate runs only when ready.
  Cooldown starts at retirement and runs alongside the next countdown.
- Hover or focus holds the active item against replacement. Native modal
  dialogs pause reading and exploration. Core renderers can call
  `hold(boolean)` and `pause(boolean)` directly. Use `suspended` during an
  arrival to hide the banner, retire a displayed proximity suggestion and
  preserve a context offer. For a view change, group proximity resets and
  the next context update in a synchronous `notices.batch(() => { ... })`.
  Only the final choice enters history. Acceptance already groups dismissal
  and `onAccept`. Set suspension or reset departing sources inside that
  callback before starting asynchronous work. Call `reset()` on the manager
  to end the session.
- Opening the history panel with `notices.open = true` marks it read and
  retires the displayed choice. Queued choices wait until it closes. Bind
  the bell to `unread`, render `entries` keyed by item key and attach
  `notices.row` to each row. Use native buttons with accessible names.
  Swipe activates the row's `[data-dismiss]` button. Use `touch-action: pan-y`
  and skip any additional exit animation on `[data-swiped]`.
- Call `notices.clearAndFocus(panel, item)` to remove one entry and focus
  the next dismiss button or the panel's `.close` button. Omitting the
  item empties the panel and keeps dismissals. The core equivalents are
  `clear(item)` and `clear()`. Use `restore()` to rearm dismissed targets
  without clearing history or changing preferences. Bind the restore
  control to `restorableCount`. See the [gallery fixture](../test/Controls.svelte).

### Saving notification history

Pass `persistence` to either manager to keep entries, the unread flag and
dismissals across resets and visits. Spread `storedPreference(key)` from
`mallware-etc/core` into this option for local storage, or supply synchronous
`read()` and `write(value)` methods. Provide a `validEntry(value)` type guard
for JSON data and `validTarget(kind, id)` for proximity IDs and context groups.
Use a distinct storage key for each experience. For labeled prompts with
a question, ID and optional variant, use `notificationHistory` and
`noticeKey` from `mallware-etc/core`. Declare each kind's `ids` registry,
optional `variants` list or lookup and any shared context `targets`.
Supply `keyVariants` only if the displayed variant can differ from the
one used for the saved action.

Call `notices.listen()` once for the lifetime of the app and run its
returned cleanup on disposal. In Svelte use `onMount(notices.listen)`.
The local storage adapter listens for changes from other tabs. Custom
adapters may provide `listen(changed)` and return an unsubscribe function.
A paused modal delays new banners, including restored ones, until it closes.

Showing a banner records it immediately, even if the visitor closes the page
before dismissal. Timers, pending offers and proximity start fresh. Removing one row or
clearing the panel keeps shown targets dismissed. Restore allows future
banners and leaves the current list intact. Without persistence, reset clears history as before.

### Interrupting announcements

Set `notices.overlayOpen` while a menu covers banners. Set
`resumeOnClose: true` in the manager options to give the history panel
the same behavior. Opening the panel still marks entries read. Both
surfaces must close before the remaining reading time resumes. Clearing
an interrupted entry or changing its context can prevent its return.
While covered, `notices.dismiss()` ignores input. The owning source can
still dismiss its interrupted banner without removing the history entry.

Use `notices.active` for input. It is empty during coverage. Keep
`notices.presented` mounted with an inert, visually hidden wrapper while
`notices.covered` is true. This preserves identity for an in-place fade.
Attach `notices.banner` only to an active item. New offers wait their turn.

For a separate title, call `timeAnnouncement` from `mallware-etc/svelte`
inside an effect keyed by the title. The nested effect tracks coverage
and stops the timer on teardown.

```ts
$effect(() => {
  if (!title) return
  timeAnnouncement(title.duration, () => notices.covered, () => {
    title = undefined
  })
})
```

Without Svelte, `createAnnouncementTimer(durationMs, expire)` from
`mallware-etc/core` creates a stopped, one-shot clock. Call `resume()`
when visible and `pause()` when covered or disposed.

### Migrating from createHint

This is a breaking change to the Svelte entry point. Replace each
`createHint` with a proximity source on one shared `createNotifications`
manager. Supply the reading duration and priority once. Keep dwell, approach
and switch delays on each source. Attach `notices.banner` to the active
banner in place of the old per-row timer. Read `notices.active` for display
and use `notices.restore()` to offer dismissed suggestions again.

`promptGrace` now extends only controller reach. It no longer resets the
source or passes a leave duration to `update`. Clear grace and reset the
source explicitly when leaving a view. A qualified suggestion keeps its
reading time after the target leaves reach.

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

## Travel and native controls

`createTravelCover` from Core drives the Svelte LoadingScreen markup. Construct
one controller per screen and call `ready(reducedMotion)` after startup.

```ts
const cover = createTravelCover(screen, walkthrough, {
  styles: { lift: { cover: 200, reveal: 300, fadeWhenReady: true } },
})
travel.subscribe(({ progress }) => cover.progress(progress))
await cover.transition({ kind: 'lift', message, reducedMotion, prepare, arrive })
```

The style keys define valid transition kinds. Durations are milliseconds.
Styles with custom `frames` expose normalized `coverProgress` for camera
animation. Plain fades and reduced motion leave it at zero.
An optional theme callback applies the supplied theme and returns its cleanup.
Reject or queue concurrent requests in your app. The cover rejects overlap.
Use `hold: () => cover.phase === 'arriving'` in the session. A cached trip
with reduced motion skips the cover and still waits for async placement.

`createDialogs<Id>` from Svelte returns a `modal` action, `showModal`,
`activeModal`, `activeDialog`, `isDialogOpen`, `dismissDialog` and
`closeDialogs`. Match the action id to the native dialog id. Set `base` for a
dialog that can remain beneath one other dialog. Use `panel` for non-modal
controls. A `[data-dialog-close]` button and backdrop use the same optional
dismiss callback. A `.dialog-body` scroller should be focusable. Opt into
`scrollbar: {}` with styles for a fixed `.dialog-scrollbar` and its child thumb.
The track starts below `.dialog-heading` or the `.close` button and ends above
`.dialog-footer`. Add `.dialog-sticky` to the dialog for a sticky heading so
focus scrolling accounts for its height.

Core's `wrapTab(event, dialog)` handles unmodified Tab and Shift+Tab at focus
boundaries when called by a keyboard handler. Pass the active modal, controller
sample and elapsed seconds to `createControllerFocus({ first: 'select' }).controlDialog`.
Create the controller once. For walkthrough buttons, configure `toolbar` with
a `scope` selector matching a canvas ancestor and `groups` of disjoint button
selectors in traversal order. An optional `priority` selector gives a new
prompt the first choice without interrupting an existing selection.
`keepFocus` identifies controls awaiting a trusted key press. Call
`controlWalkthrough(canvas, sample, reveal, back)` before gameplay actions and
stop if it returns true. Style the `.gamepad-focus` class for D-pad focus.

For browser audio create one Core `createAudioOutput({ level: 0.5, fade: 0.08 })`
per experience. Call `setEnabled(on, onWaiting)` inside the gesture. When
waiting, install `watchUnlock(window, ignoreEvent)` and use its returned
cleanup on state change. Check `enabled` before playing audio. Reading `ctx`
or `master` before the first `setEnabled` call or after `dispose()` throws.
Call `dispose()` on teardown.
