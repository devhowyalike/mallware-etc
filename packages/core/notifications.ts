import { createAnnouncementTimer } from '@/core/announcement-timer.js'
import { createNoticeHistory } from '@/core/notification-state.js'

export type Notice = { key: string; kind: string }
export type NotificationOptions<N extends Notice> = {
  persistence?: {
    read(): string | null
    listen?(changed: () => void): () => void
    write(value: string): void
    validEntry(value: unknown): value is N
    validTarget(kind: N['kind'], id: string): boolean
  }
  duration: number
  resumeOnClose?: boolean
  priority: readonly N['kind'][]
  maxBanners?: number
  onAccept?: (item: N, saved: boolean) => void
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
  target: string
  variant?: string
  describe(): N
  retire(): void
}
type Source<N> = {
  ready?: Offer<N>
  advance?(ms: number): void
  reset(): void
  restore(): void
  sync?(): void
}

// A renderer can track reads without subscribing to individual clock ticks.
type Observer = { read(): void; changed(): void }

export function createNotifications<N extends Notice>(
  {
    duration,
    priority,
    persistence,
    onAccept,
    resumeOnClose = false,
    maxBanners = 1,
  }: NotificationOptions<N>,
  observer?: Observer
) {
  const sources = new Map<string, Source<N>>()
  let current: Offer<N> | undefined
  let active: N | undefined
  let open = false
  let suspended = false
  let paused = false
  let held = false
  let remaining = 0
  if (!Number.isSafeInteger(maxBanners) || maxBanners < 1)
    throw new RangeError('Invalid banner limit')
  const empty: readonly N[] = []
  let banners = empty
  let visibleLimit = maxBanners
  let displayed = empty
  const timers = new Map<
    N,
    {
      target: string
      variant?: string
      timer: ReturnType<typeof createAnnouncementTimer>
    }
  >()
  let overlayOpen = false

  const history = createNoticeHistory(priority, persistence)
  const clocks: Array<(ms: number) => void> = []
  let restored = false

  function sync() {
    // A remote Restore or Clear all must not be undone by a stale live banner.
    if (
      current &&
      active &&
      (!history.shown.get(active.kind)?.has(current.target) ||
        !history.entries.some((item) => item.key === active?.key))
    )
      retire()
    removeSaved(
      (item) =>
        !history.shown.get(item.kind)?.has(timers.get(item)!.target) ||
        !history.entries.some((entry) => entry.key === item.key)
    )
    for (const [kind, slot] of sources) {
      if (slot.ready && slot.ready !== current && history.shown.get(kind)?.has(slot.ready.target))
        slot.ready = undefined
      slot.sync?.()
    }
    resolve()
  }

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
    if (source.advance) clocks.push(source.advance)
  }

  function updateDisplayed() {
    displayed = banners.length > visibleLimit ? banners.slice(0, visibleLimit) : banners
  }

  function removeBanners(matches: (item: N) => boolean) {
    if (!banners.some(matches)) return
    banners = banners.filter((item) => {
      if (!matches(item)) return true
      timers.get(item)?.timer.pause()
      timers.delete(item)
      return false
    })
    updateDisplayed()
    if (!banners.length) held = false
  }

  function removeSaved(matches: (item: N) => boolean) {
    removeBanners((item) => item !== active && matches(item))
  }

  function savedTarget(item: N, kind: string, target: string) {
    return item.kind === kind && timers.get(item)?.target === target
  }

  function timeBanner(item: N, { target, variant }: Offer<N>, ms: number) {
    timers.set(item, {
      target,
      variant,
      timer: createAnnouncementTimer(ms, () => dismissBanner(item)),
    })
  }

  // Only the live offer owns its source. A displaced banner keeps the same
  // timer, or transfers its remaining exploration time to a reading timer.
  function retire(displaced = false) {
    if (active) {
      if (!displaced || maxBanners === 1) removeBanners((item) => item === active)
      else if (!timers.has(active)) timeBanner(active, current!, remaining)
    }
    current?.retire()
    restored = false
    current = undefined
    active = undefined
  }

  function dismissCurrent() {
    retire()
    resolve()
  }

  function dismissBanner(item: N) {
    if (!canShow() || !banners.includes(item)) return
    if (item === active) return dismissCurrent()
    removeBanners((other) => other === item)
    resolve()
  }

  function acceptBanner(item: N) {
    if (!canShow() || !banners.includes(item)) return
    const saved = item !== active
    batch(() => {
      dismissBanner(item)
      onAccept?.(item, saved)
    })
  }

  function dismiss() {
    if (banners.length) dismissBanner(banners[0])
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
    const visible = !paused && canShow()
    // An active context survives a temporary interruption such as a transition.
    if (open && !resumeOnClose) {
      retire()
      removeSaved(() => true)
    } else if (suspended && !owner?.advance) retire()
    else if (visible && !held) {
      let next: Offer<N> | undefined
      for (const kind of priority) {
        const source = sources.get(kind)
        next = source?.ready
        if (next) break
      }
      if (next !== current) {
        retire(!!next)
        if (next) {
          current = next
          active = next.describe()
          const key = active.key
          removeSaved((item) => item.key === key)
          if (banners.length === maxBanners) {
            const oldest = banners[banners.length - 1]
            removeBanners((item) => item === oldest)
          }
          banners = [active, ...banners]
          updateDisplayed()
          history.present(active, next.target)
          if (sources.get(active.kind)?.advance) remaining = duration
          else timeBanner(active, next, duration)
        }
      }
    }
    // An offer restored behind a dialog only counts once the visitor can see it.
    if (restored && visible && current && active) {
      history.remember(active.kind, current.target)
      restored = false
    }
    for (const [item, { timer }] of timers) {
      if (held || !visible || !displayed.includes(item)) timer.pause()
      else timer.resume()
    }
    history.flush()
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
    const seen = history.shown.get(kind)!
    const slot: Source<N> = {
      reset() {
        cancel()
        target = blocked = undefined
      },
      restore() {
        if (
          target &&
          seen.has(target) &&
          enabled &&
          slot.ready?.id !== target &&
          !banners.some((item) => savedTarget(item, kind, target!))
        )
          settle(target)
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
        target: id,
        describe: () => config.describe(id),
        retire() {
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
      if (next !== undefined && enabled && !seen.has(next) && slot.ready?.id !== next) {
        const wait = config.quick?.(next)
          ? config.approach
          : slot.ready || deliberate
            ? config.switch
            : config.dwell
        delay = setTimeout(() => {
          if (seen.has(next)) return
          settle(next)
          resolve()
        }, wait ?? config.dwell)
      }
      resolve()
    }

    function dismissTarget(id = active?.kind === kind ? current?.id : target) {
      if (id === undefined) return
      history.remember(kind, id)
      removeSaved((item) => savedTarget(item, kind, id))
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
        removeSaved((item) => item.kind === kind)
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
          removeSaved((item) => item.kind === kind)
          if (active?.kind === kind) retire()
        } else if (target && !seen.has(target)) settle(target)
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
          removeSaved((item) => savedTarget(item, kind, value))
          if (active?.kind === kind && current?.id === value) retire()
          if (slot.ready?.id === value) {
            slot.ready = undefined
            if (target === value) waiting = value
          }
        }
        if (waiting !== undefined && waiting !== blocked) {
          if (!seen.has(waiting)) settle(waiting)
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
    const seen = history.shown.get(kind)!
    const skipped = new Set<string>()

    function queue() {
      const next =
        last &&
        last.options.enabled !== false &&
        last.options.eligible !== false &&
        !seen.has(last.group) &&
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
      const before = banners
      if (options?.enabled === false) removeSaved((item) => item.kind === kind)
      const ready = slot.ready
      const group = options?.context ?? id
      if (group && options)
        removeSaved(
          (item) => savedTarget(item, kind, group) && timers.get(item)?.variant !== options.variant
        )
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
      if (pending !== !!queued || ready !== slot.ready || banners !== before) resolve()
    }

    const slot: Source<N> = {
      reset() {
        last = queued = slot.ready = undefined
        cooldown = elapsed = 0
        skipped.clear()
      },
      sync: queue,
      restore() {
        skipped.clear()
        cooldown = 0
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
          target: group,
          variant: options.variant,
          describe: () => config.describe(id, options.variant),
          retire() {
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
        removeSaved((item) => item.kind === kind)
        slot.reset()
        history.forget(kind)
        resolve()
      },
    }
  }

  function restore() {
    restored = !!current
    for (const kind of history.shown.keys()) {
      const slot = sources.get(kind)
      slot?.restore()
      history.forget(kind)
      for (const [item, { target }] of timers)
        if (item !== active && item.kind === kind) history.remember(kind, target)
      slot?.sync?.()
    }
    resolve()
  }

  function clear(item?: N) {
    const index = item ? history.remove(item) : -1
    if (item && index < 0) return index
    if (open && active && (!item || active.key === item.key)) retire()
    removeSaved((other) => !item || item.key === other.key)
    if (!item) history.clear()
    resolve()
    return index
  }

  return {
    source,
    context,
    listen: () => history.listen(sync),
    batch,
    dismiss,
    dismissBanner,
    acceptBanner,
    restore,
    clear,
    accept() {
      if (banners.length) acceptBanner(banners[0])
    },
    advance(ms: number) {
      if (paused || covered()) return
      for (const advance of clocks) advance(ms)
    },
    hold(value: boolean) {
      if (held === value || !banners.length) return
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
      removeSaved(() => true)
      for (const slot of sources.values()) slot.reset()
      if (!persistence) history.reset()
      open = overlayOpen = suspended = false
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
    set visibleLimit(value: number) {
      if (value === visibleLimit) return
      if (!Number.isSafeInteger(value) || value < 1 || value > maxBanners)
        throw new RangeError('Invalid visible limit')
      visibleLimit = value
      updateDisplayed()
      resolve()
    },
    get banners(): readonly N[] {
      observer?.read()
      return suspended ? empty : displayed
    },
    get front() {
      observer?.read()
      return !paused && canShow() ? banners[0] : undefined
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
      return history.entries
    },
    get unread() {
      observer?.read()
      return history.unread
    },
    get restorableCount() {
      observer?.read()
      let count = 0
      for (const targets of history.shown.values()) count += targets.size
      for (const item of banners) {
        const target = item === active ? current?.target : timers.get(item)?.target
        if (target && history.shown.get(item.kind)?.has(target)) count--
      }
      return count
    },
    get open() {
      observer?.read()
      return open
    },
    set open(value: boolean) {
      if (open === value) return
      open = value
      if (open) history.markRead()
      resolve()
    },
    get suspended() {
      observer?.read()
      return suspended
    },
    set suspended(value: boolean) {
      if (suspended === value) return
      suspended = value
      if (value) {
        held = false
        removeSaved(() => true)
      }
      resolve()
    },
  }
}
