import assert from 'node:assert/strict'
import { type TestContext, test } from 'node:test'
import {
  BoxGeometry,
  DepthTexture,
  type Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Texture,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import {
  areaPreparation,
  firstViewSteps,
  frameBudget,
  meshUploads,
  prepareFirstView,
  prepareMeshes,
  runViewSlice,
  shadersPending,
  stagedView,
} from '@/three'

test('each traversal scans shared materials once and still uploads every mesh', () => {
  const map = new Texture()
  map.image = {}
  map.needsUpdate = true
  let reads = 0
  let current = map
  const shared = new ShaderMaterial()
  shared.uniforms = {
    picture: {
      get value() {
        reads++
        return current
      },
    },
  }
  const a = new Mesh(new BoxGeometry(), shared)
  const b = new Mesh(a.geometry, [shared, new MeshBasicMaterial({ map })])
  assert.deepEqual([...meshUploads([a, b])], [a, map, b])
  assert.equal(reads, 1)
  current = map.clone()
  current.needsUpdate = true
  assert.deepEqual([...meshUploads([a, b])], [a, current, b, map])
  assert.equal(reads, 2)
})

test('a gallery prepares shader batches, resident maps and new programs in order', () => {
  const map = new Texture({} as HTMLImageElement)
  map.needsUpdate = true
  const material = new MeshBasicMaterial({ alphaMap: map })
  const panels = Array.from({ length: 13 }, () => new Mesh(new BoxGeometry(), material))
  const calls: string[] = []
  const programs: { getUniforms(): void }[] = [{ getUniforms: () => assert.fail('old program') }]
  const renderer = {
    info: { programs },
    compile(group: Group) {
      calls.push('batch ' + group.children.length)
      programs.push({
        getUniforms() {
          calls.push('query')
        },
      })
    },
    initTexture() {
      calls.push('texture')
    },
  }
  function run(opening = false) {
    return [
      ...prepareMeshes(
        renderer as unknown as WebGLRenderer,
        new Scene(),
        new PerspectiveCamera(),
        panels,
        { opening }
      ),
    ]
  }
  assert.deepEqual(run(), [undefined, undefined, map, undefined, undefined])
  assert.deepEqual(calls, ['batch 12', 'batch 1', 'texture', 'query', 'query'])
  // An unrecognized renderer record is no reason to skip an upload.
  const properties = { get: () => ({ version: map.version }) }
  Object.assign(renderer, { properties })
  assert.deepEqual(run(true), [undefined, undefined, map])
  Object.assign(properties, { get: () => assert.fail('the renderer owns its residency check') })
  Object.assign(renderer, {
    textureReady: () => true,
    initGeometry(mesh: Mesh) {
      assert.ok(panels.includes(mesh as (typeof panels)[number]))
    },
  })
  assert.deepEqual(run(true), [undefined, undefined, ...panels])
  Object.assign(renderer, { textureReady: () => false })
  assert.deepEqual(run(true), [undefined, undefined, panels[0], map, ...panels.slice(1)])
})

test('incomplete images, depth and pass targets stay out of texture uploads', () => {
  const target = new WebGLRenderTarget()
  for (const map of [
    new Texture({ complete: false } as HTMLImageElement),
    new DepthTexture(2, 2),
    target.texture,
    new Texture(),
  ]) {
    map.needsUpdate = true
    const panel = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map }))
    assert.deepEqual([...meshUploads([panel])], [panel])
  }
})

