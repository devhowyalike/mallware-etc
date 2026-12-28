import { Texture } from 'three'

// The area and entrance iterators yield one upload or shader batch per step.
// A single texture can already exceed the time allowance.
export function runViewSlice(next: () => IteratorResult<unknown> | undefined) {
  const deadline = performance.now() + 2
  for (let i = 0; i < 6; i++) {
    const step = next()
    if (!step || step.done) return i > 0
    if (step.value instanceof Texture || performance.now() >= deadline) break
  }
  return true
}

export { frameBudget } from '@/core/loading/construction.js'
