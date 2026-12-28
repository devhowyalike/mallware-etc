import { runIdleFrame } from '@/core/loading/idle.js'
import type { Place } from '@/core/place.js'
import { layoutTransition } from '@/core/scenes/layout.js'
import type { Origin } from '@/core/scenes/queue.js'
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
  idle,
  approaching,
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
  idle?: {
    eligible?(): boolean
    prepare?(download: boolean, revealing: boolean): boolean
  }
  approaching?(): readonly NoInfer<Id>[]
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
  function canDraw() {
    return !signal.aborted && !layout.pending && !hold?.()
  }
  // Resizing a drawing buffer clears its contents. During a transition,
  // keep the old frame intact and apply the latest dimensions just once.
  function requestResize() {
    if (!resize || signal.aborted) return
    if (!canDraw()) {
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
      // Input can place a visitor in a cached scene synchronously. Its
      // first view may still be preparing when the input callback returns.
      if (resizePending && canDraw()) {
        resizePending = false
        resize?.()
      }
      if (canDraw()) frame(now, seconds, elapsed)
    }
    if (continuous) invalidate()
  }
  function start(now = performance.now()) {
    if (pending === undefined) draw(now)
  }
  // Give the current scene first use of a still frame. During a reveal,
  // spend any spare time locally and leave neighboring scenes alone.
  const reveal = (download: boolean) => idle?.prepare?.(download, true) ?? false
  function prepareIdle(year: Year, from: Origin<Id> | undefined, revealing = false) {
    const { network } = options
    if (
      !canDraw() ||
      network.visiting ||
      globalThis.document?.hidden ||
      idle?.eligible?.() === false
    )
      return
    if (idle?.prepare && from !== 'welcome') {
      const download = network.allowed('idle')
      if (revealing) return runIdleFrame(reveal, download, true)
      if (idle.prepare(download, false)) return
    }
    if (!revealing && from !== undefined) travel.idle(year, from)
  }

  let lastYear: Year | undefined
  let lastEntering = false
  const none = [] as const
  function approach(year: Year, changed: boolean, entering = travel.state.loading) {
    if (!approaching || signal.aborted) return
    if (!changed && entering === lastEntering && year === lastYear) return
    lastYear = year
    lastEntering = entering
    travel.consider('approach', entering ? none : approaching(), year, 'approach')
  }
  function dispose() {
    if (signal.aborted) return
    controller.abort()
    if (pending !== undefined) cancelAnimationFrame(pending)
    layout.cancel()
    travel.dispose()
  }
  return {
    travel,
    layout,
    start,
    invalidate,
    resize: requestResize,
    idle: prepareIdle,
    approach,
    dispose,
    signal,
  }
}