test('optional projection restores the camera, target face and mip before each yield or failure', () => {
  const scene = new Scene()
  const panel = new Mesh(new BoxGeometry())
  panel.position.z = -4
  scene.add(panel)
  const eye = new PerspectiveCamera()
  const viewer = new PerspectiveCamera()
  const prior = new WebGLRenderTarget()
  const target = new WebGLRenderTarget()
  let active = prior
  let fail = false
  const surface = {
    camera: eye,
    getRenderTarget: () => target,
    project() {
      eye.position.x = 1
      return true
    },
  }
  const renderer = {
    info: { programs: [] },
    getRenderTarget: () => active,
    getActiveCubeFace: () => 3,
    getActiveMipmapLevel: () => 2,
    setRenderTarget(next: WebGLRenderTarget, face: number, level: number) {
      if (next === prior) assert.deepEqual([face, level], [3, 2])
      active = next
    },
    compile(group: Group, camera: PerspectiveCamera) {
      assert.equal(active, camera === eye ? target : prior)
      assert.deepEqual(group.children, [panel])
      if (fail) throw Error('compile failed')
    },
  } as unknown as WebGLRenderer
  const start = () => firstViewSteps(renderer, scene, viewer, { reflection: () => ({ surface }) })
  const steps = start()
  assert.equal(steps.next().done, false)
  assert.equal(active, prior)
  assert.equal(eye.position.x, 0)
  assert.deepEqual([...steps], [undefined])
  fail = true
  assert.throws(() => start().next(), /compile failed/)
  assert.equal(active, prior)
  assert.equal(eye.position.x, 0)
})

test('staged preparation resumes with temporary shadows and retries after failure', async () => {
  const renderer = { shadowMap: { enabled: false } } as WebGLRenderer
  const view = stagedView(renderer, true)
  let starts = 0
  function* start() {
    starts++
    assert.equal(renderer.shadowMap.enabled, true)
    yield new Texture()
    assert.equal(renderer.shadowMap.enabled, true)
    yield new Texture()
  }
  assert.ok(view.advance('gallery', start))
  assert.equal(renderer.shadowMap.enabled, false)
  assert.ok(!view.ready('gallery'))
  await view.finish('gallery', start)
  assert.ok(view.ready('gallery'))
  assert.equal(starts, 1)
  assert.throws(() =>
    view.advance('plaza', () => {
      throw Error('failed')
    })
  )
  assert.equal(renderer.shadowMap.enabled, false)
  assert.ok(!view.ready('plaza'))
  await view.finish('plaza', start)
  assert.equal(starts, 2)
  view.clear()
  assert.ok(!view.ready('plaza'))
})

test('a waiting preview cannot restart after release or replace a newer camera', async () => {
  const renderer = { shadowMap: { enabled: false } } as WebGLRenderer
  const view = stagedView(renderer, true)
  let starts = 0
  function* preview() {
    starts++
    yield new Texture()
  }
  const released = view.finish('door', preview)
  view.clear()
  await released
  assert.equal(starts, 1)
  assert.ok(!view.ready('door'))

  const old = view.finish('door', preview)
  assert.ok(view.advance('stairs', preview))
  await old
  await view.finish('stairs', preview)
  assert.equal(starts, 3)
  assert.ok(view.ready('stairs'))
  assert.ok(!view.ready('door'))
  assert.equal(renderer.shadowMap.enabled, false)
})

type FakeProgram = { id: string; ready: boolean; polls: number; queries: number }

function* take<T>(steps: Iterator<T>, count: number) {
  for (let i = 0; i < count; i++) yield steps.next().value as T
}

// Move the clock and timers together, then let the waiting visit continue.
function controlledTime(t: TestContext) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return async (ms: number) => {
    now += ms
    t.mock.timers.tick(ms)
    await new Promise((resolve) => setImmediate(resolve))
  }
}

// Each batch links one program that reports ready only when told to.
function linkingRenderer() {
  const programs: FakeProgram[] = []
  const linked: FakeProgram[] = []
  const renderer = {
    info: { programs },
    shadowMap: { enabled: false },
    compile() {
      const program = {
        id: 'program ' + linked.length,
        ready: false,
        polls: 0,
        queries: 0,
        isReady() {
          this.polls++
          return this.ready
        },
        getUniforms() {
          assert.ok(this.ready, 'querying a linking program blocks')
          this.queries++
        },
      }
      linked.push(program)
      renderer.info.programs.push(program)
    },
  }
  const panels = Array.from({ length: 24 }, () => new Mesh(new BoxGeometry()))
  const start = () =>
    prepareMeshes(
      renderer as unknown as WebGLRenderer,
      new Scene(),
      new PerspectiveCamera(),
      panels
    )
  return { renderer, linked, start }
}

