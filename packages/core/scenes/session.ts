import type { Place } from '@/core/place.js'
import { layoutTransition } from '@/core/scenes/layout.js'
import { createTravel, type TravelOptions } from '@/core/travel/agent.js'
import { browserConnection } from '@/core/travel/network.js'

// Both on-demand views and continuous custom passes use a single frame owner.
export function createWalkthroughSession<
  Id extends string,
  Year extends string,
  SectionId extends string,
>({
  place,
  frame,
  continuous = false,
  redraw,
  ...options
}: {
  place: Place<Id, Year, SectionId>
  frame(now: number): void
  continuous?: boolean
  redraw?: () => void
} & TravelOptions<NoInfer<Id>, NoInfer<Year>, NoInfer<SectionId>>) {
  const controller = new AbortController()
  const { signal } = controller
  const travel = createTravel(place)(options)
  const layout = layoutTransition(redraw ?? invalidate)
  browserConnection()?.addEventListener?.('change', travel.connectionChanged, { signal })
  let pending: number | undefined
  function invalidate() {
    if (!signal.aborted) pending ??= requestAnimationFrame(draw)
  }
  function draw(now: number) {
    pending = undefined
    if (signal.aborted) return
    frame(now)
    if (continuous) invalidate()
  }
  function start(now = performance.now()) {
    if (pending === undefined) draw(now)
  }
  function dispose() {
    if (signal.aborted) return
    controller.abort()
    if (pending !== undefined) cancelAnimationFrame(pending)
    layout.cancel()
    travel.dispose()
  }
  return { travel, layout, start, invalidate, dispose, signal }
}
