# Build a walkthrough

Start with [GET BUSY](starter.md). Run `npm run dev`, walk through the doorway and use the room buttons to jump back. The floor plan controls where you can walk. The arrival poses control where the buttons place you.

Use [`createView`](../README.md#make-a-concourse-walkable) to walk through an existing Three.js scene with no calendar or travel interface. Use `createWalkthrough` to add named destinations, travel and background loading.

[Install the library](../README.md#install-the-package) to use these entry points in your own app. GET BUSY uses short aliases for the same entry points while developing the framework.

| Import | Use it for |
| --- | --- |
| [`mallware-etc/core`](../packages/core/index.ts) | Places, maps, movement, input, visits and downloads. This layer has no renderer or UI dependency. |
| [`mallware-etc/three`](../packages/three/index.ts) | A complete single-scene walkthrough or individual [Three.js helpers](three.md). Use `three` for the actual scene, materials and geometry. |
| [`mallware-etc/svelte`](../packages/svelte/index.ts) | [Svelte controls](controls.md) for floor plans, destinations, loading and dialogs. |
| `@/starter/…` | The example app under [apps/starter](../apps/starter). Copy this app code or supply your own building definition. |

## Mount a place

With a sized canvas and the starter's [building definition](../apps/starter/building.ts), the smallest working entry is

```ts
import { building as place } from '@/starter/building.ts'
import { createWalkthrough } from '@/three'

const canvas = document.querySelector('canvas')!
const tour = createWalkthrough({ canvas, place })
await tour.ready
```

This example uses the starter checkout's aliases for both imports. In your own app, import `createWalkthrough` from `mallware-etc/three` and supply your own place.

The walkthrough displays the start room and follows changes to the canvas size. To connect a custom control, call the relevant method.

```ts
await tour.visit('gallery')
tour.advance(0.5, 0) // walk forward half a meter
await tour.visit('atrium')
```

The [starter entry](../apps/starter/main.ts) also passes `update(seconds)` to poll controls before a draw and `onArrival(visit, previous)` to update the heading. Without an update callback, frames are scheduled on demand. Keyboard, touch and controller bindings stay with the app. See the [input guide](input.md).

- `ready`, `visit(id)` and `setYear(year)` resolve to true on arrival. A superseded or failed request resolves to false. Superseding a visit releases its caller immediately while shared downloads finish. Supply `onError(error, id)` to show a failure and let the visitor retry. A failed year change keeps the previous preference.
- `state` exposes the current, pending and failed destinations, loading status and progress. `subscribe(listener)` calls the listener immediately and on changes, then returns an unsubscribe function. Read the live state or copy the fields you need for a snapshot.
- `player` exposes the camera pose. `advance(meters, turn, tilt)` uses radians for turn and tilt. A step across a doorway waits for the destination. Holding a movement key after a failure does not retry every frame. Step back and cross again or request the destination explicitly.
- `invalidate()` requests a draw after a visible change. `stats` exposes the renderer's latest draw statistics.
- Call `dispose()` when removing the walkthrough. It stops the frame loop and resize observer, cancels pending arrivals, retires travel listeners, signals the model and releases the renderer. Remove any input listeners the host installed.

## Define another place

1. Use [`definePlace`](../packages/core/place.ts) to set the starting destination and list the rooms. Each needs a label and a section that builds it. The travel API uses a calendar to resolve layouts. For a single layout, set `const calendar = createCalendar(['2026'])` and give each room `years: calendar.years`. The interface can omit the year picker entirely.
2. Add floor and map data as in [place.ts](../apps/starter/place.ts). The [spatial guide](spatial-registry.md) covers arrival poses, projection, floor heights, obstacles and recovery. Coordinates are in meters. Supply `walkable(x, z)` and `eyeY(x, z)` for movement.
3. Combine that definition with the spatial resolver and a `build` function, as in [building.ts](../apps/starter/building.ts). Check the result with `satisfies WalkthroughPlace<Room, Year, SectionId>`. An optional `locate(point)` turns boundary crossings into visits. An optional `routes` table supplies nearby suggestions and includes a `welcome` key.
4. Build a fresh scene and section objects per canvas. Section `jobs()` describes downloads. `ready(year)` and `prepare(year, current)` share work across rooms in the same section. Check `current()` before applying asynchronous results that could replace a newer layout. Use `detailJobs(id, year)` for local artwork and `enter(visit)` for optional improvements that can arrive later.
5. Use the supplied `network` for the scene's downloads. Pair `fileSource(network)` with `sharedLoad` to share pending work and allow retries. Check the supplied abort signal before applying late results. Release resources owned by this scene in its `dispose()` callback. A definition can be mounted more than once.

After each arrival the walkthrough offers the files for `routes[id]` to the network at idle priority. Data Saver suppresses these background requests. An explicit visit can start a download or join one already running. In GET BUSY the gallery stays usable with a blank panel while the mural loads. A failed mural waits for the next gallery visit before retrying.

## Optional year selection

For a historical reconstruction or a mall with multiple renovations, declare the years a visitor can choose from and which versions exist for each room.

```ts
import { createCalendar, definePlace } from 'mallware-etc/core'

const place = definePlace({
  calendar: createCalendar(['1975', '1999']),
  start: 'atrium',
  locations: {
    atrium: { label: 'Atrium', section: 'hall', floor: 'main', years: ['1975', '1999'] },
    gallery: { label: 'Gallery', section: 'hall', floor: 'main', years: ['1999'] },
  },
})

place.arrival('gallery', '1975') // preferred '1975', year '1999'
```

This example restricts the gallery to 1999. GET BUSY ships with both years available in both rooms. Try `tour.setYear('1975')` to change the whole hall in place. [The starter guide](starter.md#optional-year-selection) shows how to try the single-year gallery above.

## Integrate a custom renderer or UI

For multiple scenes or custom transitions, [supply a frame callback](#supply-a-custom-frame-loop) to `createWalkthroughSession`. It creates a travel agent and a layout transition for you. If your app already schedules frames and manages layout changes, use `createTravel(place)({ network, sections })` directly. Create a network per walkthrough with `createNetwork()` and attach a `VisitRecorder` for timing information.

Import `GraphicsStartupError` from `mallware-etc/three/graphics-error` to handle failures before loading the renderer. The [boundary tests](../test/boundaries.test.ts) check source imports. The [browser tests](../test/starter.test.ts) cover year fallback, independent canvases and recovery from a failed download. The [installation test](../test/installed.ts) exercises the packaged version.

## Prepare assets for a location or floor

Use `assetPlan` from `mallware-etc/core` with the locations and year resolver
returned by `definePlace`. Give each location a floor ID and an optional
`assets` array. Put resources used across rooms in the floor table once.
Every floor needs an entry, even if its list is empty.

```ts
import { assetPlan } from 'mallware-etc/core'

const floors = {
  main: [{ name: 'mural', year: '1999', idle: 'warm',
           arrival: 'progressive', switch: 'visible' }],
} as const
const plan = assetPlan(place.locations, floors, place.locationYear)
plan.at('gallery', '1975') // includes the mural because the gallery uses 1999
```

The name identifies a resource owner. Set `year` to one year or to a list
such as `['1975', '1999']` when several layouts share the asset. Omit it for
all local layouts. An empty list is a type error, and throws if unchecked
data contains one. Code that reads `year` back from `plan.at` or
`plan.required` receives the declared year or list.
Use a distinct name for each independently decoded variant. The plan selects
work without starting requests or changing scene state.

- `plan.background` lists unique names and years for optional network jobs.
  Location declarations precede floor declarations. Idle `none` skips this
  list. Both `download` and `warm` allow a background job. An asset with
  several years appears once, with the first year in its list.
- `plan.at(id, year)` combines location and floor declarations after resolving
  the year. Use `plan.required(id, year, 'arrival')` for section detail jobs
  and preparation. Only `await` holds arrival. Leave `progressive` work to
  the area scheduler and visible demand.
- On a live switch, call `plan.required(id, year, 'switch', visible)` after
  framing the target camera. The callback receives the asset name for each
  `visible` policy. Return true to wait for it. Check that the switch is
  still current after loading and before submitting the prepared view.
- `plan.area('main', year)` includes the floor and its locations. It returns
  active names and idle names for other years marked `warm`. An asset is
  active in every year it lists, and an active name is never idle as well. Use
  `areaAssets(declarations, year)` for a single list. The
  [Three.js helpers](three.md) can bind and submit these textures during
  allowed idle frames without changing the visible layout.

For optional work, `visitAsset(load, onFailure)` shares a promise between
`preload()` callers. Have `load` use the same network key as the background
job and resolve after binding the result. Keep a fallback visible on failure.
`ready()` reports success. Call `beginVisit()` at the next visit to allow a
retry. Pending requests and successful results survive this call. Use a
separate owner per mounted scene.

## Section retention

With routes enabled, the default queue keeps three sections and prepares
up to two neighbors. Supply `retentionLimit(from, hasArrived)` to the
walkthrough session or travel agent to choose a positive integer limit.
For example, return 3 while `from === 'welcome' && !hasArrived` and 1
elsewhere to warm the first visit and keep only the active section later.
All opening sections count as active on Welcome, even above the limit.
Nearby downloads can continue without preparing a retired scene.
Set `section.preloadWhileReleased` only when preparation leaves all
released resources untouched. For example, a section that retires a
reflection target can still build meshes for a room without mirrors.

Call `travel.arrived(id)` after placement, `travel.fail(id)` on failure and
`travel.opening()` on return to Welcome. Cached trips also need placement.
A failed trip keeps the previous selection. Inspect `travel.retainedSections`
for the queue order. This tracks selected sections, not allocated bytes.
Provide `section.release` to retire private targets, or `lazySection` with
`dispose` for a rebuildable scene. Without either, assets stay available.

## Prepare a scene across frames

Use `lazySection` to share one build between idle work and a visit.
For independent scenes, pass `dispose(scene)` to release owned resources
when the section leaves the retention queue. If a build finishes after
release, its pending load rejects with `AbortError` and skips layout. A new
load before completion reclaims the same build. Attached scene construction
finishes parked work on timers without promoting it to a network visit.
Custom builders must arrange to settle even if idle frames stop.

For a builder that can pause between tasks, create a `constructionBudget()`
and await `budget.checkpoint()` between tasks. Call the function returned
by `idleConstruction(budget, resident, build)` on eligible idle frames.
Call `budget.promote()` when a visitor needs the scene so work can resume
even if idle frames stop. For a build that can run every frame, await the
checkpoint from `frameBudget()` instead. Use `runSlices(steps, mode, current)`
for iterators, choosing `'travel'` during a visit or `'live'` during a layout change.

Use `sceneLayout` to track the applied year and asset profile and retry
preparation if the profile changes mid-load. For a live change, create
`layoutTransition(redraw)` once. Its `change` method runs optional
construction steps, applies the layout and awaits first-view preparation.
Check `pending` before drawing and call `cancel()` when navigation takes
over. Pass the current-request predicate to asynchronous preparation.

For a staged section that releases only targets recreated on the next
draw, set `keepPreparedView: true`. The completed preview stays ready
for its existing key. An interrupted preview always starts over, and
changing the key still requires a fresh preview. Leave this option off
when releasing uploaded assets or shader programs.

## Sound and diagnostics

`createAudioLoop` from `mallware-etc/core` takes an audio context, output,
a promise for a decoded buffer and options including a `fade` time constant
in seconds and a `warning` message for loading errors. Call the returned
function with a gain level. Set `crossfade` in seconds to blend the loop boundary
in place on a dedicated buffer. Use `stopAfter` to stop silent playback.
Call `dispose()` when the loop is no longer needed.

Feed frame intervals in milliseconds, including idle callbacks, to
`refreshInterval` to estimate display cadence. Use that estimate with
`summarizeFrames` to estimate dropped frames. `ProgramStats` tracks new
program objects even when the program count stays constant. Use
`new FrameLog(start, agent, describe)` for CSV recording. `describe(player, year)`
returns `{ name, year }` for the location and year labels. Use `programName`
for shader labels and `assetName` from `mallware-etc/three` to omit paths
and query strings from texture URLs.

`traceRender(renderer, event)` from `mallware-etc/three` reports each
program's first draw and texture uploads. Upload durations measure time
spent submitting work on the CPU. GPU completion can come later. Call the
returned cleanup function when recording ends. See the
[performance panel](controls.md#optional-performance-panel) for recording controls.

## Supply a custom frame loop

For an existing renderer or a place with several scenes, use
`createWalkthroughSession` with a frame callback and prepared sections.
This form leaves camera placement, input bindings and drawing to the host.

```ts
import { createNetwork, createWalkthroughSession } from 'mallware-etc/core'

const session = createWalkthroughSession({
  place,
  network: createNetwork(),
  sections,
  continuous: true,
  hold: () => placingVisitor,
  update: seconds => updateControls(seconds),
  resize: () => resizeViewport(),
  frame: () => drawScene()
})
window.addEventListener('resize', session.resize, { signal: session.signal })
session.start()
```

Start after the initial resources are ready. Unless a frame is already
scheduled, `start()` runs the first frame synchronously subject to holds.
With `continuous` off, call `invalidate()` for later frames.
Use `session.travel` to plan visits and `session.layout` to prepare live
changes. Supply `redraw` if your renderer tracks its own dirty flag.
`update(seconds, now)` runs before drawing, even while a layout change
holds the last frame. Return true from `hold` to suspend both callbacks
during placement. If input starts a visit, its hold takes effect before
that frame's resize and draw. The clock advances while held, so movement resumes
without catching up. The first delta is zero. `maxDeltaSeconds` limits
motion steps to 0.1 seconds by default. `frame(now, seconds, elapsedMs)`
also receives the raw frame interval for diagnostics and adaptive quality.

Call `session.resize()` when the viewport changes. During a hold or
layout change the session defers the resize until drawing resumes.
Read the current dimensions inside the callback. For on-demand rendering,
invalidate when the hold ends.

`dispose()` cancels the scheduled frame, disconnects network listeners
and retires travel and layout work. Use `session.signal` for other
listeners tied to this lifetime. The host owns the renderer and scenes.

The managed `createWalkthrough` in `mallware-etc/three` creates the view
and supplies its frame callback to this same session.

### Spend idle frames and suggest destinations

Call `session.idle(year, location)` on frames where the scene can do
background work. `idle.eligible()` can veto a frame during movement or a
redraw. The session already excludes hidden pages, active network visits,
held frames and layout changes. For the opening menu pass `'welcome'` as
the location to prepare nearby sections without touching the current one.

Supply `idle.prepare(download, revealing)` for work in the active scene.
Honor `download` when starting a request. Cached work can still run on a
restricted connection. Return true after spending a slice, or false to
give nearby sections a turn. During an arrival fade, call
`session.idle(year, location, true)` to spend the bounded reveal allowance
locally and leave nearby sections alone.

Set `section.prepareYears()` to prepare the years that a section is not
showing. The session calls it for the visitor's own section when
`idle.prepare` returns false, before nearby sections get a turn. It follows
the same return value and needs no download permission, so only use resident
data. During a reveal it shares the allowance with `idle.prepare`, still
without nearby sections. It never runs from `'welcome'`. Download hints for
nearby sections refresh before it runs. An error warns once per section and
leaves the frame to nearby sections. The hook stays and is called again, so
it must decide when to retry. For Three.js, let
[`prepareOtherYears`](three.md#prepare-the-other-years-here) supply it.
An app that calls `travel.idle(year, location)` itself gets the same order
and must check for movement and hidden pages first.

Supply `approaching()` to identify likely destinations from the current
pose. Call `session.approach(year, poseChanged, entering)` each walking
frame. The session refreshes the suggestion on pose and year changes,
withdraws it during travel and refreshes it when travel ends. Omit
`entering` when the travel agent's loading state covers the transition.

### Building a shared scene

For a self-contained section with one download job and a separate preview
camera, use [`stagedSection`](three.md#prepare-a-view-before-its-first-draw). It shares the
build and GPU work between idle preparation and arrival.

Use `sceneJobs(code, files())` for a module and its required downloads.
Create `sceneConstruction` with the same code and files, a network, a name
for timings, and your decode and build functions. Pass its `build` to
`lazySection` and call `construction.attach(section, load)` once. The
returned function advances idle work. Visits promote a parked build and
share any early decode. If an idle decoder needed an unfetched fallback
and failed while a visit joined it, the visit retries once with downloads
enabled. Other failures still reach the caller. Only successful construction
releases the files. Use a separate construction per section. When a
`lazySection` disposes its scene, the next build gets a fresh idle budget.
Releasing a preview alone keeps the built scene ready.
