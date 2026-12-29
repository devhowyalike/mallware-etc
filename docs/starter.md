# GET BUSY starter example

GET BUSY is a two-room starter for creating a 3D mall with Mallware Etc. It uses plain boxes so you can follow a visit from a location definition to a rendered room in a few files.

Start here if you want to build a new place or test a change to the framework.

## Try it

After [installing the dependencies](../README.md#try-the-get-busy-starter-example), run `npm run starter` from the repository root. Open the local URL Vite prints. Use WASD, the arrow keys, the on-screen controls or the left stick to walk and turn. The room buttons jump to fixed views. Drag on the canvas with a mouse or finger to look around.

| Action | Keyboard | Standard controller |
| --- | --- | --- |
| Walk and turn | WASD or arrow keys | Left stick |
| Look around | Drag on the canvas | Right stick |
| Jump to a room | 1 or 2 | Right bumper to switch rooms |
| Cycle preferred year | Y | Left bumper |
| Read history | I | Bottom face button |
| Close history | Escape or I | Right or bottom face button |

Walk up the steps into the gallery. Turn around and return through the doorway. Try walking into the shop beside the opening, then use a room button to jump directly inside. The shop displays are solid too. Their bounds are in `displays` in [place.ts](../apps/starter/place.ts).

`npm run build:starter` writes a separate production build in `apps/starter/dist/`. The library build goes in `dist/` at the repository root.

## How the rooms share a scene

A **location** is somewhere a visitor can go. It has its own name, arrival pose, history and available years. A **section** owns the resources and preparation work that locations share.

Both rooms belong to the `hall` section. They share one scene, so visitors can cross the doorway without rebuilding either room. The gallery also has a mural. It can load in the background while visitors explore.

## How arrivals work

The room buttons and the walking controls use the same [spatial definitions](../apps/starter/place.ts). The `site` function gives the camera a starting pose for a jump. Walking uses `inside` to recognize a room without moving the camera to its starting pose. The gallery starts at negative Z. The atrium is the default for the rest of the floor.

```ts
import { roomAt, spatial } from '@/starter/place.ts'

const gallery = spatial.resolve('gallery', '1975')
const room = roomAt(gallery.arrival) // 'gallery'
const pin = spatial.project({ map: gallery.map, ...gallery.position }) // { x: 0, top: -2 }
```

The visitor stands above the gallery floor. The `arrival` contains eye height, yaw and pitch. The `position` identifies the physical location. See the [spatial guide](spatial-registry.md) for details on maps and floors.

## Changing the stairs

`flight` in [place.ts](../apps/starter/place.ts) supplies the number of steps, the rise and the tread depth. The [hall](../apps/starter/hall.ts) uses these values to draw the treads and landing. `mainFloor` uses the same values to place the visitor and update their eye height as they walk. Try changing the rise from 0.15 to 0.2 meters and walking both ways. The gallery jump should still put the camera 1.6 meters above the landing.

## Where to make changes

| Code | Responsibility |
| --- | --- |
| [Place](../apps/starter/place.ts) | Define available years, locations, section ownership, arrivals, neighbors and walkable space. |
| [Hall](../apps/starter/hall.ts) | Build the room geometry once and apply year-specific colors. |
| [Storefronts](../apps/starter/storefronts.ts) | Build the record and shoe shops from boxes. Return the parts that change color by year. |
| [Shading](../apps/starter/shading.ts) | Darken corners and draw floor tiles in the shared material. |
| [Page shell](../apps/starter/Shell.svelte) | Render room buttons, the year options and history with [shared Svelte controls](controls.md). |
| [Building](../apps/starter/building.ts) | Supply a new scene and section for each walkthrough, including the optional mural. |
| [Starter entry](../apps/starter/main.ts) | Mount the walkthrough and connect travel to controls and history. |
| [Controls](../apps/starter/controls.ts) | Bind [shared input](input.md) to this place's movement and actions. |
| [Core](../packages/core/place.ts) | Resolve local years and labels. The core also handles travel, loading, scene preparation and movement without importing a renderer or UI. |
| [Walkthrough](../packages/three/walkthrough.ts) | Coordinate travel, year fallback, room crossings and redraws for one canvas. |
| [Three.js view](../packages/three/view.ts) | Move the camera using supplied height and collision functions. Draw when the view changes using [Three.js helpers](three.md). |

Use the [package entry points](framework.md) `@/core`, `@/three` and `@/svelte` for shared code and `@/starter/…` for the example. The [browser test](../test/starter.test.ts) checks that the production starter includes one copy of Three.js and that the controls work without shipping the Svelte runtime.

## Adding a room

1. Add the location in [place.ts](../apps/starter/place.ts). Give it at least one year from the calendar, a floor, an `inside` rule and a `site` function. Use meters and radians. Add its neighbors to the routes. The `welcome` route describes initial suggestions.
2. Use the same section for locations that share construction and lifetime. For a room that needs its own loading and preparation, add a section to [building.ts](../apps/starter/building.ts) and attach its objects to the shared scene. The section's `ready` and `prepare` methods receive the local year.
3. Update the geometry, walkable area, floor height and room lookup together. The room list supplies the button and numeric shortcut automatically. Give each room its own label and history.
4. Test direct entry, the return trip and both directions through the doorway. Check that a failed optional download leaves a usable room. The starter's mural shares bytes with idle speculation and retries when the visitor returns.

## Optional year selection

GET BUSY includes a year picker to demonstrate historical layouts. Choose 1975 and walk up the steps. The gallery opens in 1999, its only available year. Walk back to see the atrium in 1975 again.

Try setting the gallery's `years` to `calendar.years` in [place.ts](../apps/starter/place.ts). Walk into the gallery again with 1975 selected. The heading stays in 1975 because the calendar found an exact match. See the [walkthrough guide](framework.md#optional-year-selection) for how the preferred and available years interact.
