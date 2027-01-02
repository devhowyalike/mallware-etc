// The travel agent coordinates visits to the sections of a place.
// The network owns downloads, Scene Builder prepares the destination and
// navigation places the visitor. The agent knows nothing about Svelte.

import type { Place } from '@/core/place.js'
import { type Section as SceneSection, sceneBuilder } from '@/core/scenes/builder.js'
import { type Origin, preparationQueue, type Routes } from '@/core/scenes/queue.js'
import type { Entry } from '@/core/scenes/timing.js'
import type { Network, Priority, Run } from '@/core/travel/network.js'

export type Job<T = unknown> = { key: string; run: Run<T>; skipApproach?: boolean }

export type TravelState<LocationId> = {
  current: LocationId
  pending: LocationId | undefined
  loading: boolean
  // Completed share of the pending visit's work, from 0 to 1.
  progress: number | undefined
  failed: LocationId | undefined
}

// Thrown when a newer visit replaced this one before it finished.
export class SupersededVisit extends Error {}

export type TravelOptions<
  LocationId extends string,
  Year extends string,
  SectionId extends string,
> = {
  network: Network
  sections: Record<SectionId, SceneSection<LocationId, Year>>
  isActive?: (destination: LocationId, year: Year) => boolean
  // Low-priority downloads may begin once the initial files are available.
  backgroundJobs?: () => Job[]
  current?: LocationId
  routes?: Routes<LocationId>
  retentionLimit?: (from: Origin<LocationId>, hasArrived: boolean) => number
}

export function createTravel<
  LocationId extends string,
  Year extends string,
  SectionId extends string,
