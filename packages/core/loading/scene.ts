import { constructionBudget, idleConstruction } from '@/core/loading/construction.js'
import type { Section } from '@/core/scenes/builder.js'
import type { Job } from '@/core/travel/agent.js'
import { download, fileSource, type Network, type Open } from '@/core/travel/network.js'

type Checkpoint = () => Promise<void>

class MissingIdleAsset extends Error {
  constructor(cause?: unknown) {
    super('Missing idle asset', { cause })
  }
}

export function sceneJobs<M>(code: Job<M>, files: readonly string[]) {
  return [code, ...files.map((url) => ({ key: url, run: download(url) }))]
}

// Pair with lazySection so travel and idle work use its single shared build.
// A visit may start decoding before placement or skip that phase entirely.
export function sceneConstruction<M, R, T>({
  network,
  code,
  files,
  name,
  decode,
  build,
  moduleReady,
}: {
  network: Network
  code: Job<M>
  files: () => readonly string[]
  name: string
  decode: (module: M, source: Open, checkpoint: Checkpoint) => Promise<R>
  build: (module: M, resources: R, checkpoint: Checkpoint) => Promise<T>
  moduleReady?: () => boolean
}) {
  let budget = constructionBudget()
  async function start() {
    const module = await network.need(code.key, code.run)
    const keys = new Set([code.key, ...files()])
    const open = fileSource(network, keys)
    let missing = false
    const source: Open = (url, use, damaged) => {
      // A decoder may request a fallback that was never prefetched.
      if (!budget.promoted && network.state(url) !== 'done' && !url.startsWith('data:')) {
        missing = true
        return Promise.reject(new MissingIdleAsset())
      }
      return open(url, use, damaged)
    }
    try {
      return { module, keys, resources: await decode(module, source, budget.checkpoint) }
    } catch (cause) {
      // A decoder may report the original error instead of the missing fallback.
      if (missing && !(cause instanceof MissingIdleAsset)) throw new MissingIdleAsset(cause)
      throw cause
    }
  }
  let decoding: ReturnType<typeof start> | undefined
  let built = false
  return {
    async build() {
      try {
        decoding ??= start()
        const { module, keys, resources } = await decoding
        await budget.checkpoint()
        const result = await network.timed(name, 'geometry', () =>
          build(module, resources, budget.checkpoint)
        )
        built = true
        for (const key of keys) network.release(key)
        return result
      } finally {
        decoding = undefined
      }
    },
    attach<I extends string, Y extends string>(
      section: Section<I, Y>,
      construct: () => Promise<unknown>
    ) {
      const prepare = section.prepare
      section.prepare = async (year, current) => {
        budget.promote()
        try {
          await prepare(year, current)
        } catch (error) {
          // Only a visit that joined an idle failure needs another attempt.
          // The section shares this retry and the promoted source can fetch.
          if (!(error instanceof MissingIdleAsset) || (current && !current())) throw error
          await prepare(year, current)
        }
      }
      section.beginDecode = () => {
        budget.promote()
        if (built || decoding) return
        decoding = start()
        // The shared build observes the failure and owns the next retry.
        void decoding.catch(() => {})
      }
      function idleBuild() {
        const required = files()
        return idleConstruction(
          budget,
          () =>
            !built &&
            (network.state(code.key) === 'done' || !!moduleReady?.()) &&
            required.every((key) => network.state(key) === 'done' || key.startsWith('data:')),
          construct
        )
      }
      let idle = idleBuild()
      const release = section.release
      if (!release) return idle
      section.release = () => {
        release()
        if (!built && decoding) budget.drain()
        // A section can also release just its preview and keep the scene.
        if (!built || section.built?.() !== false) return
        built = false
        budget = constructionBudget()
        idle = idleBuild()
      }
      return () => idle()
    },
  }
}