test('uniform queries wait for each link and poll the driver once per interval', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { linked, start } = linkingRenderer()
  const steps = start()
  assert.deepEqual([steps.next().value, steps.next().value], [undefined, undefined])
  for (let i = 0; i < 6; i++) assert.equal(steps.next().value, shadersPending)
  assert.deepEqual(
    linked.map(({ polls }) => polls),
    [1, 1]
  )
  // A finished program does not wait for the one submitted before it.
  linked[1].ready = true
  now += 4
  assert.equal(steps.next().value, undefined)
  assert.deepEqual(
    linked.map(({ queries }) => queries),
    [0, 1]
  )
  assert.equal(steps.next().value, shadersPending)
  linked[0].ready = true
  now += 4
  assert.equal(steps.next().value, undefined)
  assert.ok(steps.next().done)
  assert.equal(linked[0].queries, 1)
})

test('a slice stops at a pending link and reports when it only waited', (t) => {
  t.mock.method(performance, 'now', () => 0)
  const { start } = linkingRenderer()
  const steps = start()
  let count = 0
  const next = () => {
    count++
    return steps.next()
  }
  assert.ok(runViewSlice(next))
  assert.equal(count, 3)
  assert.equal(runViewSlice(next), false)
  assert.equal(count, 4)
})

test('a program that never links is left to the first draw, and later batches do not wait again', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { linked, start } = linkingRenderer()
  function wait() {
    const since = now
    for (const step of start()) if (step === shadersPending) now += 4
    return now - since
  }
  assert.equal(wait(), 3000)
  assert.equal(wait(), 0)
  // One finished link restores the full wait and restarts its limit.
  const steps = start()
  steps.next()
  steps.next()
  linked[4].ready = true
  assert.equal(steps.next().value, undefined)
  assert.equal(steps.next().value, shadersPending)
  now += 2996
  assert.equal(steps.next().value, shadersPending)
  now += 4
  assert.ok(steps.next().done)
  assert.equal(linked[5].queries, 0)
})

test('released programs and a replaced context leave nothing to wait for', () => {
  const { renderer, linked, start } = linkingRenderer()
  const steps = start()
  steps.next()
  steps.next()
  // Three moves the last program into the released slot.
  const { programs } = renderer.info
  programs[0] = programs.pop()!
  linked[1].ready = true
  assert.equal(steps.next().value, undefined)
  assert.ok(steps.next().done)
  assert.deepEqual(
    linked.map(({ polls, queries }) => [polls, queries]),
    [
      [0, 0],
      [1, 1],
    ]
  )
  const lost = start()
  lost.next()
  lost.next()
  renderer.info.programs = []
  assert.ok(lost.next().done)
})

test('programs linked by a draw between steps are not queried', () => {
  const { renderer, linked, start } = linkingRenderer()
  const steps = start()
  steps.next()
  renderer.compile()
  steps.next()
  for (const program of linked) program.ready = true
  assert.deepEqual([...steps], [undefined, undefined])
  assert.deepEqual(
    linked.map(({ queries }) => queries),
    [1, 0, 1]
  )
})

