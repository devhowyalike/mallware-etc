import { createAnnouncementTimer } from '@/core/announcement-timer.js'

export type Notice = { key: string; kind: string }
export type NotificationOptions<N extends Notice> = {
  duration: number
  resumeOnClose?: boolean
  priority: readonly N['kind'][]
  onAccept?: (item: N) => void
}

type Proximity<T, N> = {
  describe(id: T): N
  dwell: number
  switch?: number
  approach?: number
  quick?(id: T): boolean
}

type Context<T, V, N> = {
  describe(id: T, variant: V): N
  cooldown: number
  locked?(): boolean
}

type Visit<V> = {
  variant: V
  context?: string
  delay: number
  enabled?: boolean
  eligible?: boolean
}

type Offer<N> = {
  id: string
  describe(): N
  retire(): void
}
type Source<N> = {
  ready?: Offer<N>
  advance?(ms: number): void
  reset(): void
  restore(): void
  retired: Set<string>
}

// A renderer can track reads without subscribing to individual clock ticks.
type Observer = { read(): void; changed(): void }

export function createNotifications<N extends Notice>(
  { duration, priority, onAccept, resumeOnClose = false }: NotificationOptions<N>,
  observer?: Observer
) {
  const sources = new Map<string, Source<N>>()
  let current: Offer<N> | undefined
  let active: N | undefined
  let entries: readonly N[] = []
  let unread = false
  let open = false
  let suspended = false
  let paused = false
  let held = false
  let remaining = 0
  let timer: ReturnType<typeof createAnnouncementTimer> | undefined
  let overlayOpen = false

  function covered() {
    return overlayOpen || open
  }

  function canShow() {
    return !suspended && !covered()
  }

  function register(kind: string, source: Source<N>) {
    if (!priority.includes(kind) || sources.has(kind))
      throw new Error(`Invalid notification source: ${kind}`)
    sources.set(kind, source)
  }

  function retire() {
    timer?.pause()
    timer = undefined
    current?.retire()
    current = undefined
    active = undefined
    held = false
  }

  function dismissCurrent() {
    retire()
    resolve()
  }

  function dismiss() {
    if (current && canShow()) dismissCurrent()
  }

  // A transition can change several sources. Only record the final selection.
  let batching = false
  let pending = false
  function batch<R>(update: () => R): R {
    if (batching) return update()
    batching = true
    try {
      return update()
    } finally {
      batching = false
      if (pending) resolve()
    }
  }

  function resolve() {
    if (batching) {
      pending = true
      return
    }
    pending = false
    const owner = active && sources.get(active.kind)
    // An active context survives a temporary interruption such as a transition.
    if ((open && !resumeOnClose) || (suspended && !owner?.advance)) retire()
    else if (canShow() && !held) {
      let next: Offer<N> | undefined
      for (const kind of priority) {
        const source = sources.get(kind)
        next = source?.ready
        if (next) break
      }
      if (next !== current) {
        retire()
        if (next) {
          current = next
          active = next.describe()
          const item = active
          entries = [item, ...entries.filter((entry) => entry.key !== item.key)]
          unread = true
          if (sources.get(item.kind)?.advance) remaining = duration
          else timer = createAnnouncementTimer(duration, dismiss)
        }
      }
    }
    if (held || paused || !canShow()) timer?.pause()
    else timer?.resume()
    observer?.changed()
  }

  function source<K extends N['kind'], T extends string = string>(
    kind: K,
    config: Proximity<T, N & { kind: NoInfer<K> }>
  ) {
    let target: T | undefined
    let enabled = true
    let blocked: T | undefined
    let waiting: T | undefined
    let delay: ReturnType<typeof setTimeout> | undefined
    const retired = new Set<string>()
    const slot: Source<N> = {
      retired,
      reset() {
        cancel()
        target = blocked = undefined
      },
      restore() {
        if (target && retired.has(target) && enabled) settle(target)
        retired.clear()
      },
    }
    register(kind, slot)

    function cancel() {
      clearTimeout(delay)
      delay = waiting = slot.ready = undefined
    }

    function settle(id: T) {
      clearTimeout(delay)
      delay = undefined
      // A conflicting control owns this target, not the previous banner.
      if (id === blocked) {
        waiting = id
        return
      }
      const offer: Offer<N> = {
        id,
        describe: () => config.describe(id),
        retire() {
          retired.add(id)
          if (slot.ready === offer) slot.ready = undefined
        },
      }
      slot.ready = offer
    }

    function update(next?: T, deliberate = false) {
      if (target === next) return
      target = next
      waiting = undefined
      clearTimeout(delay)
      delay = undefined
      // Losing reach cancels unfinished dwell. A qualified offer owns its reading time.
      if (next !== undefined && slot.ready?.id !== next)
        slot.ready = active?.kind === kind ? current : undefined
      if (next !== undefined && enabled && !retired.has(next) && slot.ready?.id !== next) {
        const wait = config.quick?.(next)
          ? config.approach
          : slot.ready || deliberate
            ? config.switch
            : config.dwell
        delay = setTimeout(() => {
          settle(next)
          resolve()
        }, wait ?? config.dwell)
      }
      resolve()
    }

    function dismissTarget(id = active?.kind === kind ? current?.id : target) {
      if (id === undefined) return
      retired.add(id)
      if (target === id) {
        waiting = undefined
        clearTimeout(delay)
        delay = undefined
      }
      if (slot.ready?.id === id) slot.ready = undefined
      if (active?.kind === kind && current?.id === id) retire()
      resolve()
    }

    return {
      update,
      dismiss: (id?: T) => dismissTarget(id),
      reset() {
        slot.reset()
        if (active?.kind === kind) retire()
        resolve()
      },
      get target() {
        observer?.read()
        return target
      },
      get visible() {
        observer?.read()
        return canShow() && active?.kind === kind ? (current?.id as T) : undefined
      },
      get enabled() {
        observer?.read()
        return enabled
      },
      set enabled(value: boolean) {
        if (enabled === value) return
        enabled = value
        if (!value) {
          cancel()
          if (active?.kind === kind) retire()
        } else if (target && !retired.has(target)) settle(target)
        resolve()
      },
      get blocked() {
        observer?.read()
        return blocked
      },
      set blocked(value: T | undefined) {
        if (blocked === value) return
        blocked = value
        if (value !== undefined) {
          if (active?.kind === kind && current?.id === value) retire()
          if (slot.ready?.id === value) {
            slot.ready = undefined
            if (target === value) waiting = value
          }
        }
        if (waiting !== undefined && waiting !== blocked) {
          settle(waiting)
          waiting = undefined
        }
        resolve()
      },
    }
  }

  function context<K extends N['kind'], T extends string = string, V extends string = string>(
    kind: K,
    config: Context<T, V, N & { kind: NoInfer<K> }>
  ) {
    let last: { id: T; options: Visit<V>; group: string } | undefined
    let queued: typeof last
    let elapsed = 0
    let cooldown = 0
    const retired = new Set<string>()
    const skipped = new Set<string>()

    function queue() {
      const next =
        last &&
        last.options.enabled !== false &&
        last.options.eligible !== false &&
        !retired.has(last.group) &&
        !skipped.has(last.group) &&
        !slot.ready
          ? last
          : undefined
      if (next?.id !== queued?.id || next?.group !== queued?.group) elapsed = 0
      queued = next
    }

    function visit(id: T, options: Visit<V>): void
    function visit(id?: undefined): void
    function visit(id?: T, options?: Visit<V>) {
      if (
        last &&
        last.id === id &&
        last.options.variant === options?.variant &&
        last.options.context === options.context &&
        last.options.enabled === options.enabled &&
        last.options.eligible === options.eligible &&
        last.options.delay === options.delay
      )
        return
      const ready = slot.ready
      const group = options?.context ?? id
      if (last && group === last.group && options?.variant !== last.options.variant)
        skipped.add(group)
      if (
        slot.ready &&
        (last?.group !== group || options?.enabled === false || (group && skipped.has(group)))
      ) {
        if (current === slot.ready) retire()
        slot.ready = undefined
      }
      const pending = !!queued
      last =
        id !== undefined && options
          ? { id, options: { ...options }, group: options.context ?? id }
          : undefined
      queue()
      if (pending !== !!queued || ready !== slot.ready) resolve()
    }

    const slot: Source<N> = {
      retired,
      reset() {
        last = queued = slot.ready = undefined
        cooldown = elapsed = 0
        skipped.clear()
      },
      restore() {
        retired.clear()
        skipped.clear()
        cooldown = 0
        queue()
      },
      advance(ms) {
        if (current && current === slot.ready) {
          if (held || suspended) return
          remaining -= ms
          if (remaining <= 0) {
            const excess = -remaining
            dismiss()
            cooldown = Math.max(0, cooldown - excess)
          }
          return
        }
        cooldown = Math.max(0, cooldown - ms)
        if (!queued) return
        elapsed += ms
        if (elapsed < queued.options.delay || cooldown > 0 || config.locked?.()) return
        const { id, group, options } = queued
        queued = undefined
        slot.ready = {
          id,
          describe: () => config.describe(id, options.variant),
          retire() {
            retired.add(group)
            slot.ready = undefined
            cooldown = config.cooldown
          },
        }
        resolve()
      },
    }
    register(kind, slot)
    return {
      visit,
      get pending() {
        observer?.read()
        return !!queued || !!slot.ready
      },
      dismiss() {
        if (!suspended && slot.ready && slot.ready === current) dismissCurrent()
      },
      reset() {
        if (active?.kind === kind) retire()
        slot.reset()
        retired.clear()
        resolve()
      },
    }
  }

  function restore() {
    for (const slot of sources.values()) slot.restore()
    resolve()
  }

  function clear(item?: N) {
    if (!item) {
      if (open && active) retire()
      entries = []
      unread = false
      restore()
      return -1
    }
    const index = entries.indexOf(item)
    if (index >= 0) {
      if (open && active === item) retire()
      entries = entries.toSpliced(index, 1)
      if (!entries.length) unread = false
      observer?.changed()
    }
    return index
  }

  return {
    source,
    context,
    batch,
    dismiss,
    restore,
    clear,
    accept() {
      if (!active || !canShow()) return
      const item = active
      batch(() => {
        dismiss()
        onAccept?.(item)
      })
    },
    advance(ms: number) {
      if (paused || covered()) return
      for (const slot of sources.values()) slot.advance?.(ms)
    },
    hold(value: boolean) {
      if (held === value || !active) return
      held = value
      resolve()
    },
    pause(value: boolean) {
      if (paused === value) return
      paused = value
      resolve()
    },
    reset() {
      retire()
      for (const slot of sources.values()) {
        slot.reset()
        slot.retired.clear()
      }
      entries = []
      unread = open = overlayOpen = suspended = false
      observer?.changed()
    },
    // A renderer can keep the interrupted item mounted while input sees no active action.
    get covered() {
      observer?.read()
      return covered()
    },
    get overlayOpen() {
      observer?.read()
      return overlayOpen
    },
    set overlayOpen(value: boolean) {
      if (value === overlayOpen) return
      overlayOpen = value
      resolve()
    },
    get active() {
      observer?.read()
      return canShow() ? active : undefined
    },
    get presented() {
      observer?.read()
      return suspended ? undefined : active
    },
    get entries() {
      observer?.read()
      return entries
    },
    get unread() {
      observer?.read()
      return unread
    },
    get restorableCount() {
      observer?.read()
      let count = 0
      for (const slot of sources.values()) count += slot.retired.size
      return count
    },
    get open() {
      observer?.read()
      return open
    },
    set open(value: boolean) {
      if (open === value) return
      open = value
      if (open) unread = false
      resolve()
    },
    get suspended() {
      observer?.read()
      return suspended
    },
    set suspended(value: boolean) {
      if (suspended === value) return
      suspended = value
      if (value) held = false
      resolve()
    },
  }
}
