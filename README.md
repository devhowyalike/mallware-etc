# Mallware

Mallware is a TypeScript framework for exploring a place in different years. You supply the rooms, artwork, history and rules for walking. Mallware resolves each room's available years, coordinates visits and downloads, and moves the camera.

## Try GET BUSY

Use Node.js 24 and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Choose 1975 and walk through the doorway. The gallery only exists in 1999. Walk back to see the atrium in 1975 again. The [starter guide](docs/starter.md) explains the controls, the stairs and how to add another room.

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

Mallware originated in [Neshaminy Mall 3D](https://github.com/devhowyalike/neshaminy-mall-3d). See [LICENSE](LICENSE) and [NOTICE](NOTICE).
