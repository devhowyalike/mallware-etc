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
