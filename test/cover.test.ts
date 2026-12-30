import assert from 'node:assert/strict'
import { type TestContext, test } from 'node:test'
import { createTravelCover } from '@/core'

function loadingScreen(screen: HTMLElement, walkthrough: HTMLElement) {
  return createTravelCover(screen, walkthrough, {
    styles: {
      ride: { cover: 10, reveal: 15 },
      walk: { cover: 5, reveal: 5, frames: [{ opacity: 0 }, { opacity: 1 }], fadeWhenReady: true },
    },
  })
}

function travelScreen(t: TestContext) {
  const events: (number | string)[] = []
  const status = { textContent: '' }
  const classes = new Set<string>()
  const screen = {
    hidden: true,
    style: {},
    querySelector: (selector: string) => (selector === '.loading-phrases span' ? status : null),
    classList: {
      add: (name: string) => classes.add(name),
      toggle: (name: string, force: boolean) => (force ? classes.add(name) : classes.delete(name)),
      remove: (name: string) => classes.delete(name),
    },
    animate(frames: { opacity: number[] } | Keyframe[], duration: number) {
      assert.ok(!screen.hidden && walkthrough.inert)
      if (!Array.isArray(frames)) {
        const { opacity } = frames
        assert.equal(classes.has('revealing'), opacity[0] === 1)
        events.push(opacity.join('→'), duration)
      }
      return { currentTime: duration / 2, finished: Promise.resolve() }
    },
  }
  const walkthrough = { inert: false }
  const loading = loadingScreen(screen as unknown as HTMLElement, walkthrough as HTMLElement)
  const original = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = (callback) => {
    events.push('frame')
    callback(0)
    return 1
  }
  t.after(() => {
    if (original) globalThis.requestAnimationFrame = original
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
  })
  return { events, status, classes, screen, walkthrough, loading }
}

test('cached and prepared trips remain inert until asynchronous arrival settles', async (t) => {
  const { classes, screen, walkthrough, loading } = travelScreen(t)
  for (const fail of [true, false]) {
    const arrival = Promise.withResolvers<void>()
    const cached = loading.transition({
      kind: 'ride',
      reducedMotion: true,
      message: 'Cached',
      arrive: () => arrival.promise,
    })
    assert.equal(loading.phase, 'arriving')
    assert.ok(screen.hidden && walkthrough.inert)
    if (fail) {
      arrival.reject(new Error('arrival failed'))
      await assert.rejects(cached, /arrival failed/)
    } else {
      arrival.resolve()
      await cached
    }
    assert.equal(loading.phase, 'idle')
    assert.ok(screen.hidden && !walkthrough.inert)
  }
  for (const fail of [true, false]) {
    const transition = loading.transition({
      kind: 'walk',
      reducedMotion: false,
      message: 'Loading',
      async prepare() {
        assert.equal(loading.phase, 'covered')
      },
      async arrive() {
        await Promise.resolve()
        assert.equal(loading.phase, 'arriving')
        assert.ok(!classes.has('fade-only') && walkthrough.inert)
        if (fail) throw new Error('arrival failed')
      },
    })
    if (fail) await assert.rejects(transition, /arrival failed/)
    else await transition
    assert.equal(loading.phase, 'idle')
    assert.ok(!walkthrough.inert && !classes.has('revealing'))
  }
})

test('progress paints only the latest value and cancels a stale frame on dismissal', (t) => {
  const frames = new Map<number, FrameRequestCallback>()
  let id = 0
  const request = globalThis.requestAnimationFrame
  const cancel = globalThis.cancelAnimationFrame
  globalThis.requestAnimationFrame = (callback) => {
    frames.set(++id, callback)
    return id
  }
  globalThis.cancelAnimationFrame = (handle) => {
    frames.delete(handle)
  }
  t.after(() => {
    if (request) globalThis.requestAnimationFrame = request
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
    if (cancel) globalThis.cancelAnimationFrame = cancel
    else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')
  })
  const writes: string[] = []
  const bar = {
    hidden: true,
    style: { setProperty: (key: string, value: string) => writes.push(key + '=' + value) },
  }
  const screen = { querySelector: () => bar } as unknown as HTMLElement
  const { progress } = loadingScreen(screen, screen)
  for (let i = 0; i < 17; i++) progress(i / 20)
  assert.equal(frames.size, 1)
  assert.deepEqual(writes, [])
  const paint = frames.get(id)!
  frames.clear()
  paint(0)
  assert.equal(bar.hidden, false)
  assert.deepEqual(writes, ['--progress=0.8'])
  progress(0.8)
  assert.equal(frames.size, 0)
  progress(1)
  progress(undefined)
  assert.equal(frames.size, 0)
  assert.equal(bar.hidden, true)
  progress(0)
  frames.get(id)!(16)
  assert.deepEqual(writes, ['--progress=0.8', '--progress=0'])
})

