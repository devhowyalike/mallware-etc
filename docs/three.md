# Three.js in a walkthrough

[GET BUSY](starter.md) uses Three.js. Import objects, cameras and materials from `three` and the shared walkthrough helpers from `mallware-etc/three`. Use a single copy of Three.js that satisfies the `peerDependencies` range in [package.json](../package.json). A second copy can break class identity checks and adds another renderer to the bundle.

## Choosing a view

The [starter](../apps/starter/main.ts) has one scene. It uses [createWalkthrough](framework.md#mount-a-place) to coordinate visits and the camera. The lower-level [createView](../packages/three/view.ts) accepts a canvas, a scene, an arrival pose, a walking predicate and a function for eye height. It observes the canvas size, moves the camera and draws when something changes. Call `invalidate()` after changing a material or finishing an optional download. Call `dispose()` when removing the view. The app owns the scene's resources.

For multiple scenes, share a renderer between views and use [a custom frame loop](framework.md#supply-a-custom-frame-loop). The app chooses the field of view, clipping planes, shadow updates, reflection passes and room culling.

## Shared operations

| Module | Contract |
| --- | --- |
| [Renderer](../packages/three/renderer.ts) | Create one WebGL 2 renderer. Handle `GraphicsStartupError` before trying to display a scene. Import it from `mallware-etc/three/graphics-error` to keep WebGL out of the loading screen. |
| [Camera](../packages/three/camera.ts) | Apply world coordinates and yaw and pitch in radians. `fitWidth` returns a vertical field of view in degrees. |
| [Viewport](../packages/three/viewport.ts) | Set the projection for the interactive viewport. Supply the full screen height when extending the canvas under browser toolbars. Convert between canvas and viewport coordinates for picking and overlays. |
| [Quality](../packages/three/quality.ts) | Limit density with `drawingRatio`. Pass quality levels from lowest to highest to `AdaptiveQuality`. Sample frame intervals in milliseconds during movement. The asset tier stays stable until the visitor changes their preference. |
| [Visibility](../packages/three/visibility.ts) | Update camera matrices before computing the frustum. Reuse a frustum and matrix in repeated draws. A mirror can supply its crop matrix. The temporary group from `visibleMeshes` borrows meshes for shader preparation without reparenting them. |
| [Portals](../packages/three/portals.ts) | Test world-space boxes through vertical openings and against solid occluders. The app supplies the opening, eye and occluding surfaces. |
| [Instancing](../packages/three/instances.ts) | Give `drawList` meshes with the same instance capacity and stable transforms. Add visible indices in draw order, then call `finish()` once per pass, including empty passes. An unchanged order needs no new matrix or color upload. |
| [Mirror batches](../packages/three/mirror-batches.ts) | Register world-space static meshes, moving roots or indexed reflection proxies. Call `prepare` for the reflection and `restore` afterward. Only the reflection proxy's draw range may change while the main pass is pending. |

The [mirror crop](../packages/three/restrict-mirror.ts) bounds a reflection to the texels visible through its panes. The app supplies the reflector and panes. [Mirror passes](#visibility-and-mirror-targets) manage target sizing and release. The [graphics tests](../test/three-helpers.test.ts) check camera orientation, pass isolation, instance uploads and quality changes.

## Full-page canvases

Call `createPageViewport(camera, signal, layout)` once per full-page view.
Call the returned resize function with `true` to draw under browser toolbars
or `false` for the visible viewport alone. Use the returned width and height
with `resizeDrawingBuffer(renderer, width, height, ratio)`. It returns true
only when the size or pixel ratio changed. The synchronous `layout(top, height, extended)`
callback applies the page styles before alignment and runs only when those
values change. While extended, the helper restores the scroll position after
rotation without redrawing or interfering with pinch zoom. Abort the signal
on disposal. Keep using `frameViewport` for embedded views.

## Attach a texture to an area

Use [asset policies](framework.md#prepare-assets-for-a-location-or-floor)
to select work. Create one set of attachments per mounted scene. Keys must
match the owner names in the plan. Use the same URLs as the background jobs.

```ts
import { fileSource } from 'mallware-etc/core'
import { areaPreparation, textureAssets } from 'mallware-etc/three'

const art = textureAssets(
  { mural: muralURL, trim: trimURL },
  {
    mural: { mesh: panel, bounds: panelWorldBounds },
    trim: { material: () => makeSharedTrimMaterial() },
  },
  { open: fileSource(network), decode, renderer, camera, redraw }
)
const hall = areaPreparation((year: Year) =>
  art.area({ arrival: [] }, plan.area('main', year))
)
```

A mesh keeps its fallback and existing render callback. Its first real draw
can demand the map even when idle downloads are disabled. The visibility
check uses the target camera and optional world-space bounds. Pass a
`sightLine(camera)` predicate for occlusion by the building. A material
factory runs after decoding, so it can create several instances sharing
the same material. The framework assigns the map and invalidates the shader.

Use `art.owners` for readiness, visibility and preload calls. Call
`art.beginVisit()` to allow failed loads to retry. Configure the area with
`hall.configure(year, profile)` before use. Call `hall.idle(allowed)` on
eligible frames and await `hall.prepare(allowed, current)` on placement.
The caller waits for required owners first. The area drains resident work
and stops when superseded. Keep a stable profile identity until replacing
assets.

Preparation skips the texture version already uploaded in the current
WebGL context. A renderer can supply `textureReady` to override the stock
Three.js version check. If the version is unknown, preparation calls
`renderer.initTexture`. Pass a `submit(meshes)` generator
to handle mesh compilation and uploads together, yielding each texture as
it is submitted. Exclude `art.meshes` from general geometry preparation
when using this callback. Material-only attachments use the texture path.

The stock check reads Three.js's internal `__version` record without
maintaining a second cache. It is an optimization. A missing record or
an unrecognized version leaves the upload decision to Three.js. When
updating the peer dependency, run the Chrome tests for warm, changed and
disposed maps. A custom `textureReady` takes precedence for both meshes
and material-only attachments.

## Prepare a view before its first draw

```ts
import { firstViewSteps, prepareFirstView, stagedView } from 'mallware-etc/three'

await prepareFirstView(renderer, scene, camera)

const preview = stagedView(renderer, true)
const start = () => firstViewSteps(renderer, scene, galleryCamera)
// Advance during idle frames. Resume the same work when the visitor arrives.
preview.advance('gallery', start)
await preview.finish('gallery', start)
```

Use `prepareFirstView` for a single visit. Use `stagedView` when idle
frames can start the work early. Pass `select` to `firstViewSteps` to
select layers before visibility checks. Set `compileScene` if another
scene supplies the lighting and environment for shader compilation.

Use a key that identifies the camera and layout. Changing the key replaces
pending work. Call `clear()` when the same key needs fresh preparation.
A waiting `finish()` stops when the preview is replaced or cleared.
The second argument to `stagedView` enables or disables shadows for each
slice. The renderer returns to its previous setting between slices.

For a section built from one download job, `stagedSection` manages the
construction budget and the preview together. Register its `section` with
the travel agent. Supply a job owned by this section, a `build(resources,
checkpoint)` function and a `preview(scene, year)` iterator. Use a separate
camera for the preview. Include its pose, aspect and layout in `key(year)`.
Pass `shadows` when the first view needs a different setting.

Idle work starts only after the job finishes. An arrival resumes the same
build and releases the job's cached result after successful construction.
After placement, call `prepareView(year)` to finish the preview. A release
clears the preview and calls `release(scene)` while retaining the built
scene. Use `getScene()` to read it without starting a download.

### Prepare the other years here

A section's preview covers the year on screen. Call `prepareOtherYears`
once to spend still frames on the rest, so the first live year change
draws without compiling their materials. It accepts the result of `lazySection`
or `stagedSection` and sets `section.prepareYears`. Calling it again adds
another pass. The newest runs first, and a hook the section already had
runs last. Register each piece of work once.

```ts
import { prepareMeshes, prepareOtherYears } from 'mallware-etc/three'

prepareOtherYears(loader, {
  renderer,
  shadows: true,
  key: () => quality.assets,
  *steps(scene) {
    const fixtures = scene.buildHiddenFixtures()
    yield
    yield* prepareMeshes(renderer, scene.root, camera, fixtures)
  },
})
```

`steps` names the work. Build or collect the meshes that the visible year
leaves out, without changing visibility or layout. Meshes can stay detached
from the scene. Restore any borrowed state before each `yield`. Yield after
each expensive construction task, since a single step cannot be interrupted.

The [session](framework.md#spend-idle-frames-and-suggest-destinations) decides
when a slice runs. The pass runs once. Leaving pauses it and a return
resumes it. It never touches the section's own preview, so
`keepPreparedView` and `preloadWhileReleased` keep their meaning. A finished
pass only compares its scene, key and program list on later still frames.

- **Change of assets:** a new value from `key()` drops unfinished work and
  starts over. Include whatever replaces textures or materials, such as the
  asset quality. Leave out the year and the camera. Values are compared with
  `===` on every still frame, so return a stable string, number or object. A new object
  each frame restarts the work forever and starves nearby sections. Without a
  key, the pass runs once per scene.
- **Rebuilt scene:** a new scene from `getScene()` also starts over.
- **Lost context:** work stops, then starts over after the context returns.
- **Failure:** the pass warns once and stops. A new scene, key or context
  gets another attempt. Year changes still work and initialize what is missing.

A change before the pass finishes draws normally. Standard Three.js still
uploads buffers on the first draw. Supply `initGeometry` to upload them
here too. Shadow depth programs still link on the first draw. For meshes
seen in a reflection, add a second `prepareMeshes` call with its `mirror` option.
`shadows` defaults to the renderer's setting when a pass starts. Match the
setting that draws the section or the first change links other programs.

For indoor areas with separate layouts, keep using `areaPreparation`. Add
another year's resources to the plan's `idle` list.

### Submit a known mesh list

For a known mesh list, use `prepareMeshes(renderer, scene, camera, meshes)`
as the iterator for an area or texture attachment. It compiles batches,
then submits loaded maps and resolves new program uniforms. An extended
renderer can provide `initGeometry(mesh)` and `textureReady(texture)`.
Standard Three.js uploads buffers on the first draw. For custom submission,
`meshUploads(meshes)` yields meshes and deduplicates loaded maps and texture
uniforms. It skips depth and render target textures.

Reading a program's uniforms blocks until its link finishes. The iterators
yield `shadersPending` while the driver reports unfinished links. Staged
views, sections and areas then return on a later frame. Idle work lends the
frame to another section in the meantime. After three seconds without a
finished link, preparation leaves the rest to the first draw, which can
stall. Later batches skip the wait for up to 30 seconds, or until the driver
reports a link again.
Without `KHR_parallel_shader_compile`, or with a custom renderer whose
programs have no `isReady()`, uniform queries can still block.

Never drain these iterators in a synchronous loop. If you advance one
yourself, sleep before continuing from `shadersPending`:

```ts
import { frameBudget, prepareMeshes, shadersPending } from 'mallware-etc/three'

const checkpoint = frameBudget()
const sleep = () => new Promise<void>((resolve) => setTimeout(resolve, 8))
for (const step of prepareMeshes(renderer, scene, camera, meshes))
  await (step === shadersPending ? sleep() : checkpoint())
```

An iterator of your own that yields `shadersPending` must also give up
eventually. Areas and staged views wait for as long as it asks.

Pass `timings` to record work in the current visit. Use `opening: true` to
defer uniform queries to the first draw. In `firstViewSteps` this also
retains the selected camera layers.

Use `transientTarget: true` on a reflection projection when preparing
a released mirror. The compiler binds a 1 × 1 clone with the same texture
format and disposes it before yielding, even if compilation fails. The
real target remains available for the next draw without being allocated
by the preview.

For planar mirrors, supply an optional `reflection(mesh)` callback to
`firstViewSteps` or `prepareFirstView`. Return undefined for ordinary meshes.
For a mirror, return `{ surface }` with a camera, `getRenderTarget()` and
a synchronous `project(viewer)` that returns false to skip the reflection.
Use the same projection as the live pass. Supply `reflected()` to return a
flat group of selected meshes when the virtual camera's frustum alone
cannot determine visibility. Preparation restores the render target and
virtual camera before yielding. Set `restoreCamera: false` to keep the
projection. For an already projected pass, give `prepareMeshes` a
`mirror()` callback returning the camera and target provider.

## Decode compressed textures

Use `ktx2Batch({ transcoder, create, failed, open }, build)` with the two
Basis URLs in `transcoder.wrapper` and `transcoder.wasm`. The `create`
callback receives a Three.js loading manager and returns a KTX2 loader
configured for the active renderer. Use `failed(error)` to identify
transcoder failures so a bad texture only invalidates its own download.

Inside `build`, await `batch.all(urls.map(url => batch.load(url)))`. A
second argument to `load` can validate the texture before caching succeeds.
The result contains the build's `value` and a `decode` function for later
assets. Pass `open: fileSource(network)` to reuse transcoder bytes for
later decodes. Each later decode creates a fresh loader and releases
temporary URLs on success or failure. With the default `open`, the loader
uses the original URLs.

## Target and inspect objects

Use `volumeBox` to turn a spatial volume into a Three.js box. Call
`selector.select({ player, areas, entries, obstacles, facing })` on a
`DestinationSelector`. Each entry supplies an ID, targets with area checks
and an optional `assist` predicate. The nearest unblocked box hit wins,
followed by assisted matches and then [direction matches](spatial-registry.md#view-direction-and-targets).
Pass the previous selection as `facing` for retention during assisted
approaches. Query `selector.eligible(id)` after selection to decide whether
to extend a [prompt](controls.md#notifications).

For direct interaction, use `pickIntersection` or `pickVisibleMesh` with
normalized device coordinates. Call `setupFocus(player, camera)` once,
then `focusOn(point, width)` to inspect an object. Call `focusOn()` to end
inspection. When `advance(seconds, interrupted, reducedMotion)` returns
true, apply `setCameraPose(camera, player)` and call
`camera.updateProjectionMatrix()` for the new zoom.

Use `setupCloserLook(focus, pick)` to give pointer, keyboard and controller
input the same way in and out of an inspection. Your `pick` function returns
a `CloserLook` with a world-space `center` and `width`, one of your own
targets or nothing. `pickCloserLook` builds one from the nearest visible
artwork in reach.

```ts
const focus = setupFocus(player, camera)
const closer = setupCloserLook(
  focus,
  (pointer) => pickCloserLook(camera, pointer, posters, 4) ?? doorAt(pointer)
)

function activate(target: ReturnType<typeof closer.targetAt>) {
  if (!closer.activate(target) && target === 'door') openDoor()
}
pointerControls(canvas, {
  targetAt: (event) => closer.targetAt(toPointer(event)),
  activate,
  lockedAction: interact,
  // look, walking and the other callbacks
})

// Bind the same function to a key and a controller button.
function interact() {
  if (!closer.dismiss()) activate(closer.targetAt(screenCenter))
}
```

Call `dismiss()` before any other action on a key or button. It returns
true when it closes an inspection, so bind it to Escape and Back as well.
Keep button choices, prompts and the order of other actions in the
application. Pass `focus.advance` an interruption when the visitor walks
or looks away.

## Visibility and mirror targets

`solidFaces` takes vertical faces along the positive X or Z axis. A face
specifies its depth, left and right edges on the other axis, bottom and
top. The returned predicate keeps boxes that cross an edge. Use `through`
for openings and `projectedBounds` for custom sight lines.

Create `mirrorPasses(scene, viewer, options)` and register a reflector,
visibility predicate, room key and world-space pane boxes with `add`.
Call `before(camera)` in the scene's before-render callback. Use `select`
to update viewer layers and enable the pass, `refresh` to schedule updates,
and `prepare` and `restore` for reflection-specific instance selection.
For live draws, call your restore callback after the reflection if
preparation mutates the scene. For first-view selection, `reflected(surface)`
calls it automatically. Use `setScale` for target resolution and `release`
to free the target allocations.

## Batching

Use `materialBatches` with an ordered list of sections and your geometry merge
function. The resulting ranges count indices or non-indexed vertices per
section. Use `shaderPair(parameters, true)` for mixed regular and instanced
draws so each has its own material while sharing uniforms.

Supply `instanceBatch` with meshes sized for all placements. For each pass,
add visible indices to `direct` or the optional `reflected` list, then call
`finish()` even for an empty selection. With `detail` configured, use
`direct.add(index, eye)` to switch detail by distance. Separate `near`
and `far` thresholds prevent flicker. Pass `'full'` or `'reduced'` instead
of the eye to force a level. Reflections always use full detail.
Use `withShadowMap` only for synchronous rendering work.

## Vite builds

Install TypeScript as a development dependency and add the `shaders` object
from `mallware-etc/build` to the Vite plugins list (`plugins: [shaders]`).
It compacts GLSL templates in TypeScript under `src/` during builds. Use `/* glsl */` before partial
templates without the literal text `void main(`. Use `await compactShaders(source)`
to apply the same transform outside Vite. The plugin preserves interpolations
and directive line breaks. The runtime entry points do not load TypeScript.

## Static visibility and texture limits

Use `trimDrawRange(mesh, sections)` for a merged mesh with consecutive sections.
Each `{ box, end }` gives world bounds and the exclusive end in index units
(vertices for non-indexed geometry). The first section starts at zero.
The helper keeps one contiguous draw between the first and last visible boxes.
Include any shader displacement in the boxes. For static instances use
`trimInstanceTail(batch, { padding: 0.02 })` after placement, or supply
`{ boxes, stride }` for equal groups of instances. Only trailing groups are
skipped so depth ties preserve their order.

These helpers own the mesh's before and after render callbacks. They restore
the initial range or count after drawing. Rebind after changing geometry or
placement. `cachedFrustum(camera)` borrows a shared frustum for immediate
read-only checks. A different camera or a matrix change invalidates it.

Call `const apply = compressedTextureQuality(texture)` once per compressed 2D
map with a descending mip chain. Use `apply({ maxWidth: 512, anisotropy: 2 })`
when quality changes. The smallest available mip is the lower limit. Switching
back reuses the original levels and changing only filtering keeps the allocation.
