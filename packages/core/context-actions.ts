import type { Arrival, Bearing, Facade } from '@/core/spatial/coordinates.js'
import { createDirection, facesDirection, viewDirection } from '@/core/spatial/direction.js'

type Command = { kind: 'dialog' | 'visit' | 'custom'; id: string }

export type ContextAction<
  View,
  Variant,
  Action extends Command = Command,
  Block extends string = string,
> = {
  label: string | ((variant: Variant) => string)
  action: Action
  blocks?: Block
  when?: (view: View) => boolean
  target: Bearing | Facade | ((view: View) => boolean)
  // Physical activation is independent of where the visitor is looking.
  crossing?: (view: View) => boolean
}

export type ActionPrompt = { label: string; dialog?: string }

type Pairs<Entries> = {
  [Id in keyof Entries]-?: { id: Id; entry: Entries[Id] }
}[keyof Entries]

type NamedAction<Location> = Location extends { actions?: infer Entries }
  ? Pairs<Location extends { actions: object } ? Entries : Partial<NonNullable<Entries>>>
  : never

// Keep literal action IDs and each command's payload across heterogeneous locations.
export function collectActions<const Locations extends Record<string, object>>(
  locations: Locations
) {
  const result: Record<string, unknown> = Object.create(null)
  for (const location of Object.values(locations)) {
    if (!('actions' in location) || !location.actions) continue
    for (const [id, entry] of Object.entries(location.actions)) {
      if (id in result) throw new Error(`Duplicate action: ${id}`)
      result[id] = entry
    }
  }
  return result as {
    [Pair in NamedAction<Locations[keyof Locations]> as Pair['id']]: Pair['entry']
  }
}

// Declaration order breaks ties. Keep the selected key stable across frames
// and resolve presentation only when the key or variant changes.
export function contextActions<
  Id extends string,
  View extends { player: Arrival },
  Variant,
  Action extends Command,
  Block extends string,
>(entries: Record<Id, ContextAction<View, Variant, Action, Block> | undefined>) {
  const ids = Object.keys(entries) as Id[]
  const direction = createDirection()

  function select(view: View) {
    let aimed = false
    for (const id of ids) {
      const entry = entries[id]
      if (!entry) continue
      const { when, target } = entry
      if (when && !when(view)) continue
      if (typeof target === 'function') {
        if (target(view)) return id
      } else {
        if (!aimed) viewDirection(view.player, direction)
        aimed = true
        if (facesDirection(view.player, target, direction)) return id
      }
    }
  }

  function crossing(view: View) {
    for (const id of ids) if (entries[id]?.crossing?.(view)) return id
  }

  function prompt(id: Id | undefined, variant: Variant): ActionPrompt | undefined {
    const entry = id === undefined ? undefined : entries[id]
    if (!entry) return
    const { label, action } = entry
    return {
      label: typeof label === 'string' ? label : label(variant),
      dialog: action.kind === 'dialog' ? action.id : undefined,
    }
  }

  function activate(id: Id | undefined, run: (action: Action) => void) {
    const entry = id === undefined ? undefined : entries[id]
    if (entry) run(entry.action)
  }

  function blocked(id?: Id) {
    return id === undefined ? undefined : entries[id]?.blocks
  }

  return { select, crossing, prompt, activate, blocked }
}
