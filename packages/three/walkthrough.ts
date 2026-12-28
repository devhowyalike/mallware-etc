import type { Scene } from 'three'
import type { Walkable } from '@/core/movement.js'
import type { Place, Years } from '@/core/place.js'
import type { Section } from '@/core/scenes/builder.js'
import type { Routes } from '@/core/scenes/queue.js'
import type { Arrival, Point } from '@/core/spatial/coordinates.js'
import { createTravel, SupersededVisit } from '@/core/travel/agent.js'
import { browserConnection, createNetwork, type Network } from '@/core/travel/network.js'
import { createView } from '@/three/view.js'

export type Visit<Id, Year> = {
  destination: Id
  preferred: Year
  year: Year
  name: string
}

// A definition can back several canvases. Allocate mutable scene state and
// section caches in build(), once for each walkthrough.
export type WalkthroughPlace<
  Id extends string,
  Year extends string,
  SectionId extends string,
> = Place<Id, Year, SectionId> & {
  calendar: { years: Years<Year> }
  arrival(id: Id, preferred: Year): Visit<Id, Year>
  spatial: { resolve(id: Id, preferred: Year, portrait: boolean): { arrival: Arrival } }
  routes?: Routes<Id>
  walkable: Walkable
  eyeY(x: number, z: number): number
  locate?(point: Point): Id
  build(context: { network: Network; invalidate(): void; signal: AbortSignal }): {
    scene: Scene
    sections: Record<SectionId, Section<Id, Year>>
    enter?(visit: Visit<Id, Year>): void
    dispose?(): void
  }
}

export function createWalkthrough<
  Id extends string,
  Year extends string,
  SectionId extends string,
>({
  canvas,
  place,
  preferred = place.calendar.years[0],
  update,
  onArrival,
  onError,
}: {
  canvas: HTMLCanvasElement
  place: WalkthroughPlace<Id, Year, SectionId>
  preferred?: NoInfer<Year>
  update?(seconds: number): void
  onArrival?(visit: Visit<Id, Year>, previous: Id): void
  onError?(error: unknown, id: Id): void
}) {
  const controller = new AbortController()
  const { signal } = controller
  const network = createNetwork()
  let frame: number | undefined
  let last = 0
  // Release the caller as soon as another request wins, even if a loader
  // is still waiting on a download shared with the next destination.
  let sequence = 0
  let interrupt: (() => void) | undefined
  function supersede() {
    interrupt?.()
    interrupt = undefined
    return ++sequence
  }
  let zone = place.start
  // A static scene only needs a frame on invalidation. Continuous input
  // polling uses the same frame, before the pending draw.
  function requestDraw() {
    if (!signal.aborted) frame ??= requestAnimationFrame(render)
  }
  function render(now: number) {
    frame = undefined
    if (update) {
      update(Math.min((now - last) / 1000, 0.05))
      last = now
      requestDraw()
    }
    if (!signal.aborted && !travel.state.loading) view.draw()
  }
  function pose(id: Id, selected: Year) {
    return place.spatial.resolve(id, selected, canvas.clientHeight > canvas.clientWidth).arrival
  }
  let view: ReturnType<typeof createView>
  let built: ReturnType<typeof place.build> | undefined
  try {
    built = place.build({ network, signal, invalidate: () => view?.invalidate() })
    view = createView({
      canvas,
      scene: built.scene,
      arrival: pose(place.start, preferred),
      walkable: place.walkable,
      eyeY: place.eyeY,
      requestDraw,
      acceptStep,
    })
  } catch (error) {
    controller.abort()
    built?.dispose?.()
    throw error
  }
  const model = built
  const { routes } = place
  const travel = createTravel(place)({ network, sections: model.sections, routes })
  browserConnection()?.addEventListener?.('change', travel.connectionChanged, { signal })

  // Change the preference and player position only after preparation succeeds.
  // A newer request or disposal can arrive at the await boundary.
  async function enter(id: Id, selected: Year, jump: boolean, step?: Arrival) {
    if (signal.aborted) return false
    const ticket = supersede()
    const previous = travel.state.current
    try {
      const prepare = travel.plan(id, selected)
      // Subscribers can request another destination during plan().
      if (ticket !== sequence) return false
      if (prepare) {
        const replaced = new Promise<void>((resolve) => {
          interrupt = resolve
        })
        await Promise.race([prepare(), replaced])
      } else if (ticket === 1) {
        // A prebuilt start room can be ready immediately. Let the host
        // receive the walkthrough before calling its first onArrival.
        await Promise.resolve()
      }
      if (ticket !== sequence) return false
      const p = step ?? view.player
      if (jump || !place.walkable(p.x, p.z)) view.arrive(pose(id, selected))
      else {
        if (step) view.arrive(step)
        view.player.y = place.eyeY(p.x, p.z)
      }
    } catch (error) {
      if (ticket !== sequence || error instanceof SupersededVisit) return false
      travel.fail(id)
      if (onError) onError(error, id)
      else console.error(error)
      return false
    } finally {
      if (ticket === sequence) interrupt = undefined
    }
    preferred = selected
    zone = id
    const arrival = place.arrival(id, preferred)
    travel.arrived(id)
    if (ticket !== sequence) return false
    model.enter?.(arrival)
    if (routes) travel.consider('nearby', routes[id], preferred, 'idle')
    view.invalidate()
    onArrival?.(arrival, previous)
    return true
  }
  function acceptStep(next: Readonly<Arrival>) {
    if (!place.locate) return true
    const room = place.locate(next)
    // Hold the last valid pose while a scene loads. After a failure, retry
    // only on an explicit visit or after moving away and crossing again.
    if (room !== zone) {
      zone = room
      if (room !== travel.state.current) void enter(room, preferred, false, { ...next })
    }
    return room === travel.state.current
  }
  function advance(forward: number, turn: number, tilt = 0) {
    if (!signal.aborted && !travel.state.loading) view.advance(forward, turn, tilt)
  }
  function dispose() {
    if (signal.aborted) return
    supersede()
    controller.abort()
    if (frame !== undefined) cancelAnimationFrame(frame)
    travel.dispose()
    try {
      model.dispose?.()
    } finally {
      view.dispose()
    }
  }
  return {
    ready: enter(place.start, preferred, false),
    visit: (id: Id) => enter(id, preferred, true),
    setYear: (year: Year) => enter(travel.state.current, year, false),
    get preferred() {
      return preferred
    },
    state: travel.state,
    subscribe: travel.subscribe,
    advance,
    invalidate: view.invalidate,
    get player(): Readonly<Arrival> {
      return view.player
    },
    get stats() {
      return view.stats
    },
    dispose,
  }
}
