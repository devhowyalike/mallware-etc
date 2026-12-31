import { tick, untrack } from 'svelte'
import { on } from 'svelte/events'
import { createAnnouncementTimer } from '@/core/announcement-timer.js'
import {
  createNotifications as manager,
  type Notice,
  type NotificationOptions,
} from '@/core/notifications.js'
import { swipeNotification } from '@/svelte/swipe.js'

// Call in an effect keyed by the announcement. Disposal cancels its remaining time.
export function timeAnnouncement(duration: number, covered: () => boolean, expire: () => void) {
  const timer = createAnnouncementTimer(duration, expire)
  const hidden = $derived(covered())
  $effect(() => {
    if (hidden) return
    timer.resume()
    return timer.pause
  })
}

export function createNotifications<N extends Notice>(options: NotificationOptions<N>) {
  let version = $state(0)
  const notifications = manager(options, {
    read: () => version,
    changed: () => untrack(() => version++),
  })

  function observe(node: HTMLElement) {
    const doc = node.ownerDocument
    // Read committed dialog state. A commandfor default action can run after
    // beforetoggle microtasks, and a canceled open never mutates the attribute.
    const observer = new MutationObserver(sync)
    function sync() {
      const modal = doc.querySelector('dialog:modal')
      notifications.pause(!!modal)
      // An open dialog can also be unmounted without closing. Watch removals
      // only while a modal is present.
      observer.observe(doc, { subtree: true, attributeFilter: ['open'], childList: !!modal })
    }
    sync()
    return () => {
      observer.disconnect()
      notifications.pause(false)
    }
  }

  function bindBanners(node: HTMLElement, stack: boolean) {
    let hovered = node.matches(':hover') && matchMedia('(hover: hover)').matches
    let focused = node.contains(node.ownerDocument.activeElement)
    function sync() {
      notifications.hold(hovered || focused)
    }
    if (stack) {
      // The next offer can replace the last row without a pointer boundary event.
      const banners = $derived(notifications.banners)
      $effect(() => {
        if (banners.length) sync()
      })
    }
    const cleanup = [
      stack ? observe(node) : swipeNotification(node, true),
      on(node, 'pointerenter', (event) => {
        if (!stack && event.pointerType === 'touch') return
        hovered = true
        sync()
      }),
      on(node, 'pointerleave', (event) => {
        if (!stack && event.pointerType === 'touch') return
        hovered = false
        sync()
      }),
      on(node, 'focusin', () => {
        focused = true
        sync()
      }),
      on(node, 'focusout', (event) => {
        focused = event.relatedTarget instanceof Node && node.contains(event.relatedTarget)
        sync()
      }),
    ]
    sync()
    return () => {
      for (const dispose of cleanup) dispose()
      notifications.hold(false)
    }
  }

  async function clearAndFocus(panel: HTMLElement, item?: N) {
    const index = notifications.clear(item)
    if (item && index < 0) return
    await tick()
    const buttons = panel.querySelectorAll<HTMLButtonElement>('[data-dismiss]')
    const next =
      buttons[Math.min(index, buttons.length - 1)] ?? panel.querySelector<HTMLElement>('.close')
    next?.focus()
  }

  return Object.assign(notifications, {
    observe,
    banner: (node: HTMLElement) => bindBanners(node, false),
    stack: (node: HTMLElement) => bindBanners(node, true),
    stackRow: (node: HTMLElement) => swipeNotification(node, true),
    row: (node: HTMLElement) => swipeNotification(node),
    clearAndFocus,
  })
}

export function promptGrace<T extends string>(
  source: { readonly target?: T; update(id?: T, deliberate?: boolean): void },
  secondsFor: (target: T) => number | undefined
) {
  let grace = $state.raw<{ target: T; timeout: number }>()

  function clear() {
    if (!grace) return
    window.clearTimeout(grace.timeout)
    grace = undefined
  }

  function update(facing?: T, allowGrace = false, deliberate = false) {
    if (grace && !facing && allowGrace) return
    const target = source.target
    const seconds = !facing && allowGrace && target && secondsFor(target)
    clear()
    if (target && seconds) grace = { target, timeout: window.setTimeout(clear, seconds * 1000) }
    source.update(facing, deliberate)
  }

  return {
    clear,
    update,
    get target() {
      return grace?.target ?? source.target
    },
  }
}
