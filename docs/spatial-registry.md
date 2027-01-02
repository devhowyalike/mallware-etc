# Spatial registry

## How places supply coordinates

The [shared spatial registry](../packages/core/spatial/registry.ts) accepts a place, its maps and an optional feature lookup. A location's `site(year, portrait)` returns a physical position and a fresh arrival pose in a named map. It receives the destination's local year. A feature instead follows the years of the map where the visitor can see it.

Give a feature a `year` when it exists in only some of those layouts. Use one year, or a list such as `['1975', '1999']` to keep the same landmark under one ID. Omit it for every year. `resolve(id, year)` returns the map's single local year, or `undefined` when the feature does not cover it. An empty list is a type error, and throws if unchecked data contains one.

[GET BUSY](../apps/starter/place.ts) uses a single map and the default X/Z projection. If several floors overlap, choose the floor first. `floorLocator` checks its `inside` rules in order, then uses the single default destination. Give each map a `project` function to convert coordinates to pins in the artwork.

## Floors and eye height

[Define a floor](../packages/core/spatial/floors.ts) with a height in meters or a function of X, Z and an optional layout. Read `height` for the surface and `eyeY` for the camera. A function that needs a layout makes that argument required at every call site.

```ts
import { defineFloor, stairFlight } from 'mallware-etc/core'

const lobby = defineFloor({ height: 0, eyeHeight: 1.6 })
const stairs = stairFlight({ steps: 3, rise: 0.15, tread: 0.35 })
const hall = defineFloor({ height: (_, z) => stairs.stepped(-z), eyeHeight: 1.6 })

lobby.eyeY(0, 2) // 1.6
hall.eyeY(0, -2) // 2.05
```

A stair flight takes distance from the first riser, measured toward the upper landing. `stepped` follows individual treads. `incline` follows a smooth slope. Both stop at the ends of the flight. Use the same dimensions to draw the stairs and to walk them.

## Walking and changing layouts

The [movement helpers](../packages/core/movement.ts) use meters. The place supplies an allowed area, obstacles and the active floor. GET BUSY keeps the two rooms inside a single rectangle so the shared doorway stays open.

```ts
import { createMovement, move } from 'mallware-etc/core'
import { mainFloor, spatial, walkable } from '@/starter/place.ts'

const player = spatial.resolve('atrium', '1975').arrival
const movement = createMovement(player, {
  moveBy: (dx, dz) => move(player, dx, dz, walkable),
  eyeY: mainFloor.eyeY,
  stride: 0.74,
})

movement.look(0.1, 0)
const stepped = movement.walk(1, 0, 0.05)
```

`walk(forward, right, distance)` limits diagonal speed and preserves analog input below full speed. `move` takes small steps and checks the X and Z axes independently to slide along walls. Set `stride` to get a footstep when the visitor covers that distance. `movement.dz` retains the intended direction even if a door blocks a step.

When a new fixture would enclose a visitor, `makeRoom` checks their current point and then searches outward up to a supplied distance. An optional predicate keeps the visitor on the same terrace. The function preserves orientation and returns `false` without moving the visitor if it finds no opening.

See the [spatial tests](../test/spatial-core.test.ts) and [movement tests](../test/movement-core.test.ts) for overlapping maps, bounded stairs and recovery after a layout change.

## View direction and targets

Use the [direction helpers](../packages/core/spatial/direction.ts) from `mallware-etc/core` when a prompt depends on where the visitor looks. Allocate `const aim = createDirection()` once and call `viewDirection(player, aim)` after a turn. The horizontal heading uses `dx` and `dz`. The unit vector `x`, `y`, `z` includes pitch.

- `facesDirection(player, target, aim)` checks a bearing or facade and its pitch limit. Specify yaw and pitch in radians.
- `facingTarget(aim, dx, dy, dz, degrees, alreadyLooking)` takes the offset from the eye to a point. Passing true for an existing match widens the angle by four degrees to avoid flicker.
- For targets with bounds or obstructions, see [Three.js destination selection](three.md#target-and-inspect-objects).
