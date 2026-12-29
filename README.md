<h1 align="center">
  <img src="https://raw.githubusercontent.com/devhowyalike/mallware-etc/main/docs/mallware-etc.svg" alt="Mallware Etc." width="640">
</h1>

Mallware Etc. is a TypeScript framework for creating explorable 3D mall spaces. It was inspired by virtual mall open worlds.

The framework owns reusable behavior such as movement, navigation and loading. Your application supplies the content, configuration and rules for its experience. Build your storefronts, concourses and food courts in Three.js. Define where visitors can walk, how the floors connect and what they can see when they step inside a store.

## Features

- **Walkable floor plans** connect storefronts, corridors and open courts. Set arrival views for visitors who jump directly to a destination.
- **Stairs, ramps and collisions** keep the camera at eye level and let visitors slide past walls, kiosks and railings.
- **Keyboard, mouse, touch and gamepad helpers** let you customize how visitors walk and interact. [Pointer controls](https://github.com/devhowyalike/mallware-etc/blob/main/docs/input.md#pointer-controls) handle drag look, taps, hover and pointer lock.
- **Background loading** prepares nearby spaces, shares downloads, respects Data Saver and lets an app retry missing artwork on a later visit.
- **Three.js rendering helpers** support staged previews, adaptive quality, instancing, visibility through doorways and mirror passes.
- **Optional Svelte controls** provide a floor plan, destination buttons, loading screens, a joystick, contextual hints and a stats panel.
- **Typed place definitions** catch unknown destinations during development.
- **Optional year selection** lets visitors explore different versions of a mall, such as its opening day and a later renovation.

## Gallery

**Neshaminy Mall 3D** · [neshaminymall3d.com](https://neshaminymall3d.com/)

<a href="https://neshaminymall3d.com/"><img src="https://raw.githubusercontent.com/devhowyalike/mallware-etc/main/docs/gallery/neshaminy-mall-3d.webp" alt="The 1968 fountain court in Neshaminy Mall 3D with the performance panel open" width="640"></a>

Mallware Etc. grew out of this virtual reconstruction of Neshaminy Mall in Bensalem, Pennsylvania. Visit the fountain court, explore the Freedom Wall dioramas and look out over the mall from the Strawbridge & Clothier balcony restaurant.

**GET BUSY** · [starter guide](https://github.com/devhowyalike/mallware-etc/blob/main/docs/starter.md)

<img src="https://raw.githubusercontent.com/devhowyalike/mallware-etc/main/docs/gallery/get-busy.webp" alt="GET BUSY atrium in 1975, with a record shop and a shoe shop beside the steps to the gallery" width="640">

The starter example included in this repository has two rooms, two shop fronts and three steps.

## Try the GET BUSY starter example

GET BUSY is the starter walkthrough included with Mallware Etc. Two rooms, a doorway and three steps show how to connect a floor plan to a 3D scene. The rooms use simple boxes so you can see how the geometry and walking rules fit together.

Use npm and the Node.js version in the [verification workflow](https://github.com/devhowyalike/mallware-etc/blob/main/.github/workflows/release.yml). From the repository root, run

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. Walk from the atrium into the gallery with **W** or **↑**. Drag to look around. Press **1** or **2** to jump between rooms. The [starter guide](https://github.com/devhowyalike/mallware-etc/blob/main/docs/starter.md) shows how to change the stairs and add another room.

## Use the package in another project

For a version published to npm, run these commands from your app's root to install the package and check its supported peer versions.

```sh
npm install mallware-etc
npm view mallware-etc peerDependencies
```

To try a local change or an unpublished release, see [Install from source](https://github.com/devhowyalike/mallware-etc/blob/main/docs/install-from-source.md).

Install the peers for the entry points you use. The scene and the framework share your app's copy of Three.js. The core works on its own.

| Import | Purpose | Peer |
| --- | --- | --- |
| `mallware-etc/core` | [Places and travel](https://github.com/devhowyalike/mallware-etc/blob/main/docs/framework.md), [space and movement](https://github.com/devhowyalike/mallware-etc/blob/main/docs/spatial-registry.md), downloads and [input](https://github.com/devhowyalike/mallware-etc/blob/main/docs/input.md) | None |
| `mallware-etc/three` | [Three.js walkthroughs](https://github.com/devhowyalike/mallware-etc/blob/main/docs/three.md), cameras, visibility and rendering helpers | `three` and, for TypeScript, `@types/three` |
| `mallware-etc/three/graphics-error` | Catch a graphics startup failure before the renderer downloads | None |
| `mallware-etc/svelte` | [Controls](https://github.com/devhowyalike/mallware-etc/blob/main/docs/controls.md) for floor plans, destinations, loading and dialogs | `svelte` |
| `mallware-etc/build` | [GLSL template compaction](https://github.com/devhowyalike/mallware-etc/blob/main/docs/three.md#vite-builds) in Vite builds | `typescript` |

Use `createWalkthrough` from `mallware-etc/three` for a managed scene and camera. For multiple scenes or a custom renderer, supply your own frame callback to [`createWalkthroughSession`](https://github.com/devhowyalike/mallware-etc/blob/main/docs/framework.md#supply-a-custom-frame-loop) from `mallware-etc/core`. Both use the same travel, layout and frame scheduling logic.

## Make a concourse walkable

This example connects a sized canvas to your Three.js scene. The concourse is 12 meters wide and 40 meters long, with a 3 × 2 meter kiosk in the center. The bounds describe where visitors can walk. Your scene supplies the visible floor and kiosk.

```ts
import type { Scene } from 'three'
import { blocked, bounds, defineFloor, radius, within } from 'mallware-etc/core'
import { createView } from 'mallware-etc/three'

export function openConcourse(canvas: HTMLCanvasElement, scene: Scene) {
  const floor = defineFloor({ height: 0, eyeHeight: 1.6 })
  const concourse = bounds(0, 0, 12, 40)
  const kiosks = [bounds(0, 0, 3, 2)]

  return createView({
    canvas,
    scene,
    arrival: { x: 0, y: floor.eyeY(0, 8), z: 8, yaw: 0, pitch: 0 },
    eyeY: floor.eyeY,
    walkable: (x, z) => within(x, z, radius, concourse) && !blocked(x, z, radius, kiosks),
  })
}
```

Call `view.draw()` on the returned view in your frame loop. To walk forward half a meter, call `view.advance(0.5, 0)` before drawing. Call `view.dispose()` when removing the view. See the [walkthrough guide](https://github.com/devhowyalike/mallware-etc/blob/main/docs/framework.md) for multiple destinations, loading and optional [year selection](https://github.com/devhowyalike/mallware-etc/blob/main/docs/framework.md#optional-year-selection).

## Visit the same mall in different years

| 1968 | 2026 |
| --- | --- |
| <img src="https://raw.githubusercontent.com/devhowyalike/mallware-etc/main/docs/gallery/fountain-1968.webp" alt="The fountain court in 1968, with concrete pools in front of Strawbridge &amp; Clothier" width="400"> | <img src="https://raw.githubusercontent.com/devhowyalike/mallware-etc/main/docs/gallery/fountain-2026.webp" alt="The fountain court in 2026, with a statue on a rock fountain" width="400"> |

A mall changes over time, and your walkthrough can too. Give each location the years it exists in and let visitors switch between them. If a place isn't available in the chosen year, they see the nearest one or a fallback you choose. Their own year returns when they leave. See [optional year selection](https://github.com/devhowyalike/mallware-etc/blob/main/docs/framework.md#optional-year-selection). Both views are from [Neshaminy Mall 3D](https://neshaminymall3d.com/).

## Add a floor plan and controls

<img src="https://raw.githubusercontent.com/devhowyalike/mallware-etc/main/docs/gallery/floor-plan.webp" alt="A floor plan with a You are here marker, numbered destinations and a year for each one" width="640">

Optional Svelte components cover the interface around your scene. They include a floor plan with a visitor marker, destination buttons, a year picker, history dialogs, a loading screen and a touch joystick. You supply the artwork and styling, as Neshaminy Mall 3D does here. See the [Svelte controls guide](https://github.com/devhowyalike/mallware-etc/blob/main/docs/controls.md).

## Watch performance as you build

<img src="https://raw.githubusercontent.com/devhowyalike/mallware-etc/main/docs/gallery/stats-panel.webp" alt="The stats panel over the GET BUSY atrium, showing 120 FPS, 3 draw calls and 4,188 triangles" width="640">

The optional stats panel shows frame rate, estimated dropped frames, draw calls and triangles while you walk. Press **F3** to show or hide it. You can also turn on frame recording, then press **Shift+R** to start and stop a recording and save it as a CSV. The starter doesn't include the panel. See the [performance panel guide](https://github.com/devhowyalike/mallware-etc/blob/main/docs/controls.md#optional-performance-panel) to add it to your app.

## Develop and verify

- `npm run build` writes JavaScript modules, declarations and Svelte components to `dist/`. The archive contains the library, manifest, README with its logo, license, notice and [changelog](CHANGELOG.md).
- `npm run build:starter` writes the independent demo to `apps/starter/dist/`.
- `npm run verify` checks formatting, types, both builds, unit tests, Chrome interactions and installation of the packed library in a temporary project. Install Google Chrome for the browser tests. Set `CI=true` to use SwiftShader.

In this checkout `@/core`, `@/three` and `@/svelte` resolve to the library sources. `@/starter/` belongs to the demo. The package build rewrites internal imports to relative paths. Consumers need no project aliases.

See [Releasing Mallware Etc.](https://github.com/devhowyalike/mallware-etc/blob/main/RELEASING.md) for the version policy and release process. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for licensing and attribution.
