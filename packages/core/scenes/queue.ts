import type { Place } from '@/core/place.js'
import type { Section } from '@/core/scenes/builder.js'

export type Origin<LocationId> = LocationId | 'welcome'
export type Routes<LocationId extends string> = Record<Origin<LocationId>, readonly LocationId[]>

// Most recent visit first. Speculative work gets space without counting as a visit.
export function retainSections<Id>(
  previous: readonly Id[],
  active: readonly Id[],
  nearby: readonly Id[],
  release: (id: Id) => void,
  limit = 3
) {
  const keep = new Set([...active, ...nearby])
  for (const id of previous) {
    if (keep.size < limit) keep.add(id)
    else if (!keep.has(id)) release(id)
  }
  return [...new Set([...active, ...previous, ...nearby])].filter((id) => keep.has(id))
}

// Prepare at most two other sections. A map
// selection takes the first slot. Rooms sharing a scene share a slot too.
export function preparationQueue<
  LocationId extends string,
  Year extends string,
  SectionId extends string,
>(
  place: Place<LocationId, Year, SectionId>,
  routes: Routes<LocationId>,
  sections: Record<SectionId, Section<LocationId, Year>>,
  preload: (id: LocationId, request: { years: readonly Year[]; gpu: boolean }) => boolean,
  retentionLimit?: (from: Origin<LocationId>, hasArrived: boolean) => number
) {
  const { sectionOf } = place
  let hasArrived = false
  let origin: Origin<LocationId> | undefined
  let preferred: LocationId | undefined
  let year: Year | undefined
  let queue: LocationId[] = []
  let request: { years: readonly Year[]; gpu: boolean }
  function openingSections() {
    return (Object.keys(sections) as SectionId[]).filter((id) => sections[id].opening)
  }
  // The first trip can precede idle selection, including with Data Saver.
  let retained: SectionId[] = retentionLimit ? openingSections() : []
  const release = (id: SectionId) => sections[id].release?.()

  function limitFor(from: Origin<LocationId>) {
    const limit = retentionLimit?.(from, hasArrived) ?? 3
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid section limit')
    return limit
  }

  function activate(from: Origin<LocationId>, active: SectionId[]) {
    retained = retainSections(retained, active, [], release, limitFor(from))
    queue = []
    origin = undefined
  }

  function select(from: Origin<LocationId>, selected: Year, target?: LocationId) {
    if (origin === from && year === selected && preferred === target) return
    const limit = limitFor(from)
    origin = from
    year = selected
    request = { years: [year], gpu: true }
    preferred = target
    const active = from === 'welcome' ? openingSections() : [sectionOf(from)]
    const downloads: LocationId[] = []
    const nearby: SectionId[] = []
    const reserved: SectionId[] = []
    queue = []
    for (const id of target ? [target, ...routes[from]] : routes[from]) {
      const section = sectionOf(id)
      if (active.includes(section) || nearby.includes(section)) continue
      // Keep download hints independent of construction and GPU residency.
      nearby.push(section)
      downloads.push(id)
      if (!retentionLimit || active.length + reserved.length < limit) {
        reserved.push(section)
        queue.push(id)
      } else if (sections[section].preloadWhileReleased) queue.push(id)
      if (downloads.length === 2) break
    }
    retained = retainSections(retained, active, reserved, release, limit)
    return downloads
  }

  function advance() {
    if (!year) return false
    for (const id of queue) if (preload(id, request)) return true
    return false
  }
  return {
    select,
    // Direct travel can bypass idle selection entirely.
    arrived(id: LocationId) {
      hasArrived = true
      activate(id, [sectionOf(id)])
    },
    opening() {
      activate('welcome', openingSections())
    },
    get retained(): readonly SectionId[] {
      return retained
    },
    advance,
    invalidate() {
      origin = undefined
    },
  }
}