test('covered work waits for paint, rejects overlap and restores the owner on failure', async (t) => {
  const { screen, walkthrough, events } = travelScreen(t)
  let restored = 0
  const cover = createTravelCover(screen as unknown as HTMLElement, walkthrough as HTMLElement, {
    styles: { lift: { cover: 20, reveal: 10 } },
    theme: (_name: string) => () => {
      restored++
    },
  })
  const visit = {
    kind: 'lift',
    message: 'Gallery',
    theme: 'blue',
    reducedMotion: false,
    arrive() {
      events.push('arrive')
    },
  } as const
  const pending = cover.transition({
    ...visit,
    async prepare() {
      events.push('prepare')
      throw new Error('offline')
    },
  })
  await assert.rejects(cover.transition(visit), /already/)
  await assert.rejects(pending, /offline/)
  assert.deepEqual(events, ['0→1', 20, 'frame', 'frame', 'prepare'])
  assert.equal(restored, 1)
  assert.ok(screen.hidden && !walkthrough.inert)
  await cover.transition(visit)
  assert.deepEqual(events.slice(-7), ['0→1', 20, 'arrive', 'frame', 'frame', '1→0', 10])
  assert.equal(restored, 2)
})

test('only a custom cover supplies a camera clock, including after a previous trip', async (t) => {
  const { loading } = travelScreen(t)
  for (const kind of ['walk', 'ride'] as const) {
    const trip = loading.transition({
      kind,
      message: 'Gallery',
      reducedMotion: false,
      arrive() {
        assert.equal(loading.coverProgress, 0)
      },
    })
    assert.equal(loading.coverProgress, kind === 'walk' ? 0.5 : 0)
    await trip
    assert.equal(loading.coverProgress, 0)
  }
})

test('reduced motion covers preparation without animation and waits for paint', async (t) => {
  const { loading, events, screen, walkthrough } = travelScreen(t)
  await loading.transition({
    kind: 'walk',
    message: 'Gallery',
    reducedMotion: true,
    async prepare() {
      assert.ok(!screen.hidden && walkthrough.inert)
      assert.equal(loading.phase, 'covered')
      assert.equal(loading.coverProgress, 0)
      events.push('prepare')
    },
    arrive() {
      assert.equal(loading.phase, 'arriving')
      events.push('arrive')
    },
  })
  assert.deepEqual(events, ['frame', 'frame', 'prepare', 'arrive', 'frame', 'frame'])
  assert.ok(screen.hidden && !walkthrough.inert)
})

test('a new trip cancels the opening poster and reduced motion skips it', async (t) => {
  const { screen, walkthrough } = travelScreen(t)
  for (const reducedMotion of [true, false]) {
    const events: string[] = []
    walkthrough.inert = true
    const poster = {
      remove() {
        events.push('remove')
      },
      animate() {
        events.push('animate')
        return {
          cancel() {
            events.push('cancel')
          },
        }
      },
    }
    const loading = createTravelCover(
      screen as unknown as HTMLElement,
      walkthrough as HTMLElement,
      {
        styles: { lift: { cover: 100, reveal: 150 } },
        poster: poster as unknown as HTMLElement,
        posterDuration: 50,
      }
    )
    loading.ready(reducedMotion)
    assert.equal(loading.blending, !reducedMotion)
    assert.ok(!walkthrough.inert)
    await loading.transition({
      kind: 'lift',
      message: 'Hall',
      reducedMotion,
      arrive() {
        assert.ok(!loading.blending)
      },
    })
    assert.deepEqual(events, reducedMotion ? ['remove'] : ['animate', 'cancel', 'remove'])
  }
})
