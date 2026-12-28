type IdleKey = string | number | boolean

// The owner calls this once per idle frame. Each job submits one bounded
// slice synchronously. Returning false leaves the frame for another job.
export type IdleJob<Context> = {
  id: string
  priority: number
  eligible?: (context: Context) => boolean
  // A keyed job runs once per distinct key. Omit for recurring work.
  key?: (context: Context) => IdleKey
  run: (context: Context) => boolean
}

export function idleScheduler<Context>(jobs: readonly IdleJob<Context>[]) {
  // Resolve duplicates once. Higher priorities win, with registration order
  // breaking ties. Completion belongs to this scheduler's lifetime.
  const ids = new Set<string>()
  const queue = [...jobs]
    .sort((a, b) => b.priority - a.priority)
    .flatMap((job) => {
      if (ids.has(job.id)) return []
      ids.add(job.id)
      return [{ job, done: job.key && new Set<IdleKey>() }]
    })

  return (context: Context) => {
    for (const { job, done } of queue) {
      if (job.eligible && !job.eligible(context)) continue
      const key = job.key?.(context)
      if (key !== undefined && done?.has(key)) continue
      if (!job.run(context)) continue
      if (key !== undefined) done?.add(key)
      return true
    }
    return false
  }
}

// During the inert reveal a slice may only touch cached buffers. Spend the
// remaining allowance on the next slice, without extending the transition.
// Once the controls are live, return to one slice per still frame.
export function runIdleFrame<T>(tick: (context: T) => boolean, context: T, revealing: boolean) {
  if (!revealing) return void tick(context)
  const deadline = performance.now() + 3
  for (let i = 0; i < 16 && performance.now() < deadline; i++) {
    if (!tick(context)) break
  }
}
