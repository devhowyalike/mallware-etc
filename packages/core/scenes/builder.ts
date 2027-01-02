import type { Place } from '@/core/place.js'
import type { Job } from '@/core/travel/agent.js'

export type Section<LocationId extends string, Year extends string> = {
  jobs(): Job[]
  backgroundJobs?(): Job[]
  detailJobs?(destination: LocationId, year: Year): Job[]
  extra?: Detail<LocationId, Year>
  opening?: boolean
  built?(): boolean
  viewReady?(destination: LocationId): boolean
  nearby?(): Job[]
  // Release only resources owned by this section.
  release?(): void
  beginDecode?(): void
  // Take one idle slice. Only the first layout may configure the hidden scene.
  // Opt in only if preload cannot recreate anything freed by release.
  preloadWhileReleased?: boolean
  preload?(year: Year, gpu: boolean): boolean
  // Take one idle slice while the visitor is here, for the years not on screen.
  // Return false when finished or waiting so a neighbor can use the frame.
  // The hook owns its retries. It is called again after an error.
  prepareYears?(): boolean
  prepare(year: Year, current?: () => boolean): Promise<void>
  ready(year: Year): boolean
}

export type Detail<LocationId, Year> = (
  destination: LocationId,
  year: Year
) => (() => Promise<void>) | undefined
type Request<Year> = { years: readonly Year[] | 'all'; selected?: Year; gpu?: boolean }

export function sceneBuilder<
  LocationId extends string,
  Year extends string,
  SectionId extends string,
>(
  place: Place<LocationId, Year, SectionId>,
  sections: Record<SectionId, Section<LocationId, Year>>
) {
  const { sectionOf, locations, locationYear } = place
  // Revisit the owner's unfinished work each idle frame. A new request replaces
  // priorities immediately, without leaving a chain of optional promises.
  function preload(id: LocationId, request: Request<Year>) {
    const section = sections[sectionOf(id)]
    if (!section.preload) return false
    try {
      return advance(section.preload, id, request)
    } catch (error) {
      // A failed optional slice must never stop the animation loop. Leave
      // further work in this section to its normal, retryable visit path.
      delete section.preload
      console.warn('Unable to prepare a hidden scene', error)
      return false
    }
  }

  // The section may be frozen or share its hook, so leave it in place.
  const warned = new WeakMap<object, unknown>()
  function prepareYears(id: LocationId) {
    const section = sections[sectionOf(id)]
    try {
      return section.prepareYears?.() ?? false
    } catch (error) {
      const hook = section.prepareYears
      if (warned.get(section) !== hook) console.warn('Unable to prepare the other years', error)
      warned.set(section, hook)
      return false
    }
  }

  function advance(
    slice: NonNullable<Section<LocationId, Year>['preload']>,
    id: LocationId,
    { years, selected, gpu = false }: Request<Year>
  ) {
    const available = locations[id].years
    const requested = years === 'all' ? [selected ?? available[0], ...available] : years
    if (requested.length === 1) return slice(locationYear(id, requested[0]), gpu)
    const seen = new Set<Year>()
    for (const preferred of requested) {
      const year = locationYear(id, preferred)
      if (seen.has(year)) continue
      seen.add(year)
      if (slice(year, gpu && seen.size === 1)) return true
    }
    return false
  }

  function inspect(id: LocationId, selected: Year) {
    const year = locationYear(id, selected)
    const section = sectionOf(id)
    const owner = sections[section]
    const detail = owner.extra?.(id, year)
    const configured = owner.ready(year)
    return { year, section, owner, configured, ready: configured && !detail }
  }

  async function prepare(id: LocationId, selected: Year, current = () => true) {
    const year = locationYear(id, selected)
    const section = sections[sectionOf(id)]
    if (!section.ready(year)) await section.prepare(year, current)
    // The owner may only know which details are resident after construction.
    if (current()) await section.extra?.(id, year)?.()
  }

  return {
    preload,
    prepareYears,
    inspect,
    prepare,
    begin: (id: LocationId) => sections[sectionOf(id)].beginDecode?.(),
  }
}
