# Mallware Etc.

Mallware Etc. was inspired by virtual mall open worlds.

Build a 3D walkthrough that lets visitors explore the same place in different years. You supply the rooms, artwork and history. The TypeScript framework handles travel between them.

## Features

- **Year selection** remembers the visitor's preferred year when a room is only available in another era.
- **Connected rooms** let visitors walk through a doorway or jump to a destination with a preset camera view.
- **Floors, stairs and collision detection** keep the camera at eye level and let visitors slide along walls.
- **Background loading** preloads nearby destinations, shares in-flight downloads, respects Data Saver and retries failed artwork on a later visit.
- **Keyboard, pointer, touch and gamepad helpers** turn input into movement and actions you can customize.
- **Three.js helpers** handle camera framing, adaptive quality, instancing, visibility and mirror passes.
- **Optional Svelte controls** provide a floor plan, destination buttons, a year picker, loading screens and history dialogs.
- **Typed place definitions** catch unknown destinations and unsupported years during development.

## Try the GET BUSY starter example

GET BUSY is a small, fictional building included with Mallware Etc. Its two rooms and three steps show how to connect walking and year selection in one scene.

Use Node.js 24 and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Choose 1975 in the atrium and walk up the stairs. The gallery opens in 1999, its only available year. Walk back to see the atrium in 1975 again. The [starter guide](docs/starter.md) explains the controls, the stairs and how to add another room.

## Use the package in another project

Run `npm pack` here to build the library and produce `mallware-etc-0.1.0.tgz`. Copy the archive into the other project. A TypeScript walkthrough using Three.js can install it with

```sh
npm install ./mallware-etc-0.1.0.tgz three@0.183.2
npm install --save-dev @types/three@0.183.1
```

Choose the entry points you need. All three share a package version. Each application supplies its own peer dependencies.

| Import | Purpose | Peer |
| --- | --- | --- |
| `mallware-etc/core` | [Places and travel](docs/framework.md), [space and movement](docs/spatial-registry.md), downloads and [input](docs/input.md) | None |
| `mallware-etc/three` | [Three.js walkthroughs](docs/three.md), cameras, visibility and rendering helpers | `three` 0.183.x |
| `mallware-etc/three/graphics-error` | Catch a graphics startup failure before the renderer downloads | None |
| `mallware-etc/svelte` | [Controls](docs/controls.md) for destinations, years, maps, loading and history | Svelte 5.61.1 or later in 5.x |

```ts
import { createCalendar, definePlace } from 'mallware-etc/core'

const place = definePlace({
  calendar: createCalendar(['1975', '1999']),
  start: 'atrium',
  locations: {
    atrium: { label: 'Atrium', section: 'hall', years: ['1975', '1999'] },
    gallery: { label: 'Gallery', section: 'hall', years: ['1999'] },
  },
})

place.arrival('gallery', '1975') // preferred '1975', year '1999'
```

The [walkthrough guide](docs/framework.md) connects the place to a scene and a canvas. The example uses upstream Three.js. The package imports `three` from your project, so scene objects and rendering helpers share one set of classes.

## Develop and verify

- `npm run build` writes JavaScript modules, declarations and Svelte components to `dist/`. Only the library, manifest, README, license and notice go into the archive.
- `npm run build:starter` writes the independent demo to `apps/starter/dist/`.
- `npm run verify` checks formatting, types, both builds, unit tests, Chrome interactions and installation of the packed library in a temporary project. Install Google Chrome for the browser tests. Set `CI=true` to use SwiftShader.

In this checkout `@/core`, `@/three` and `@/svelte` resolve to the library sources. `@/starter/` belongs to the demo. The package build rewrites internal imports to relative paths. Consumers need no project aliases.

Mallware Etc. originated in [Neshaminy Mall 3D](https://github.com/devhowyalike/neshaminy-mall-3d). See [LICENSE](LICENSE) and [NOTICE](NOTICE).
