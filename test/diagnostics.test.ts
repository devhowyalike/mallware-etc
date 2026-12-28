import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAudioLoop, FrameLog, ProgramStats, summarizeFrames } from '@/core'
import { assetName } from '@/three'

test('a disposed loop ignores late downloads', async () => {
  let started = false
  const volume = createAudioLoop(
    {
      createBufferSource() {
        started = true
      },
    } as unknown as BaseAudioContext,
    {} as AudioNode,
    Promise.resolve({ duration: 5 } as AudioBuffer),
    { fade: 1, warning: 'loop' }
  )
  volume(1)
  volume.dispose()
  await Promise.resolve()
  assert.ok(!started)
})
test('frame records quote labels and omit private asset paths', () => {
  const log = new FrameLog(0, 'agent', () => ({ name: 'Hall, east', year: 'spring' }))
  const shaders = new ProgramStats([])
  shaders.sample([{}], 20, 20)
  log.append(
    20,
    20,
    { x: 0, y: 1, z: 2, yaw: 0, pitch: 0 },
    { year: 'spring' },
    'high',
    4,
    8,
    shaders,
    10,
    0,
    20,
    { width: 10, height: 10, renderWidth: 10, renderHeight: 10, density: 1 }
  )
  assert.match(log.csv(), /"Hall, east",spring/)
  assert.equal(assetName('https://example.org/art.png?token=private'), 'art.png')
  assert.equal(summarizeFrames([20], 10).dropped, 1)
})

test('renderer stats aggregate passes and restore the host reset mode', async (t) => {
  const { rendererStats } = await import('@/three')
  const host = new EventTarget()
  const globals = {
    window: host,
    document: new EventTarget(),
    location: new URL('https://example.org/'),
    innerWidth: 640,
    innerHeight: 480,
    devicePixelRatio: 1,
  }
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  const info = {
    autoReset: true,
    programs: [],
    render: { calls: 0, triangles: 0 },
    reset() {
      this.render.calls = this.render.triangles = 0
    },
  }
  const line = () => ({ textContent: '', style: {} }) as HTMLElement
  const overlay = {
    panel: line(),
    timing: line(),
    details: line(),
    programs: line(),
    preparation: line(),
    recording: line(),
    visible: false,
    graph: {
      getContext: () => ({ clearRect() {}, fillRect() {} }),
    } as unknown as HTMLCanvasElement,
  }
  const stats = rendererStats(
    { info, domElement: {} } as unknown as Parameters<typeof rendererStats>[0],
    overlay
  )
  assert.equal(info.autoReset, false)
  stats.sample(280)
  info.render = { calls: 6, triangles: 39 }
  stats.sample(296)
  assert.match(overlay.details.textContent!, /Draw calls +6\nTriangles +39/)
  assert.equal(info.render.calls, 0)
  assert.equal(overlay.recording.hidden, true)
  stats.dispose()
  host.dispatchEvent(Object.assign(new Event('keydown'), { key: 'F3' }))
  assert.equal(overlay.visible, true)
  assert.equal(info.autoReset, true)
})
