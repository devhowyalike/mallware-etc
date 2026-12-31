// Yield at construction boundaries when a frame's CPU allowance is spent.
// Asset tools can also build scenes outside a browser.
// Browsers stop animation frames in hidden tabs, so a timer keeps a visit moving.
const frameTimeout = 250
function nextFrame() {
  return new Promise<void>((resolve) => {
    let frame: number | undefined
    const timer = setTimeout(() => {
      if (frame !== undefined) globalThis.cancelAnimationFrame?.(frame)
      resolve()
    }, frameTimeout)
    frame = requestAnimationFrame(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

export function frameBudget(ms = 8, pause = nextFrame) {
  return sleepingBudget(ms, pause).checkpoint
}

// Also wait for something other than CPU time, however little has been spent.
// Time asleep never counts against the allowance.
export function sleepingBudget(ms = 8, pause = nextFrame) {
  let start = performance.now()
  async function sleep(wait: () => Promise<void>) {
    await wait()
    start = performance.now()
  }
  async function checkpoint() {
    if (typeof requestAnimationFrame !== 'function' || performance.now() - start < ms) return
    await sleep(pause)
  }
  return { checkpoint, sleep }
}

// A chain of prioritized scheduler continuations can delay the next animation
// callback. Leave room for input and paint during a live change.
function yieldToTimer() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0))
}

function yieldDuringTravel() {
  const { scheduler } = globalThis as { scheduler?: { yield?: () => Promise<void> } }
  return scheduler?.yield?.() ?? yieldToTimer()
}

export async function runSlices(
  steps: Iterator<void>,
  mode: 'travel' | 'live',
  current?: () => boolean
) {
  const checkpoint = frameBudget(8, mode === 'live' ? yieldToTimer : yieldDuringTravel)
  while ((!current || current()) && !steps.next().done) await checkpoint()
}

// Park construction at its existing checkpoints until the next eligible
// idle frame. A visit releases the continuation even if idle work stops.
export function constructionBudget() {
  let resume: (() => void) | undefined
  let travel: ReturnType<typeof frameBudget> | undefined
  let draining: ReturnType<typeof frameBudget> | undefined
  const idle = frameBudget(
    2,
    () =>
      new Promise<void>((resolve) => {
        resume = resolve
      })
  )
  function advance() {
    const next = resume
    resume = undefined
    next?.()
    return !!next
  }
  return {
    get promoted() {
      return !!travel
    },
    checkpoint: () => (travel ?? draining ?? idle)(),
    // When the queue stops offering frames, finish resident work without
    // granting the network permissions of a live visit.
    drain() {
      draining ??= frameBudget(2, yieldToTimer)
      advance()
    },
    advance,
    promote() {
      travel ??= frameBudget()
      advance()
    },
  }
}
// Optional work only consumes resident files. Share the promise and the
// parked continuation with an immediate visit, including a visit that
// starts while a previous section is still building.
export function idleConstruction(
  budget: ReturnType<typeof constructionBudget>,
  resident: () => boolean,
  build: () => Promise<unknown>
) {
  let attempted = false
  return () => {
    if (budget.promoted) return false
    if (budget.advance()) return true
    if (attempted || !resident()) return false
    attempted = true
    void build().catch(() => {
      // sharedLoad clears the failure. Retry on an explicit visit only.
    })
    return true
  }
}