test('an idle preview keeps its pending links when a visit promotes it', async (t) => {
  const advance = controlledTime(t)
  const { renderer, linked, start } = linkingRenderer()
  const view = stagedView(renderer as unknown as WebGLRenderer, true)
  assert.ok(view.advance('gallery', start))
  assert.ok(view.worked())
  assert.ok(view.advance('gallery', start))
  assert.equal(view.worked(), false)
  let arrived = false
  const visit = view.finish('gallery', start).then(() => {
    arrived = true
  })
  await advance(0)
  for (let i = 0; i < 3; i++) await advance(8)
  assert.equal(arrived, false)
  assert.equal(renderer.shadowMap.enabled, false)
  for (const program of linked) program.ready = true
  await advance(8)
  await visit
  assert.ok(view.ready('gallery'))
  assert.deepEqual(
    linked.map(({ queries }) => queries),
    [1, 1]
  )
})

test('area siblings advance past a pending link and a superseded visit stops waiting', async (t) => {
  const advance = controlledTime(t)
  const { linked, start } = linkingRenderer()
  const log: string[] = []
  function resource(id: string) {
    return {
      *prepare() {
        log.push(id)
        yield
      },
    }
  }
  const area = areaPreparation((key: string) => ({
    arrival: key === 'court' ? [{ prepare: start }, resource('sign')] : [],
    progressive: key === 'court' ? [resource('art')] : [],
    idle: key === 'court' ? [resource('optional')] : [],
  }))
  area.configure('court', 1)
  const visit = area.prepare(false)
  await advance(0)
  for (let i = 0; i < 3; i++) await advance(8)
  assert.deepEqual(log, ['sign', 'art'])
  assert.equal(area.ready(), false)
  area.configure('balcony', 1)
  await advance(8)
  await visit
  area.configure('court', 1)
  assert.ok(area.idle(false))
  assert.deepEqual(log, ['sign', 'art', 'optional'])
  assert.equal(area.idle(false), false, 'lend the frame while only links remain')
  assert.equal(area.ready(), false)
  await advance(8)
  for (const program of linked) program.ready = true
  await area.prepare(false)
  assert.ok(area.ready())
  assert.equal(linked.length, 2)
})

test('a lost context stops the wait and its replacement gets the full allowance', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { renderer, linked, start } = linkingRenderer()
  let lost = false
  Object.assign(renderer, { getContext: () => ({ isContextLost: () => lost }) })
  function wait() {
    const since = now
    for (const step of start()) if (step === shadersPending) now += 4
    return now - since
  }
  assert.equal(wait(), 3000)
  const steps = start()
  steps.next()
  steps.next()
  lost = true
  assert.ok(steps.next().done)
  assert.deepEqual(
    linked.slice(2).map(({ polls }) => polls),
    [0, 0]
  )
  lost = false
  renderer.info.programs = []
  assert.equal(wait(), 3000)
})

test('a late link restores the wait for the next batch', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { linked, start } = linkingRenderer()
  for (const step of start()) if (step === shadersPending) now += 4
  // A skipped batch must not replace the one that proves recovery.
  assert.ok(![...start()].includes(shadersPending))
  linked[0].ready = true
  assert.equal([...take(start(), 3)].at(-1), shadersPending)
})

test('a driver that never reports is tried again after the cooldown', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { start } = linkingRenderer()
  for (const step of start()) if (step === shadersPending) now += 4
  assert.ok(![...start()].includes(shadersPending))
  now += 30_000
  assert.equal([...take(start(), 3)].at(-1), shadersPending)
})

test('a readiness check that throws never fails its own or a later batch', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { linked, start } = linkingRenderer()
  for (const step of start()) if (step === shadersPending) now += 4
  const fail = () => {
    throw new Error('no longer available')
  }
  Object.assign(linked[0], { isReady: fail })
  const steps = start()
  assert.equal([...take(steps, 3)].at(-1), shadersPending)
  for (const program of linked) Object.assign(program, { isReady: fail })
  now += 4
  assert.ok(steps.next().done)
})

