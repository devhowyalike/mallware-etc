# GET BUSY starter example

GET BUSY is a two-room starter for creating a 3D mall with Mallware Etc. It uses plain boxes so you can follow a visit from a location definition to a rendered room in a few files.

Start here if you want to build a new place or test a change to the framework.

## Try it

After [installing the dependencies](../README.md#try-the-starter), run `npm run starter` from the repository root. Open the local URL Vite prints. On a touchscreen, hold the up or down arrow to walk, hold a curved arrow to turn and swipe the scene to look around. You can also use WASD, the arrow keys or the left stick to move and drag with a mouse to look. The room buttons jump to fixed views.

| Action | Keyboard | Standard controller |
| --- | --- | --- |
| Walk and turn | WASD or arrow keys | Left stick |
| Look around | Drag on the canvas | Right stick |
| Jump to a room | 1 or 2 | Right bumper to switch rooms |
| Cycle preferred year | Y | Left bumper |
| Read a shop story | Face the display and press E | Bottom face button while the shop name is visible |
| Read room history | I | Bottom face button when no shop or button is selected |
| Select a control | Tab or Shift+Tab, then Enter | D-pad, then bottom face button |
| Return to walking | Press Escape in the year picker or focus the canvas | Right face button or move a stick |
| Close history | Escape or I | Right or bottom face button |

Walk up the steps into the gallery. Turn around and return through the doorway. Try walking into the shop beside the opening, then use a room button to jump directly inside. The shop displays are solid too. Their bounds are in `displays` in [place.ts](../apps/starter/place.ts).

`npm run build:starter` writes a separate production build in `apps/starter/dist/`. The library build goes in `dist/` at the repository root.

## Give a display a story

At the atrium entrance, turn left toward the record bins or right toward the shoes. Tap the shop name or press **E** to open its story. Press **I** from the walkthrough for the history of the room. Both use the same native dialog.

1. In [place.ts](../apps/starter/place.ts), each shop uses its display's collision bounds. The front edge supplies the horizontal span for a `facade` target. The `when` rule keeps the prompt on the atrium side of the wall.
2. `collectActions` gathers the locations' declarations. `contextActions` selects one shop after movement or arrival. To change a story, edit its `shop` declaration. The [contextual actions guide](contextual-actions.md) also shows doorway triggers and year-dependent labels.
3. [Shell.svelte](../apps/starter/Shell.svelte) renders one `ContextPrompt` per shop. The button's accessible name and dialog attributes are ready in the HTML. The [entry script](../apps/starter/main.ts) changes visibility only when the selected shop changes.
4. `createDialogs` registers the rendered `HistoryDialog`. [Controls](../apps/starter/controls.ts) use `wrapTab` inside the dialog and `createControllerFocus` for the D-pad. The visible shop gets first choice when you start navigating the toolbar. Move a stick to return to the scene.

## How the rooms share a scene

A **location** is somewhere a visitor can go. It has its own name, arrival pose, history and available years. A **section** owns the resources and preparation work that locations share.

Both rooms belong to the `hall` section. They share one scene, so visitors can cross the doorway without rebuilding either room. The gallery also has a mural. It can load in the background while visitors explore.

The [hall](../apps/starter/hall.ts) checks each batch's box with `cachedFrustum`. Room-sized spheres would reach through the doorway behind the visitor. The atrium batch puts the walls and floor first, followed by the shops. `trimInstanceTail` can skip the last boxes when you turn away and restore them without rewriting the instance buffer. See [static visibility](three.md#static-visibility-and-texture-limits).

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
| [Hall](../apps/starter/hall.ts) | Build the room geometry once and use `sceneLayout` to apply the local year's palette. |
| [Storefronts](../apps/starter/storefronts.ts) | Build the shops from boxes. Their trim and awnings share the atrium palette. |
| [Shading](../apps/starter/shading.ts) | Darken corners and draw floor tiles in the shared material. |
| [Page shell](../apps/starter/Shell.svelte) | Render the room and movement buttons, shop prompts, year selector and history with Svelte. |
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

Press **Y** in either room. In 1975 the atrium has cream walls and orange awnings, and the gallery walls are olive green. In 1999 the atrium has off-white walls and teal awnings, and the gallery walls are blue. Walk through the doorway in either direction. Both rooms keep the year you selected.

The dropdown, keyboard and controller all use `tour.setYear()`. Mallware resolves the room's local year before calling the hall section's `prepare` method. [`sceneLayout`](framework.md#prepare-a-scene-across-frames) skips an already applied palette. To change the colors and their descriptions, edit `palettes` in [place.ts](../apps/starter/place.ts). Each named finish updates a group of boxes in the rooms' existing color buffers. The merchandise and mural keep their own colors.

The picker saves a successful choice with `storedPreference`. On the next visit the starter checks that value against the calendar. If storage is blocked or the year is unavailable, it starts with the first calendar year. A room's fallback year never overwrites your choice.

Changing years displays a short description of the colors. Open History, face a shop display or switch tabs to pause it. Core's `createAnnouncementTimer` counts five seconds of visible reading time. For multiple competing suggestions and a saved history, see [notifications](controls.md#notifications).

To try a room with a single year, change the gallery's `years` from `calendar.years` to `['1999']` in [place.ts](../apps/starter/place.ts). Choose 1975 and enter the gallery. The room heading changes to 1999 while the picker keeps 1975. Returning to the atrium restores 1975. See [optional year selection](framework.md#optional-year-selection).
