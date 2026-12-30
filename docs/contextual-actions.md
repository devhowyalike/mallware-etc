# Contextual actions

Use an immediate prompt when a visitor can do something where they stand.
For example, a visitor facing the studio can press a button or walk through
the doorway. Both paths should take them to the same place. A visitor
facing the catalog can open a dialog without leaving the gallery.

## Declare the actions

```ts
import { type Arrival, contextActions } from 'mallware-etc/core'

type View = { player: Arrival; inGallery: boolean; movingForward: boolean }
type Command =
  | { kind: 'dialog'; id: 'catalog' }
  | { kind: 'visit'; id: 'studio' }

const offers = contextActions<'book' | 'arch', View, number, Command, 'studio'>({
  book: {
    label: 'Browse the catalog',
    action: { kind: 'dialog', id: 'catalog' },
    when: view => view.inGallery,
    target: {
      kind: 'facade', axis: 'z', at: 0, span: [-1, 1], maxPitch: 0.5,
      through: { at: 2, span: [-0.8, 0.8] },
    },
  },
  arch: {
    label: year => `Visit the studio in ${year}`,
    action: { kind: 'visit', id: 'studio' },
    blocks: 'studio',
    target: ({ player, inGallery }) =>
      inGallery && Math.abs(player.x - 4) < 1 && player.z > 0 && player.z < 2,
    crossing: ({ player, inGallery, movingForward }) =>
      inGallery && movingForward && Math.abs(player.x - 4) < 1 && player.z <= 0,
  },
})
```

The type parameters describe the prompt keys, view, label variant, commands
and suggestion keys. A command can use `kind: 'custom'` for an application
operation. Include any extra fields your handler needs in the command type.

## Register actions across locations

When each location declares its own `actions` record, pass
`collectActions(locations)` from `mallware-etc/core` to `contextActions`.
Locations without actions are skipped. If a location's action record is optional,
check for an absent entry when reading the collected record directly. Keys must be unique across the
place. Registration preserves the literal keys and command payloads.
Use `ContextAction<View, Variant>` to type a location's declarations.
You can also constrain the command and blocked suggestion types.

## Select and activate

1. Call `offers.select(view)` when the pose or layout changes. The first
   eligible target wins in declaration order. Keep only the returned key in
   UI state. An undefined key clears the prompt.
2. Use a bearing for an angular interval, a facade for a horizontal sight
   line or a predicate for a local rule. Angles are in radians. A facade's
   `through` span limits visibility only when the parallel opening lies
   between the viewer and the target.
3. Pass `offers.blocked(key)` to the competing notification source's
   `blocked` property. This leaves unrelated suggestions available.
4. Route clicks, keyboard shortcuts and controller confirmation through
   `offers.activate(key, run)`. The application supplies `run(command)` for
   travel, opening dialogs or custom operations. An undefined key does nothing.
5. After movement, call `offers.activate(offers.crossing(view), run)`.
   Crossing is independent of aim and `when`, so include floor, direction
   and boundary checks in the crossing predicate. Make the predicate true
   only at the intended transition or suspend movement during activation.

## Render the button

Import `ContextPrompt` from `mallware-etc/svelte`. Derive the prompt from
the active key and label variant so it updates when either changes.

```svelte
<ContextPrompt prompt={offers.prompt(key, year)}
  aria-keyshortcuts="E" onclick={() => offers.activate(key, run)}>
  <kbd aria-hidden="true">E</kbd>
</ContextPrompt>
```

The component forwards button attributes and honors `disabled` even when a
prompt is present. It owns the two ARIA attributes below. A dialog command sets
`aria-haspopup="dialog"` and uses its ID for `aria-controls`. Keep that ID on
the corresponding dialog. When selection clears, the button disables
itself and retains the previous label for a CSS fade. The application owns
the button styles and input bindings.
