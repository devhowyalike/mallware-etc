import { constructionBudget, idleConstruction } from '@/core/loading/construction.js'
import type { Section } from '@/core/scenes/builder.js'
import { download, fileSource, type Network, type Open, type Run } from '@/core/travel/network.js'

type ModuleJob<M> = { key: string; run: Run<M>; skipApproach?: boolean }
type Checkpoint = () => Promise<void>

export function sceneJobs<M>(code: ModuleJob<M>, files: readonly string[]) {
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
  code: ModuleJob<M>
  files: () => readonly string[]
  name: string
  decode: (module: M, source: Open, checkpoint: Checkpoint) => Promise<R>
  build: (module: M, resources: R, checkpoint: Checkpoint) => Promise<T>
  moduleReady?: () => boolean
}) {
  const budget = constructionBudget()
  async function start() {
    const module = await network.need(code.key, code.run)
    const keys = new Set([code.key, ...files()])
    const open = fileSource(network, keys)
    const source: Open = (url, use, damaged) => {
      // A decoder may request a fallback that was never prefetched.
      if (!budget.promoted && network.state(url) !== 'done' && !url.startsWith('data:'))
        return Promise.reject(new Error('Missing idle asset'))
      return open(url, use, damaged)
    }
    return { module, keys, resources: await decode(module, source, budget.checkpoint) }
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
      section.prepare = (year, current) => {
        budget.promote()
        return prepare(year, current)
      }
      section.beginDecode = () => {
        budget.promote()
        if (built || decoding) return
        decoding = start()
        // The shared build observes the failure and owns the next retry.
        void decoding.catch(() => {})
      }
      const required = files()
      return idleConstruction(
        budget,
        () =>
          !built &&
          (network.state(code.key) === 'done' || !!moduleReady?.()) &&
          required.every((key) => network.state(key) === 'done' || key.startsWith('data:')),
        construct
      )
    },
  }
}
