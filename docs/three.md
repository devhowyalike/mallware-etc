# Three.js in a walkthrough

[GET BUSY](starter.md) uses Three.js. Import objects, cameras and materials from `three` and the shared walkthrough helpers from `mallware-etc/three`. Use a single copy of Three.js that satisfies the `peerDependencies` range in [package.json](../package.json). A second copy can break class identity checks and adds another renderer to the bundle.

## Choosing a view

The [starter](../apps/starter/main.ts) has one scene. It uses [createWalkthrough](framework.md#mount-a-place) to coordinate visits and the camera. The lower-level [createView](../packages/three/view.ts) accepts a canvas, a scene, an arrival pose, a walking predicate and a function for eye height. It observes the canvas size, moves the camera and draws when something changes. Call `invalidate()` after changing a material or finishing an optional download. Call `dispose()` when removing the view. The app owns the scene's resources.

For multiple scenes, share a renderer between views and use the individual helpers below. The app chooses the field of view, clipping planes, shadow updates, reflection passes and room culling.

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

The [mirror crop](../packages/three/restrict-mirror.ts) bounds a reflection to the texels visible through its panes. The app supplies the panes and owns the render targets. The [graphics tests](../test/three-helpers.test.ts) check camera orientation, pass isolation, instance uploads and quality changes.
