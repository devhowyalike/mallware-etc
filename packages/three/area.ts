import type { Mesh, Texture } from 'three'
import { frameBudget, runViewSlice } from '@/three/slice.js'

type Steps = Iterator<Mesh | Texture | undefined, void>

export type AreaResource = {
  prepare: () => Steps
  // Resource owners share the request with direct visits and visible loads.
  load?: () => Promise<void>
  ready?: () => boolean
}

export type AreaPlan = {
  arrival: Pick<AreaResource, 'prepare'>[]
  progressive?: AreaResource[]
  idle?: AreaResource[]
}

type State = 'waiting' | 'loading' | 'ready' | 'failed' | Steps
type Task = { resource: AreaResource; state: State }

function tasks(resources: AreaResource[] = []): Task[] {
  return resources.map((resource) => ({ resource, state: 'waiting' }))
}

function schedule(plan: AreaPlan) {
  return {
    arrival: tasks(plan.arrival),
    progressive: tasks(plan.progressive),
    idle: tasks(plan.idle),
  }
}

async function load(task: Task, request: () => Promise<void>) {
  const { resource } = task
  task.state = 'loading'
  try {
    await request()
    task.state = resource.ready && !resource.ready() ? 'failed' : 'ready'
  } catch (error) {
    task.state = 'failed'
    console.warn('Unable to prepare optional area detail', error)
  }
}

function start(queue: Task[], download: boolean, retry = false) {
  for (const task of queue) {
    if (retry && task.state === 'failed') task.state = 'waiting'
    if (task.state !== 'waiting') continue
    const { ready, load: request } = task.resource
    if (ready ? ready() : !request) task.state = 'ready'
    else if (download && request) void load(task, request)
  }
}

function advance(queue: Task[]) {
  for (let i = 0; i < queue.length; i++) {
    const task = queue[i]
    try {
      if (typeof task.state === 'string' && task.state !== 'ready') continue
      // A borrowed resource may become unavailable between steps.
      if (!task.resource.load && task.resource.ready && !task.resource.ready()) continue
      if (task.state === 'ready') task.state = task.resource.prepare()
      const next = task.state.next()
      if (!next.done) return next
      // Completed tasks never retry. Keep waiting and failed siblings in order.
      queue.splice(i--, 1)
    } catch (error) {
      task.state = 'failed'
      console.warn('Unable to prepare area buffers', error)
    }
  }
}

// Keep paused iterators by layout. Asset replacement discards all of them.
// A generation also distinguishes A -> B -> A during a single frame yield.
export function areaPreparation<Key, Assets>(plan: (key: Key) => AreaPlan) {
  const layouts = new Map<Key, ReturnType<typeof schedule>>()
  let assets: Assets
  let current: ReturnType<typeof schedule>
  let foreground: symbol | undefined

  function configure(key: Key, profile: Assets) {
    foreground = undefined
    if (profile !== assets) layouts.clear()
    assets = profile
    current = layouts.get(key) ?? schedule(plan(key))
    layouts.set(key, current)
  }

  function begin(download: boolean) {
    start(current.progressive, download)
  }

  function idle(download: boolean, arrivalOnly = false) {
    if (
      foreground ||
      (!current.arrival.length &&
        (arrivalOnly || !(current.progressive.length || current.idle.length)))
    )
      return false
    start(current.arrival, false)
    if (!arrivalOnly) {
      begin(download)
      start(current.idle, download)
    }
    return runViewSlice(
      () =>
        advance(current.arrival) ??
        (arrivalOnly ? undefined : (advance(current.progressive) ?? advance(current.idle)))
    )
  }

  // Travel already awaited destination dependencies. Submit resident detail
  // while covered, but never wait here for an optional network response.
  async function prepare(download: boolean, active = () => true) {
    const token = Symbol()
    foreground = token
    try {
      start(current.arrival, false, true)
      start(current.progressive, download, true)
      for (const task of current.idle) if (task.state === 'failed') task.state = 'waiting'
      const checkpoint = frameBudget(6)
      while (
        token === foreground &&
        active() &&
        (advance(current.arrival) || advance(current.progressive))
      )
        await checkpoint()
    } finally {
      if (foreground === token) foreground = undefined
    }
  }

  return { configure, begin, idle, prepare, ready: () => current?.arrival.length === 0 }
}
