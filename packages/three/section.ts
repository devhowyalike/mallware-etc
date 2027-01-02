import type { WebGLRenderer } from 'three'
import { constructionBudget, idleConstruction } from '@/core/loading/construction.js'
import type { Section } from '@/core/scenes/builder.js'
import { lazySection } from '@/core/scenes/layout.js'
import type { Job } from '@/core/travel/agent.js'
import type { Network } from '@/core/travel/network.js'
import { type firstViewSteps, stagedView } from '@/three/gpu.js'

// A self-contained section can build from one resident job. The live visit
// promotes that build, then resumes the preview after camera placement.
export function stagedSection<Year extends string, Resources, Scene extends object>({
  network,
  job,
  renderer,
  shadows = renderer.shadowMap.enabled,
  key,
  build,
  preview,
  release,
  keepPreparedView = false,
}: {
  network: Network
  job: Job<Resources>
  renderer: Pick<WebGLRenderer, 'shadowMap'>
  shadows?: boolean
  key(year: Year): string
  build(resources: Resources, checkpoint: () => Promise<void>): Promise<Scene>
  preview(scene: Scene, year: Year): ReturnType<typeof firstViewSteps>
  release?(scene: Scene): void
  // Only for targets that the next draw recreates without preparation.
  keepPreparedView?: boolean
}) {
  const budget = constructionBudget()
  const view = stagedView(renderer, shadows)
  const { section, getScene, load } = lazySection<string, Year, Scene>(
    () => [job],
    async () => {
      const resources = await network.need(job.key, job.run)
      const scene = await network.timed(job.key, 'geometry', () =>
        build(resources, budget.checkpoint)
      )
      network.release(job.key)
      return scene
    },
    { nearby: true, ready: (year) => view.ready(key(year)) }
  )
  const construct = idleConstruction(budget, () => network.state(job.key) === 'done', load)
  section.beginDecode = budget.promote
  section.prepare = async () => {
    budget.promote()
    await load()
  }
  section.preload = (year, gpu) => {
    const scene = getScene()
    if (!scene) return construct()
    if (!gpu) return false
    const id = key(year)
    if (view.ready(id)) return false
    view.advance(id, () => preview(scene, year))
    // Lend the frame to another section while the driver links.
    return view.worked()
  }
  section.release = () => {
    if (!keepPreparedView || !view.complete) view.clear()
    const scene = getScene()
    if (scene) release?.(scene)
  }
  function prepareView(year: Year) {
    const scene = getScene()
    if (!scene) throw new Error('Prepare the section before placing its camera')
    return view.finish(key(year), () => preview(scene, year))
  }
  return { section, getScene, prepareView }
}

export type OtherYears<Scene extends object> = {
  renderer: Pick<WebGLRenderer, 'shadowMap' | 'info' | 'getContext'>
  // Defaults to the renderer's setting when the work starts.
  shadows?: boolean
  // Identifies shared assets, such as a quality level. A change starts over,
  // so return the same value each frame until the assets are replaced.
  key?(): unknown
  // Leave the visible year alone. Restore anything borrowed before yielding.
  steps(scene: Scene): ReturnType<typeof firstViewSteps>
}

// Programs and buffers outlive a visit, so one pass covers every later switch.
// Leaving pauses the pass. It is independent of the section's own preview.
export function prepareOtherYears<Id extends string, Year extends string, Scene extends object>(
  loader: { section: Section<Id, Year>; getScene(): Scene | undefined },
  options: OtherYears<Scene>
) {
  const { section } = loader
  const { renderer } = options
  type Pass = {
    assets: unknown
    programs: unknown
    view: ReturnType<typeof stagedView>
    failed?: boolean
  }
  // A disposed scene takes its paused work with it.
  const passes = new WeakMap<Scene, Pass>()
  function advance() {
    const scene = loader.getScene()
    if (!scene) return false
    const assets = options.key?.()
    // A restored context starts a new program list and has lost every upload.
    const { programs } = renderer.info
    let pass = passes.get(scene)
    if (!pass || pass.assets !== assets || pass.programs !== programs) {
      const view = stagedView(renderer, options.shadows ?? renderer.shadowMap.enabled)
      pass = { assets, programs, view }
      passes.set(scene, pass)
    }
    const { view } = pass
    const lost = () => renderer.getContext().isContextLost()
    if (pass.failed || view.complete || lost()) return false
    try {
      view.advance('years', () => options.steps(scene))
    } catch (error) {
      // The next switch draws normally. Only a new pass tries again.
      pass.failed = true
      if (!lost()) console.warn('Unable to prepare the other years', error)
      return false
    }
    // Lend the frame to another section while the driver links.
    return view.worked()
  }
  // Add to an existing hook. Going first keeps its errors out of this pass.
  const existing = section.prepareYears
  section.prepareYears = () => advance() || (existing?.call(section) ?? false)
}
