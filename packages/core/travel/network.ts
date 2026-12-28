import { unmeasured, type VisitRecorder } from '@/core/scenes/timing.js'

// Network work for every section, kept apart from decoding and scene
// construction. Each file or code chunk is one keyed job. Visits start their
// jobs at once and share anything already queued, running or loaded.
// Speculative hints wait their turn, pause while a visit is in flight and
// skip Data Saver and slow connections. An approach is a strong signal and
// runs several jobs at once. Weaker hints run one or two at a time. A queued
// hint has no consumers, so withdrawing it is always safe. A running job
// finishes, because a visit may join it at any time. A joined fetch keeps
// the browser priority it started with.

export type Priority = 'visit' | 'approach' | 'likely' | 'idle'
export const rank: Record<Priority, number> = { visit: 0, approach: 1, likely: 2, idle: 3 }

export type Connection = { downlink?: number; saveData?: boolean; effectiveType?: string }
// Reload asks the browser to bypass its HTTP cache after a damaged copy.
export type Run<T> = (context: {
  priority: Priority
  reload: boolean
  timed?: VisitRecorder['timed']
}) => Promise<T>

type Job = {
  key: string
  run: Run<unknown>
  priority: Priority
  order: number
  // The priority each reason asked for. A queued job runs at the best one.
  reasons: Map<string, Exclude<Priority, 'visit'>>
  state: 'queued' | 'running' | 'done' | 'failed'
  promise?: Promise<unknown>
  value?: unknown
}

export function speculationAllowed(connection?: Connection) {
  if (connection?.saveData) return false
  return !/^(?:slow-)?2g$/.test(connection?.effectiveType ?? '')
}

export function browserConnection() {
  return (
    globalThis.navigator as
      | (Navigator & { connection?: Connection & Partial<EventTarget> })
      | undefined
  )?.connection
}

