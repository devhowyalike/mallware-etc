import { on } from 'svelte/events'

type Timing = { dwell: number; approach: number; switch: number; leave: number; cooldown: number }
type ResetScope = 'view' | 'walkthrough'
export function createHint<T extends string>({
  preference,
  duration,
  quick,
  timing,
  dismissed,
  activeDialog,
}: {
  preference: { checked: boolean }
  duration: number
  quick?: (id: T) => boolean
  timing: Timing
  dismissed: { has(id: T): boolean; add(id: T): void }
  activeDialog?: () => HTMLDialogElement | undefined
}) {
  // Input and interactions follow the live target. Only the suggestion waits.
  let target = $state<T>()
  let settled = $state<T>()
  let entry = $state<number>()
  let departure: number | undefined
  const expiredUntil = new Map<T, number>()
  const visible = $derived(
    preference.checked && settled && !dismissed.has(settled) ? settled : undefined
  )

  function settle(id?: T) {
    window.clearTimeout(departure)
    departure = undefined
    settled = id
  }

  function cancelEntry() {
    window.clearTimeout(entry)
    entry = undefined
  }

  function reset(scope: ResetScope = 'view') {
    if (scope === 'walkthrough') expiredUntil.clear()
    cancelEntry()
    target = undefined
    settle()
  }

  function update(next?: T, deliberate = false, leave = timing.leave) {
    if (next === target) return
    target = next
    cancelEntry()
    if (next === settled) return settle(next)
    // A succession of near misses must not keep an old row alive indefinitely.
    if (settled && departure === undefined) {
      departure = window.setTimeout(() => settle(), leave)
    }
    if (!next || dismissed.has(next)) return
    const approaching = quick?.(next)
    if (!approaching && performance.now() < (expiredUntil.get(next) ?? 0)) return
    const delay = approaching
      ? timing.approach
      : settled || deliberate
        ? timing.switch
        : timing.dwell
    entry = window.setTimeout(() => {
      entry = undefined
      settle(next)
    }, delay)
  }

  function dismiss(id = visible) {
    if (id) dismissed.add(id)
  }

  function restore() {
    // A dismissed target may have re-entered range without starting a dwell timer.
    if (target && dismissed.has(target)) {
      cancelEntry()
      settle(target)
    } else if (settled && dismissed.has(settled)) {
      // Don't bring back a row that was already leaving.
      settle()
    }
  }

  // Only the visible row attaches listeners. Svelte cleans them up on target changes.
  function timer(row: HTMLElement) {
    if (!visible) return
    const id = visible
    let remaining = duration
    let started = 0
    let timeout: number | undefined
    let hovered = row.matches(':hover')
    function pause() {
      if (timeout === undefined) return
      window.clearTimeout(timeout)
      timeout = undefined
      remaining -= performance.now() - started
    }
    function resume() {
      if (
        timeout !== undefined ||
        hovered ||
        row.contains(document.activeElement) ||
        activeDialog?.()
      )
        return
      started = performance.now()
      timeout = window.setTimeout(() => {
        expiredUntil.set(id, performance.now() + timing.cooldown)
        settle()
      }, remaining)
    }
    const cleanup = [
      on(row, 'pointerenter', (event) => {
        if (event.pointerType === 'touch') return
        hovered = true
        pause()
      }),
      on(row, 'pointerleave', () => {
        hovered = false
        resume()
      }),
      on(row, 'focusin', pause),
      on(row, 'focusout', resume),
    ]
    // Native toggle and close events can arrive a task after the timer fires.
    // Check after showModal/close changes the open state, including canceled opens.
    let disposed = false
    if (activeDialog) {
      const syncDialog = () => {
        if (disposed) return
        if (activeDialog()) pause()
        else resume()
      }
      cleanup.push(
        on(
          document,
          'beforetoggle',
          (event) => {
            if (event.target instanceof HTMLDialogElement) queueMicrotask(syncDialog)
          },
          { capture: true }
        ),
        on(document, 'close', syncDialog, { capture: true })
      )
    }
    resume()
    return () => {
      disposed = true
      pause()
      for (const remove of cleanup) remove()
    }
  }

  return {
    get target() {
      return target
    },
    get pending() {
      return entry !== undefined && preference.checked && target && !dismissed.has(target)
        ? target
        : undefined
    },
    get visible() {
      return visible
    },
    reset,
    update,
    dismiss,
    restore,
    timer,
  }
}

export function promptGrace<T extends string>(
  hint: Pick<ReturnType<typeof createHint<T>>, 'target' | 'reset' | 'update'>,
  secondsFor: (target: T) => number | undefined
) {
  let grace = $state.raw<{ target: T; timeout: number }>()

  function clearGrace() {
    if (!grace) return
    window.clearTimeout(grace.timeout)
    grace = undefined
  }

  function update(facing?: T, allowGrace = false, deliberate = false) {
    if (grace && !facing) {
      if (allowGrace) return
      // Leaving the eligible area ends the grace immediately.
      hint.reset()
    }
    const target = hint.target
    const seconds = !facing && allowGrace && target && secondsFor(target)
    clearGrace()
    if (target && seconds) {
      // Looking away cancels pending hints even when controller reach persists.
      grace = { target, timeout: window.setTimeout(clearGrace, seconds * 1000) }
      hint.update(undefined, false, seconds * 1000)
      return
    }
    hint.update(facing, deliberate)
  }

  return {
    clear: clearGrace,
    update,
    get target() {
      return grace?.target ?? hint.target
    },
  }
}
