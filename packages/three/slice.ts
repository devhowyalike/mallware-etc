import { type Mesh, Texture } from 'three'

// Yielded while the driver is still linking. Nothing else in the iterator can
// run yet, so return to it on a later frame instead of advancing it again.
export const shadersPending: unique symbol = Symbol('shaders pending')

export type PreparationStep = Mesh | Texture | typeof shadersPending | undefined

// A timer also resolves without animation frames, such as in a hidden tab.
export function waitForShaders() {
  return new Promise<void>((resolve) => setTimeout(resolve, 8))
}

// The area and entrance iterators yield one upload or shader batch per step.
// A single texture can already exceed the time allowance. Returns false when
// there was nothing to submit, including while every step waits for the driver.
export function runViewSlice(next: () => IteratorResult<unknown> | undefined) {
  const deadline = performance.now() + 2
  for (let i = 0; i < 6; i++) {
    const step = next()
    if (!step || step.done || step.value === shadersPending) return i > 0
    if (step.value instanceof Texture || performance.now() >= deadline) break
  }
  return true
}

export { frameBudget, sleepingBudget } from '@/core/loading/construction.js'
