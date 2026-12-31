import { runSlices } from '@/core/loading/construction.js'
import { sharedLoad } from '@/core/loading/shared-load.js'
import type { Section } from '@/core/scenes/builder.js'

// Idle work and visits share one build. A later visit may need to
// reconfigure the same scene even when there are no downloads left.
export function lazySection<Id extends string, Year extends string, T extends object>(
  jobs: Section<Id, Year>['jobs'],
  build: () => Promise<T>,
  settings?: {
    nearby?: boolean
    // Only independent, rebuildable sections can drop the whole scene.
    dispose?(scene: T): void
    ready?(year: Year): boolean
    apply?(scene: T, year: Year, current: () => boolean): void | Promise<void>
  }
) {
  let scene: T | undefined
  let releasePending = false
  function createLoad() {
    return sharedLoad(async () => {
      const result = await build()
      scene = result
      if (releasePending) {
        // Run attached cleanup too, so construction can renew its idle budget.
        section.release!()
        throw new DOMException('Section released during construction', 'AbortError')
      }
      return result
    })
  }
  let shared = createLoad()
  function load() {
    // A new visit can claim a build that has not finished yet.
    releasePending = false
    return shared.load()
  }
  const section: Section<Id, Year> = {
    jobs: () => (scene ? [] : jobs()),
    built: () => !!scene,
    ready: (year) => !!scene && (settings?.ready?.(year) ?? true),
    async prepare(year, current = () => true) {
      const loaded = await load()
      if (scene === loaded && current()) return settings?.apply?.(loaded, year, current)
    },
  }
  const dispose = settings?.dispose
  if (dispose)
    section.release = () => {
      if (!scene) {
        releasePending = !!shared.request
        return
      }
      dispose(scene)
      scene = undefined
      shared = createLoad()
    }
  if (settings?.nearby) section.nearby = section.jobs
  return { section, load, getScene: () => scene }
}

// Hold the last frame during a layout switch. Only the current request can
// apply its layout or release the next frame.
export function layoutTransition(redraw: () => void) {
  let pending: symbol | undefined
  return {
    get pending() {
      return pending !== undefined
    },
    cancel() {
      pending = undefined
    },
    async change({
      steps,
      apply,
      prepare,
      active,
    }: {
      steps?: () => Iterator<void>
      apply(): void
      prepare(current: () => boolean): Promise<void>
      active?: () => boolean
    }) {
      const token = Symbol()
      pending = token
      const current = () => pending === token && (active?.() ?? true)
      try {
        if (steps) await runSlices(steps(), 'live', current)
        if (!current()) return
        apply()
        if (current()) await prepare(current)
      } finally {
        if (pending === token) {
          pending = undefined
          redraw()
        }
      }
    },
  }
}

export function sceneLayout<Year, Profile>(
  profile: () => Profile,
  prepare?: (year: Year) => ((profile: Profile) => Promise<void>) | undefined
) {
  type Configure = (year: Year, profile: Profile) => void
  let generation = 0
  let applied: { year: Year; profile: Profile } | undefined
  function ready(year: Year) {
    return !!applied && applied.year === year && applied.profile === profile()
  }
  function apply(configure: Configure, year: Year) {
    if (ready(year)) return
    const selected = profile()
    configure(year, selected)
    applied = { year, profile: selected }
  }
  return {
    ready,
    apply,
    refresh(configure: Configure, year: Year) {
      generation++
      apply(configure, year)
    },
    async prepare(configure: Configure, year: Year, current: () => boolean) {
      const token = ++generation
      const load = prepare?.(year)
      if (load && !ready(year)) {
        let selected: Profile
        do {
          selected = profile()
          await load(selected)
          if (token !== generation || !current()) return
        } while (selected !== profile())
      }
      if (current()) apply(configure, year)
    },
  }
}
