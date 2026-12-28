import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAudioLoop } from '@/core'

function setup(stopAfter?: number) {
  const starts: number[][] = []
  const stops: number[] = []
  const fades: number[][] = []
  const ctx = {
    currentTime: 2,
    createBufferSource: () => ({
      connect: (gain: GainNode) => gain,
      start: (...args: number[]) => starts.push(args),
      stop: (time: number) => stops.push(time),
    }),
    createGain: () => ({
      connect() {},
      gain: { setTargetAtTime: (...args: number[]) => fades.push(args) },
    }),
  }
  const loaded = Promise.resolve({ duration: 10 } as AudioBuffer)
  const volume = createAudioLoop(ctx as unknown as BaseAudioContext, {} as AudioNode, loaded, {
    fade: 0.12,
    stopAfter,
    warning: 'Failed to load test loop',
  })
  return { loaded, volume, starts, stops, fades }
}

test('leaving before a loop is ready delays playback until the next visit', async () => {
  const { loaded, volume, starts, stops, fades } = setup(0.8)
  volume(1)
  volume(0)
  await loaded
  assert.equal(starts.length, 0)
  volume(0.5)
  volume(0.5)
  volume(0)
  volume(1)
  assert.deepEqual(starts, [[], []])
  assert.deepEqual(stops, [2.8])
  assert.deepEqual(fades, [
    [0.5, 2, 0.12],
    [0, 2, 0.12],
    [1, 2, 0.12],
  ])
})

test('continuous loops use the latest pending volume and keep playing through mute', async () => {
  const { loaded, volume, starts, stops, fades } = setup()
  volume(0.5)
  volume(0)
  await loaded
  assert.equal(starts.length, 1)
  volume(0.7)
  volume(0)
  volume(0.7)
  assert.equal(starts.length, 1)
  assert.equal(stops.length, 0)
  assert.deepEqual(
    fades.map(([target]) => target),
    [0, 0.7, 0, 0.7]
  )
})

test('ambience wraps into the overlapping tail on both channels', async () => {
  const channels = [
    Float32Array.of(0, 0, 1, 2, 3, 4, 5, 6),
    Float32Array.of(6, 5, 4, 3, 2, 1, 0, 0),
  ]
  const loaded = Promise.resolve({
    length: 8,
    sampleRate: 30,
    duration: 8 / 30,
    numberOfChannels: channels.length,
    getChannelData: (channel: number) => channels[channel],
  } as AudioBuffer)
  const source = {
    loopEnd: 0,
    connect: (gain: GainNode) => gain,
    start() {},
  }
  const ctx = {
    createBufferSource: () => source,
    createGain: () => ({ connect() {}, gain: { setTargetAtTime() {} } }),
  }
  createAudioLoop(ctx as unknown as BaseAudioContext, {} as AudioNode, loaded, {
    fade: 0.24,
    crossfade: 0.1,
    warning: 'Failed to load ambience',
  })
  await loaded
  assert.equal(source.loopEnd, 5 / 30)
  assert.deepEqual(channels[0].slice(0, 5), Float32Array.of(4, 5 * Math.SQRT1_2, 1, 2, 3))
  assert.deepEqual(channels[1].slice(0, 5), Float32Array.of(1, 5 * Math.SQRT1_2, 4, 3, 2))
})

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
