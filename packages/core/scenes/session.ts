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
  update,
  hold,
  resize,
  maxDeltaSeconds = 0.1,
  continuous = false,
  redraw,
  ...options
}: {
  place: Place<Id, Year, SectionId>
  frame(now: number, seconds: number, elapsedMs: number): void
  update?(seconds: number, now: number): void
  hold?(): boolean
  resize?(): void
  maxDeltaSeconds?: number
  continuous?: boolean
  redraw?: () => void
} & TravelOptions<NoInfer<Id>, NoInfer<Year>, NoInfer<SectionId>>) {
  const controller = new AbortController()
  const { signal } = controller
  const travel = createTravel(place)(options)
  const requestDraw = redraw ?? invalidate
  const layout = layoutTransition(requestDraw)
  browserConnection()?.addEventListener?.('change', travel.connectionChanged, { signal })
  let pending: number | undefined
  let last: number | undefined
  let resizePending = false
  function invalidate() {
    if (!signal.aborted) pending ??= requestAnimationFrame(draw)
  }
  // Resizing a drawing buffer clears its contents. During a transition,
  // keep the old frame intact and apply the latest dimensions just once.
  function requestResize() {
    if (!resize || signal.aborted) return
    if (layout.pending || hold?.()) {
      resizePending = true
      return
    }
    resizePending = false
    resize()
    requestDraw()
  }
  function draw(now: number) {
    pending = undefined
    if (signal.aborted) return
    const elapsed = Math.max(0, now - (last ?? now))
    last = now
    // A held arrival freezes input too. During a layout change input
    // stays live so the visitor can still supersede the pending request.
    if (!hold?.()) {
      const seconds = Math.min(elapsed / 1000, maxDeltaSeconds)
      update?.(seconds, now)
      if (!signal.aborted && !layout.pending) {
        if (resizePending) {
          resizePending = false
          resize?.()
        }
        if (!signal.aborted) frame(now, seconds, elapsed)
      }
    }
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
  return { travel, layout, start, invalidate, resize: requestResize, dispose, signal }
}