test('a hidden page cancels the frame it stopped waiting for', async (t) => {
  const advance = controlledTime(t)
  const callbacks: (() => void)[] = []
  const cancelled: number[] = []
  const globals = {
    requestAnimationFrame: (callback: () => void) => callbacks.push(callback),
    cancelAnimationFrame: (id: number) => cancelled.push(id),
  }
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  const checkpoint = frameBudget(8)
  void advance(8)
  const visible = checkpoint()
  callbacks[0]()
  await visible
  await advance(250)
  assert.deepEqual(cancelled, [])
  const hidden = checkpoint()
  await advance(250)
  await hidden
  assert.deepEqual(cancelled, [2])
})

test('a first view waits by timer until its programs link', async (t) => {
  const advance = controlledTime(t)
  const { renderer, linked } = linkingRenderer()
  let arrived = false
  const camera = new PerspectiveCamera()
  camera.position.z = 5
  const visit = prepareFirstView(
    renderer as unknown as WebGLRenderer,
    new Scene().add(new Mesh(new BoxGeometry())),
    camera
  ).then(() => (arrived = true))
  await advance(0)
  for (let i = 0; i < 4; i++) await advance(8)
  assert.equal(linked.length, 1)
  assert.equal(arrived, false)
  linked[0].ready = true
  await advance(8)
  await visit
  assert.equal(linked[0].queries, 1)
})

test('a covered visit finishes without animation frames and never counts its sleep', async (t) => {
  const advance = controlledTime(t)
  const frames: (() => void)[] = []
  const request = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame')
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true,
    value: (callback: () => void) => frames.push(callback),
  })
  t.after(() => {
    if (request) Object.defineProperty(globalThis, 'requestAnimationFrame', request)
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
  })
  const { linked, start } = linkingRenderer()
  const area = areaPreparation(() => ({ arrival: [{ prepare: start }] }))
  area.configure('court', 1)
  const visit = area.prepare(false)
  await advance(0)
  for (let i = 0; i < 4; i++) await advance(8)
  for (const program of linked) program.ready = true
  await advance(8)
  await visit
  assert.ok(area.ready())
  assert.equal(frames.length, 0)

  // An expensive step does ask for a frame. A hidden tab never delivers it.
  const slow = areaPreparation(() => ({
    arrival: [
      {
        *prepare() {
          void advance(20)
          yield
        },
      },
    ],
  }))
  slow.configure('court', 1)
  const hidden = slow.prepare(false)
  await advance(0)
  assert.equal(frames.length, 1)
  assert.equal(slow.ready(), false)
  await advance(250)
  await hidden
  assert.ok(slow.ready())
})

test('a temporary reflection target leaves the full mirror cold on success and failure', () => {
  const scene = new Scene()
  const panel = new Mesh(new BoxGeometry())
  panel.position.z = -4
  scene.add(panel)
  const mirror = new WebGLRenderTarget(512, 256)
  const surface = {
    camera: new PerspectiveCamera(),
    project: () => true,
    getRenderTarget: () => mirror,
  }
  for (const fail of [false, true]) {
    let releases = 0
    let active: WebGLRenderTarget | null = null
    const renderer = {
      info: { programs: [] },
      getRenderTarget: () => active,
      setRenderTarget(target: WebGLRenderTarget | null) {
        if (target) {
          assert.notEqual(target, mirror)
          assert.deepEqual([target.width, target.height], [1, 1])
          assert.equal(target.texture.type, mirror.texture.type)
          target.addEventListener('dispose', () => releases++)
        }
        active = target
      },
      compile() {
        if (fail) throw Error('failed compile')
      },
    } as unknown as WebGLRenderer
    const steps = firstViewSteps(renderer, scene, new PerspectiveCamera(), {
      reflection: () => ({ surface, transientTarget: true }),
    })
    if (fail) assert.throws(() => steps.next(), /failed compile/)
    else assert.equal(steps.next().done, false)
    assert.equal(active, null)
    assert.equal(releases, 1)
    assert.deepEqual([mirror.width, mirror.height], [512, 256])
  }
})
