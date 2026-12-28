import type { Place } from '@/core/place.js'
import type { Section } from '@/core/scenes/builder.js'

export type Origin<LocationId> = LocationId | 'welcome'
export type Routes<LocationId extends string> = Record<Origin<LocationId>, readonly LocationId[]>

// Most recent visit first. Speculative work gets space without counting as a visit.
export function retainSections<Id>(
  previous: readonly Id[],
  active: readonly Id[],
  nearby: readonly Id[],
  release: (id: Id) => void
) {
  const keep = new Set([...active, ...nearby])
  for (const id of previous) {
    if (keep.size < 3) keep.add(id)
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
  preload: (id: LocationId, request: { years: readonly Year[]; gpu: boolean }) => boolean
) {
  const { sectionOf } = place
  let origin: Origin<LocationId> | undefined
  let preferred: LocationId | undefined
  let year: Year | undefined
  let queue: LocationId[] = []
  let request: { years: readonly Year[]; gpu: boolean }
  let retained: SectionId[] = []
  const release = (id: SectionId) => sections[id].release?.()

  function select(from: Origin<LocationId>, selected: Year, target?: LocationId) {
    if (origin === from && year === selected && preferred === target) return
    origin = from
    year = selected
    request = { years: [year], gpu: true }
    preferred = target
    const active =
      from === 'welcome'
        ? (Object.keys(sections) as SectionId[]).filter((id) => sections[id].opening)
        : [sectionOf(from)]
    const nearby: SectionId[] = []
    queue = []
    for (const id of target ? [target, ...routes[from]] : routes[from]) {
      const section = sectionOf(id)
      if (active.includes(section) || nearby.includes(section)) continue
      nearby.push(section)
      queue.push(id)
      if (queue.length === 2) break
    }
    retained = retainSections(retained, active, nearby, release)
    return queue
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
      retained = retainSections(retained, [sectionOf(id)], [], release)
      origin = undefined
    },
    advance,
    invalidate() {
      origin = undefined
    },
  }
}
