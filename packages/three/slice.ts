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

// Yield at construction boundaries when a frame's CPU allowance is spent.
// Asset tools can also build scenes outside a browser.
function nextFrame() {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
}

export function frameBudget(ms = 8, pause = nextFrame) {
  let start = performance.now()
  return async () => {
    if (typeof requestAnimationFrame !== 'function' || performance.now() - start < ms) return
    await pause()
    start = performance.now()
  }
}
