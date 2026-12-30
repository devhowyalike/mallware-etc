# Walkthrough APIs by task

Start with [GET BUSY](starter.md) for a working example or [mount a place](framework.md#mount-a-place) in your own app. The links below lead to examples and configuration options.

## Respond to visitors

| Task | Import from `mallware-etc/core` | Import from `mallware-etc/svelte` |
| --- | --- | --- |
| [Offer an action when the visitor faces a display](contextual-actions.md) | `collectActions`, `contextActions` | `ContextPrompt` |
| [Open a native dialog and navigate with Tab or the D-pad](controls.md#travel-and-native-controls) | `wrapTab`, `createControllerFocus` | `createDialogs`, `HistoryDialog` |
| [Pause a message while a menu covers it](controls.md#interrupting-announcements) | `createAnnouncementTimer` | `timeAnnouncement` |
| [Coordinate several suggestions](controls.md#notifications) | `createNotifications` | `createNotifications`, `promptGrace` |
| [Remember choices across visits](controls.md#saving-notification-history) | `storedPreference`, `notificationHistory`, `noticeKey` | |

GET BUSY [declares each shop](../apps/starter/place.ts) beside its room. The [page shell](../apps/starter/Shell.svelte) renders the buttons once. The [browser](../apps/starter/main.ts) selects a shop after movement, updates the visible button when the target changes and opens the same dialog for both shops.

For one timed message, pause and resume the same timer. For a queue, choose one notification manager. The Svelte version adds reactive state and DOM attachments to Core's scheduling. With persistence enabled, `clear()` removes history but keeps dismissals. Call `restore()` to let the visitor see those suggestions again.

## Load a destination and enable sound

| Task | Import from `mallware-etc/core` | Other imports |
| --- | --- | --- |
| [Share work between visits](framework.md#prepare-assets-for-a-location-or-floor) | `createNetwork`, `fileSource`, `sharedLoad`, `assetPlan` | `createWalkthrough` from `mallware-etc/three` |
| [Switch years without rebuilding the scene](starter.md#optional-year-selection) | `createCalendar`, `definePlace`, `sceneLayout` | Call `setYear` on the instance returned by `createWalkthrough` from `mallware-etc/three`. |
| [Cover a trip and restore input](controls.md#travel-and-native-controls) | `createTravelCover`, `nextPaint`, `showLoadingError` | `LoadingScreen` from `mallware-etc/svelte` |
| [Start sound on a gesture and recover after suspension](controls.md#travel-and-native-controls) | `createAudioOutput`, [`createAudioLoop`](framework.md#sound-and-diagnostics) | |

GET BUSY keeps [both rooms in one scene](../apps/starter/building.ts). Visitors can enter the gallery while its optional mural loads. For trips that need a cover, render the loading screen in the initial HTML and let Core drive it before hydration. Supply the timing, messages and placement callback for your destination.

## Limit rendering work

Import these helpers from `mallware-etc/three`. See [static visibility and texture limits](three.md#static-visibility-and-texture-limits) for the bounds and mip requirements.

| Scene data | Helper | When to use it |
| --- | --- | --- |
| Several world-space boxes | `cachedFrustum` | Borrow the camera frustum for immediate visibility checks. |
| One merged mesh | `trimDrawRange` | Declare ordered sections with boxes and exclusive index ends. Keep visible sections in a single draw. |
| Static instances | `trimInstanceTail` | Skip trailing instances while preserving order and the original transform buffer. |
| Compressed texture | `compressedTextureQuality` | Limit the top mip and adjust anisotropy. Keep the full mip chain for later upgrades. |

In the [starter hall](../apps/starter/hall.ts), the atrium walls and floor come before the storefronts in the instance buffer. Turn away from the shops to skip those boxes. The original count is restored after every draw.
