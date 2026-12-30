import type { Notice, NotificationOptions } from '@/core/notifications.js'

export function createNoticeHistory<N extends Notice>(
  priority: readonly N['kind'][],
  persistence: NotificationOptions<N>['persistence']
) {
  let entries: readonly N[] = []
  let unread = false
  // Keep the same sets throughout registration, reset and changes in other tabs.
  const shown = new Map(priority.map((kind) => [kind, new Set<string>()]))
  let dirty = false
  let lastSaved: string | null = null

  function load() {
    if (!persistence) return false
    try {
      const raw = persistence.read()
      if (raw === lastSaved) return false
      const saved = raw === null ? { version: 1 } : JSON.parse(raw)
      if (saved?.version !== 1) return false
      const keys = new Set<string>()
      const items: N[] = []
      for (const item of Array.isArray(saved.entries) ? saved.entries : []) {
        if (!persistence.validEntry(item) || !shown.has(item.kind) || keys.has(item.key)) continue
        keys.add(item.key)
        items.push(item)
      }
      entries = items
      unread = items.length > 0 && saved.unread === true
      for (const [kind, targets] of shown) {
        targets.clear()
        const ids = saved.targets?.[kind]
        if (Array.isArray(ids))
          for (const id of ids)
            if (typeof id === 'string' && persistence.validTarget(kind, id)) targets.add(id)
      }
      lastSaved = raw
      return true
    } catch {
      return false
    }
  }
  load()

  function flush() {
    if (!dirty) return
    dirty = false
    if (!persistence) return
    const targets: Record<string, string[]> = Object.create(null)
    for (const [kind, ids] of shown) targets[kind] = [...ids]
    try {
      const raw = JSON.stringify({ version: 1, entries, unread, targets })
      if (raw === lastSaved) return
      persistence.write(raw)
      lastSaved = raw
    } catch {
      // Keep the live manager usable when storage is full or blocked.
    }
  }

  function listen(changed: () => void) {
    if (!persistence?.listen) return
    function sync() {
      if (load()) changed()
    }
    const stop = persistence.listen(sync)
    sync()
    return stop
  }

  function remember(kind: string, id: string) {
    const targets = shown.get(kind)!
    if (targets.has(id)) return
    targets.add(id)
    dirty = true
  }

  function forget(kind: string) {
    const targets = shown.get(kind)!
    if (!targets.size) return
    targets.clear()
    dirty = true
  }

  function clear() {
    if (entries.length) dirty = true
    entries = []
    unread = false
  }

  return {
    shown,
    listen,
    flush,
    remember,
    forget,
    clear,
    get entries() {
      return entries
    },
    get unread() {
      return unread
    },
    present(item: N, target: string) {
      remember(item.kind, target)
      entries = [item, ...entries.filter((entry) => entry.key !== item.key)]
      unread = dirty = true
    },
    markRead() {
      if (!unread) return
      unread = false
      dirty = true
    },
    remove(item: N) {
      const index = entries.indexOf(item)
      if (index >= 0) {
        entries = entries.toSpliced(index, 1)
        if (!entries.length) unread = false
        dirty = true
      }
      return index
    },
    reset() {
      clear()
      for (const targets of shown.values()) targets.clear()
      dirty = false
    },
  }
}
