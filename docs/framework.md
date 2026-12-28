# Build a walkthrough

Start with [GET BUSY](starter.md). Run `npm run starter`, visit Gallery from 1975 and walk back. The room changes to 1999 because the gallery has no earlier reconstruction. Your preferred year stays 1975 for the return trip.

Install [the packed library](../README.md#use-the-package-in-another-project) to use these entry points in your own app. GET BUSY uses short aliases for the same entry points while developing the framework.

| Import | Use it for |
| --- | --- |
| [`mallware-etc/core`](../packages/core/index.ts) | Places, dates, maps, movement, input, visits and downloads. This layer has no renderer or UI dependency. |
| [`mallware-etc/three`](../packages/three/index.ts) | A complete single-scene walkthrough or individual [Three.js helpers](three.md). Use `three` for the actual scene, materials and geometry. |
| [`mallware-etc/svelte`](../packages/svelte/index.ts) | [Svelte controls](controls.md) for destinations, dates, loading and history. |
| `@/starter/…` | The example app under [apps/starter](../apps/starter). Copy this app code or supply your own building definition. |

## Mount a place

With a sized canvas and the starter's [building definition](../apps/starter/building.ts), the smallest working entry is

```ts
import { building as place } from '@/starter/building.ts'
import { createWalkthrough } from 'mallware-etc/three'

const canvas = document.querySelector('canvas')!
const tour = createWalkthrough({ canvas, place })
await tour.ready
```

This displays the start room and follows changes to the canvas size. To connect a custom control, call the relevant method.

```ts
await tour.setYear('1975')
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

1. Use [`createCalendar` and `definePlace`](../packages/core/place.ts) for years, fallback order, the start ID and locations. Each location needs a label, at least one available year and the section that builds it. TypeScript infers valid IDs and years from these declarations.
2. Add floor and map data as in [place.ts](../apps/starter/place.ts). The [spatial guide](spatial-registry.md) covers arrival poses, projection, floor heights, obstacles and recovery. Coordinates are in meters. Supply `walkable(x, z)` and `eyeY(x, z)` for movement.
3. Combine that definition with the spatial resolver and a `build` function, as in [building.ts](../apps/starter/building.ts). Check the result with `satisfies WalkthroughPlace<Room, Year, SectionId>`. An optional `locate(point)` turns boundary crossings into visits. An optional `routes` table supplies nearby suggestions and includes a `welcome` key.
4. Build a fresh scene and section objects per canvas. Section `jobs()` describes downloads. `ready(year)` and `prepare(year, current)` share work across rooms in the same section. Check `current()` before applying asynchronous results that could replace a newer layout. Use `detailJobs(id, year)` for local artwork and `enter(visit)` for optional improvements that can arrive later.
5. Use the supplied `network` for the scene's downloads. Pair `fileSource(network)` with `sharedLoad` to share pending work and allow retries. Check the supplied abort signal before applying late results. Release resources owned by this scene in its `dispose()` callback. A definition can be mounted more than once.

After each arrival the walkthrough offers the files for `routes[id]` to the network at idle priority. Data Saver suppresses these background requests. An explicit visit can start a download or join one already running. In GET BUSY the gallery stays usable with a blank panel while the mural loads. A failed mural waits for the next gallery visit before retrying.

## Integrate a custom renderer or UI

For a place with multiple scenes or custom transitions, pass your place to `createTravel` and connect the resulting agent to a `createNetwork` instance and the sections you own. Attach a `VisitRecorder` to a network for timing information. Each walkthrough owns its file cache and visit state. Use `createView` directly to supply your own frame loop.

Import `GraphicsStartupError` from `mallware-etc/three/graphics-error` to handle failures before loading the renderer. The [boundary tests](../test/boundaries.test.ts) check source imports. The [browser tests](../test/starter.test.ts) cover year fallback, independent canvases and recovery from a failed download. The [installation test](../test/installed.ts) exercises the packaged version.