export function createNetwork({
  timings,
  limits,
  connection = browserConnection,
  onChange = () => {},
}: {
  // How many speculative jobs may run at once while one of this class waits.
  timings?: VisitRecorder
  limits?: Record<Exclude<Priority, 'visit'>, number>
  connection?: () => Connection | undefined
  onChange?: (key: string, state: 'running' | 'done' | 'failed') => void
} = {}) {
  const timed = timings?.timed ?? unmeasured
  const jobs = new Map<string, Job>()
  // Keys whose last copy failed to decode. Their next download skips the cache.
  const damaged = new Set<string>()
  let order = 0
  let speculating = 0
  let visiting = 0
  // Safari supplies no connection estimate. Use completed file transfers
  // to earn a second idle slot, ignoring tiny or near-instant responses.
  let observedFast = false

  function forgetFailures() {
    for (const job of jobs.values()) if (job.state === 'failed') jobs.delete(job.key)
  }

  // A visit retries earlier failures once, then shares any new ones until
  // the last overlapping visit ends. Speculation waits for it.
  function beginVisit() {
    if (!visiting) forgetFailures()
    visiting++
  }
  function endVisit() {
    visiting = Math.max(0, visiting - 1)
    if (visiting) return
    forgetFailures()
    pump()
  }

  function allowed(priority?: Priority) {
    const current = connection()
    if (!speculationAllowed(current)) return false
    // Chrome can classify Slow 4G as 3G. Prefer the reported speed when available.
    if (priority !== 'idle') return true
    return current?.downlink === undefined ? current?.effectiveType !== '3g' : current.downlink > 1
  }

  function start(job: Job) {
    job.state = 'running'
    const speculative = job.priority !== 'visit'
    if (speculative) speculating++
    onChange(job.key, 'running')
    const reload = damaged.has(job.key)
    const started = performance.now()
    job.promise = job.run({ priority: job.priority, reload, timed }).then(
      (value) => {
        const ms = performance.now() - started
        if (value instanceof Blob && value.size >= 32768 && ms >= 20)
          observedFast = (value.size * 8) / ms >= 5000
        if (reload) damaged.delete(job.key)
        job.state = 'done'
        job.value = value
        onChange(job.key, 'done')
        return value
      },
      (error) => {
        // During a visit, every consumer shares the failure, so a fallback
        // runs once. Otherwise forget it so the next request retries.
        if (visiting) job.state = 'failed'
        else if (jobs.get(job.key) === job) jobs.delete(job.key)
        onChange(job.key, 'failed')
        throw error
      }
    )
    void job.promise
      .catch(() => {})
      .finally(() => {
        if (speculative) speculating--
        pump()
      })
  }

  function pump() {
    if (visiting || !allowed()) return
    const link = connection()
    const fast =
      link?.effectiveType || link?.downlink !== undefined
        ? link?.effectiveType === '4g' && (link.downlink ?? 0) >= 5
        : observedFast
    const capacity = limits ?? { approach: 6, likely: 2, idle: fast ? 2 : 1 }
    for (const job of queuedJobs()) {
      if (
        job.priority === 'visit' ||
        !allowed(job.priority) ||
        speculating >= capacity[job.priority]
      )
        continue
      start(job)
    }
  }

  // Start now, or join and promote the job already known for this key.
  function need<T>(key: string, run: Run<T>): Promise<T> {
    let job = jobs.get(key)
    if (!job) {
      job = { key, run, priority: 'visit', order: order++, reasons: new Map(), state: 'queued' }
      jobs.set(key, job)
    }
    if (job.state === 'done') return Promise.resolve(job.value as T)
    if (job.state === 'failed') return job.promise as Promise<T>
    job.priority = 'visit'
    if (job.state === 'queued') start(job)
    return job.promise as Promise<T>
  }

  // Queue speculative work. A higher priority or a later need() promotes it.
  function hint<T>(key: string, run: Run<T>, priority: Exclude<Priority, 'visit'>, reason: string) {
    if (!allowed(priority)) return
    let job = jobs.get(key)
    if (!job) {
      job = { key, run, priority, order: order++, reasons: new Map(), state: 'queued' }
      jobs.set(key, job)
    }
    job.reasons.set(reason, priority)
    if (job.state === 'queued') job.priority = best(job)
    pump()
  }

  function best(job: Job): Priority {
    if (job.priority === 'visit') return 'visit'
    let result: Exclude<Priority, 'visit'> = 'idle'
    for (const priority of job.reasons.values())
      if (rank[priority] < rank[result]) result = priority
    return result
  }

  // Drop queued hints that no longer have a reason, and lower the rest to
  // the reasons that remain. Leave running work alone.
  function withdraw(reason: string) {
    for (const job of jobs.values()) {
      if (!job.reasons.delete(reason) || job.state !== 'queued' || job.priority === 'visit')
        continue
      if (job.reasons.size === 0) jobs.delete(job.key)
      else job.priority = best(job)
    }
  }

  // Release cached results once their consumer has decoded them.
  function release(key: string) {
    if (jobs.get(key)?.state === 'done') jobs.delete(key)
  }

  // Forget bytes that downloaded but could not be decoded, so a retry
  // requests them again from the server rather than the HTTP cache.
  // Running and queued work stays.
  function evict(key: string) {
    const job = jobs.get(key)
    if (job?.state !== 'done' && job?.state !== 'failed') return
    jobs.delete(key)
    damaged.add(key)
  }

  function state(key: string) {
    return jobs.get(key)?.state
  }

  function queuedJobs() {
    return [...jobs.values()]
      .filter((job) => job.state === 'queued')
      .sort((a, b) => rank[a.priority] - rank[b.priority] || a.order - b.order)
  }

  function queued() {
    return queuedJobs().map(({ key, priority }) => ({ key, priority }))
  }

  return {
    timings,
    timed,
    need,
    hint,
    withdraw,
    release,
    evict,
    state,
    queued,
    allowed,
    get visiting() {
      return visiting > 0
    },
    pump,
    beginVisit,
    endVisit,
  }
}

export type Network = ReturnType<typeof createNetwork>

// Fetch a file into memory so decoding can start later from the same bytes.
// An approach is likely to become a visit, so it keeps the default priority.
export function download(url: string): Run<Blob> {
  return ({ priority, reload, timed = unmeasured }) =>
    timed(url, 'fetch', async () => {
      const response = await fetch(url, {
        priority: priority === 'visit' || priority === 'approach' ? 'auto' : 'low',
        cache: reload ? 'reload' : 'default',
      } as RequestInit)
      if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`)
      return response.blob()
    })
}

// Decoders receive a URL and, when the file was downloaded here, its bytes.
// Parsing the bytes directly avoids reading them again through the URL.
// An error from use() means the file is damaged unless damaged() says
// otherwise, for example when use() also decodes other files.
export type Use<T> = (href: string, bytes?: Blob) => Promise<T>
export type Open = <T>(
  url: string,
  use: Use<T>,
  damaged?: (error: unknown) => boolean
) => Promise<T>
export const direct: Open = (url, use) => use(url)

// A section can keep its own files until its build succeeds, so a retry
// after a failed build or a failed sibling download reuses them. Bytes that
// fail to decode are forgotten, so the retry requests them again.
export function fileSource(network: Network, keep: ReadonlySet<string> = new Set()): Open {
  return async (url, use, damaged = () => true) => {
    if (url.startsWith('data:')) return use(url)
    const blob = await network.need(url, download(url))
    const href = URL.createObjectURL(blob)
    try {
      const result = await network.timed(url, 'decode', () => use(href, blob))
      if (!keep.has(url)) network.release(url)
      return result
    } catch (error) {
      if (damaged(error)) network.evict(url)
      throw error
    } finally {
      URL.revokeObjectURL(href)
    }
  }
}