>(place: Place<LocationId, Year, SectionId>) {
  const { locationYear, sectionOf } = place
  type Section = SceneSection<LocationId, Year>
  return function travelAgent({
    network,
    sections,
    isActive,
    backgroundJobs,
    current = place.start,
    routes,
    retentionLimit,
  }: TravelOptions<LocationId, Year, SectionId>) {
    const builder = sceneBuilder(place, sections)
    const queue =
      routes && preparationQueue(place, routes, sections, builder.preload, retentionLimit)
    const state: TravelState<LocationId> = {
      current,
      pending: undefined,
      loading: false,
      progress: undefined,
      failed: undefined,
    }
    const listeners = new Set<(state: Readonly<TravelState<LocationId>>) => void>()
    let latest = 0
    let placing = false

    function update(changes: Partial<TravelState<LocationId>>) {
      Object.assign(state, changes)
      for (const listener of listeners) listener(state)
    }

    function subscribe(listener: (state: Readonly<TravelState<LocationId>>) => void) {
      listeners.add(listener)
      listener(state)
      return () => listeners.delete(listener)
    }

    // Network visits stay open until the work settles or navigation reports
    // the outcome, whichever comes first.
    let closeVisit: (() => void) | undefined

    function jobsFor(section: Section, destination: LocationId, year: Year) {
      return [...section.jobs(), ...(section.detailJobs?.(destination, year) ?? [])]
    }

    // Share one selection between travel and stats. Only diagnostics need
    // the job keys and progress. Construction rechecks readiness after awaits.
    function selection(id: LocationId, selected: Year) {
      const { year, section, owner, configured, ready } = builder.inspect(id, selected)
      const jobs = ready ? [] : jobsFor(owner, id, year)
      function entry(): Entry {
        const keys = jobs.map((job) => job.key)
        const done = keys.filter((key) => network.state(key) === 'done').length
        let stage: Entry['stage'] = 'idle'
        if (keys.length && done === keys.length) stage = 'downloaded'
        if (configured || owner.built?.()) stage = 'built'
        if (ready && (owner.viewReady?.(id) ?? true)) stage = 'prepared'
        if (isActive?.(id, year)) stage = 'active'
        return { section, stage, jobs: keys, done }
      }
      return { year, ready, jobs, entry }
    }

    // Commit to a destination. Its downloads start now, while the travel
    // screen fades in. The returned work decodes and builds under the screen.
    function plan(destination: LocationId, selected: Year) {
      // Legacy callers may use plan() for a cached visit without reporting placement.
      placing = !!retentionLimit
      const visit = ++latest
      const { year, ready, jobs, entry } = selection(destination, selected)
      const timing = network.timings?.begin(destination, year, ready, entry)
      if (ready) {
        closeVisit?.()
        if (state.loading) update({ pending: undefined, loading: false, progress: undefined })
        return undefined
      }
      // Begin the new network visit before retiring a superseded plan, started
      // or not, so speculation never slips in between the two trips.
      network.beginVisit()
      closeVisit?.()
      let open = true
      const close = () => {
        if (open) network.endVisit()
        open = false
      }
      closeVisit = close
      let downloads = 0
      const total = jobs.length + 1
      const progress = () => {
        if (visit === latest && state.progress !== 1) update({ progress: downloads / total })
      }
      update({ pending: destination, loading: true, progress: 0, failed: undefined })
      for (const job of jobs) {
        // The preparation owns failures. A fallback can replace a failed file.
        network.need(job.key, job.run).then(
          () => {
            timing?.phase('asset')
            downloads++
            progress()
          },
          () => {}
        )
      }
      builder.begin(destination)
      return async () => {
        try {
          if (visit !== latest) throw new SupersededVisit(destination)
          await builder.prepare(destination, year, () => visit === latest)
          if (visit !== latest) throw new SupersededVisit(destination)
          update({ progress: 1 })
        } catch (error) {
          // Only the current trip reports errors. Older ones end quietly.
          if (visit !== latest)
            throw error instanceof SupersededVisit ? error : new SupersededVisit(destination)
          fail(destination)
          throw error
        } finally {
          close()
        }
      }
    }

    // Navigation calls this when the visitor is placed at the destination.
    function arrived(destination: LocationId) {
      placing = false
      queue?.arrived(destination)
      latest++
      closeVisit?.()
      update({
        current: destination,
        pending: undefined,
        loading: false,
        progress: undefined,
        failed: undefined,
      })
    }

    // Record a failed visit, including failures outside the planned work.
    // The visitor stays where they were and can retry the same destination.
    function fail(destination: LocationId) {
      // Navigation also reports transition errors after preparation rejects.
      placing = false
      if (state.failed === destination) return
      latest++
      closeVisit?.()
      update({ pending: undefined, loading: false, progress: undefined, failed: destination })
    }

    // Suggestions only schedule network work.
    function suggest(
      destination: LocationId,
      year: Year,
      priority: Exclude<Priority, 'visit'>,
      reason: string
    ) {
      for (const job of jobsFor(
        sections[sectionOf(destination)],
        destination,
        locationYear(destination, year)
      )) {
        if (priority === 'approach' && job.skipApproach) continue
        network.hint(job.key, job.run, priority, reason)
      }
    }

    // Replace the hints for one reason with a new set of destinations. When
    // the connection allows speculation again, renew every current reason.
    type Suggestion = {
      destinations: readonly LocationId[]
      year: Year
      priority: Exclude<Priority, 'visit'>
    }
    const active = new Map<string, Suggestion>()
    let allowed = network.allowed()
    let backgroundStarted = false
    let warming = false
    function refreshBackground() {
      if (!backgroundJobs || !backgroundStarted) return
      const idle = network.allowed('idle')
      if (idle === warming) return
      warming = idle
      if (!idle) return network.withdraw('background')
      for (const job of backgroundJobs()) network.hint(job.key, job.run, 'idle', 'background')
    }
    function startBackground() {
      backgroundStarted = true
      refreshBackground()
    }

    function connectionChanged() {
      queue?.invalidate()
      network.withdraw('neighbors')
      const now = network.allowed()
      if (now && !allowed) {
        for (const [reason, suggestion] of active) {
          for (const destination of suggestion.destinations)
            suggest(destination, suggestion.year, suggestion.priority, reason)
        }
      }
      allowed = now
      refreshBackground()
      network.pump()
    }

    function consider(
      reason: string,
      destinations: readonly LocationId[],
      year: Year,
      priority: Exclude<Priority, 'visit'>
    ) {
      const previous = active.get(reason)
      if (
        previous?.year === year &&
        previous.priority === priority &&
        (previous.destinations === destinations ||
          (previous.destinations.length === destinations.length &&
            destinations.every((id, i) => id === previous.destinations[i])))
      )
        return
      network.withdraw(reason)
      active.set(reason, { destinations, year, priority })
      for (const destination of destinations) suggest(destination, year, priority, reason)
    }

    // Resident work for the section on screen needs no download permission.
    function prepareYears(from: Origin<LocationId>) {
      return !network.visiting && !placing && from !== 'welcome' && builder.prepareYears(from)
    }

    function idle(year: Year, from: Origin<LocationId>) {
      if (network.visiting || placing) return false
      if (!queue || !network.allowed('idle')) return prepareYears(from)
      // Refresh the download hints even while the current section has work.
      const target = active.get('plan')?.destinations[0]
      const next = queue.select(from, year, target)
      if (next) {
        network.withdraw('neighbors')
        for (const id of next) {
          const section = sections[sectionOf(id)]
          for (const job of section.nearby?.() ?? [])
            network.hint(job.key, job.run, 'idle', 'neighbors')
        }
      }
      return prepareYears(from) || queue.advance()
    }

    // Retiring a walkthrough releases pending visits without dispatching
    // more progress events or starting queued work for its old location.
    function dispose() {
      latest++
      listeners.clear()
      for (const reason of active.keys()) network.withdraw(reason)
      active.clear()
      network.withdraw('neighbors')
      network.withdraw('background')
      closeVisit?.()
      closeVisit = undefined
      update({ pending: undefined, loading: false, progress: undefined })
    }

    return {
      dispose,
      idle,
      prepareYears,
      entry: (id: LocationId, year: Year) => selection(id, year).entry(),
      plan,
      arrived,
      opening() {
        if (!placing) queue?.opening()
      },
      get retainedSections() {
        return queue?.retained
      },
      fail,
      consider,
      startBackground,
      connectionChanged,
      subscribe,
      get state(): Readonly<TravelState<LocationId>> {
        return state
      },
    }
  }
}
