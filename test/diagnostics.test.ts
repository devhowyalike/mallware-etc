import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FrameLog, ProgramStats, refreshInterval, summarizeFrames } from '@/core'
import { assetName } from '@/three'

test('estimate missed refreshes at different display rates despite occasional timing spikes', () => {
  for (const hz of [60, 90, 120, 144]) {
    const ms = 1000 / hz
    const frames = [ms, ms * 2, ms * 4, ms]
    const interval = refreshInterval([0.1, ...Array(12).fill(ms), ...frames])
    assert.ok(Math.abs(interval - ms) < 1e-10)
    const result = summarizeFrames(frames, interval)
    assert.equal(result.dropped, 4)
    assert.equal(result.percent, 50)
    assert.ok(Math.abs(result.average - 2 * ms) < 0.001)
    assert.ok(Math.abs(result.fps - hz / 2) < 0.001)
  }
})

test('small timing fluctuations do not count as dropped frames', () => {
  const frames = [16.6, 16.7, 16.7, 16.6, 16.7, 16.7]
  const result = summarizeFrames(frames, refreshInterval(frames))
  assert.equal(result.dropped, 0)
  assert.equal(result.fps, 60)
})

test('repeated timing jitter keeps a 60 Hz baseline through late and early callbacks', () => {
  const sample = [16, 20, 14, 17, 17, 16, 20, 13, 18, 17, 16, 23, 10, 17, 16, 17, 21, 12, 17, 17]
  const frames = Array.from({ length: 9 }, () => sample).flat()
  const interval = refreshInterval(frames)
  assert.equal(interval, 1000 / 60)
  assert.equal(summarizeFrames(frames.slice(-96), interval).dropped, 0)
  assert.equal(summarizeFrames([24, 9, 33, 50], interval).dropped, 3)
})

test('callbacks that catch up on the next refresh do not inflate estimated drops', () => {
  const frames = [25, 8, 27, 9, 25, 7, 29, 5, 25, 8, 25, 8, 26, 7]
  const interval = 1000 / 60
  const result = summarizeFrames(frames, interval)
  assert.equal(result.dropped, 0)
  assert.equal(result.average, 234 / frames.length)
  assert.equal(summarizeFrames([45, 5], interval).dropped, 1)
  assert.equal(summarizeFrames([29, 17], interval).dropped, 1)
  assert.equal(summarizeFrames([29], interval).dropped, 1)
  assert.equal(summarizeFrames([14.5, 2.5], interval / 2).dropped, 0)
})

test('program counts catch replacements without retaining disposed or previously cached programs', () => {
  const a = {},
    b = {},
    c = {}
  const stats = new ProgramStats([a, b])
  assert.equal(stats.sample([b, a], 10, 120), false)
  assert.equal(stats.sample([b, c], 20, 16), true)
  assert.equal(stats.total, 2)
  assert.equal(stats.sample([c], 30, 120), true)
  assert.equal(stats.total, 1)
  assert.deepEqual(stats.recent(16), { added: 1, spike: 0 })
  assert.deepEqual(new ProgramStats([c]).recent(16), { added: 0, spike: 0 })
})

test('only highlight slow frames with new programs and expire events while idle', () => {
  const stats = new ProgramStats(null)
  const programs = [{}, {}]
  stats.sample(programs, 100, 24)
  assert.deepEqual(stats.recent(16), { added: 2, spike: 24 })
  assert.deepEqual(stats.recent(20), { added: 2, spike: 0 })
  programs.push({})
  stats.sample(programs, 500, 0)
  assert.equal(stats.sample(programs, 2000, 200), false)
  assert.deepEqual(stats.recent(16), { added: 3, spike: 24 })
  assert.equal(stats.sample(programs, 2100, 0), true)
  assert.deepEqual(stats.recent(16), { added: 1, spike: 0 })
  assert.equal(stats.sample(programs, 2500, 0), true)
  assert.deepEqual(stats.recent(16), { added: 0, spike: 0 })
})

test('walkthrough CSV pairs a program change with the frame, view and quality that produced it', () => {
  const stats = new ProgramStats([])
  const log = new FrameLog(100, 'WebKit "test"', (player, year) => ({
    name: player.x === 1 ? 'Studio' : 'Hall, east',
    year,
  }))
  const display = { width: 1280, height: 720, density: 2, renderWidth: 2112, renderHeight: 1188 }
  const player = { x: 1, y: 1.6, z: 12, yaw: -1, pitch: 0 }
  const mode = { year: '2000' }
  const programs = [{ id: 7, type: 'ShaderMaterial', name: 'Room' }]
  const names: string[] = []
  stats.sample(programs, 150, 50, names)
  log.event(105, 'year-request', '2000', '1900')
  log.event(102, 'asset-end', 'file"test.png')
  log.append(
    150,
    50,
    player,
    mode,
    'high',
    52,
    800,
    stats,
    0,
    100,
    103,
    display,
    'ArrowLeft',
    names
  )
  player.x = 3
  mode.year = '1900'
  stats.sample(programs, 167, 17)
  log.append(167, 17, player, mode, 'balanced', 41, 600, stats, 1000 / 60, 150, 151.5, {
    ...display,
    renderWidth: 1728,
    renderHeight: 972,
  })
  const [header, first, second] = log.csv().trim().split('\n')
  assert.equal(header.split(',').length, first.split(',').length)
  assert.equal(
    first,
    '50,50.00,Studio,2000,1.00,1.60,12.00,-1.000,0.000,high,52,800,1,1,,0.00,3.00,1280,720,2,2112,1188,"WebKit ""test""","ArrowLeft","7:ShaderMaterial:Room","2.00 asset-end file""test.png"'
  )
  assert.match(
    second,
    /^67,17.00,"Hall, east",1900,3.00,.*balanced,41,600,1,0,60\.00,50\.00,51\.50,1280,720,2,1728,972,/
  )
  assert.ok(header.endsWith('user_agent,active_input,new_program_names,events'))
  assert.ok(second.endsWith(',"","","5.00 year-request 2000 1900"'))
})

test('asset names omit private paths and query strings', () => {
  assert.equal(assetName('https://example.org/art.png?token=private'), 'art.png')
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
  // Same batch counts and programs on the next paint need no DOM mutations.
  Object.freeze(overlay.details)
  Object.freeze(overlay.programs)
  info.render = { calls: 6, triangles: 39 }
  stats.sample(560)
  stats.dispose()
  host.dispatchEvent(Object.assign(new Event('keydown'), { key: 'F3' }))
  assert.equal(overlay.visible, true)
  assert.equal(info.autoReset, true)
})
