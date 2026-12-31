import type { WebGLRenderer } from 'three'
import { constructionBudget, idleConstruction } from '@/core/loading/construction.js'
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
