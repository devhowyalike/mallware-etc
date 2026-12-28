import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AdaptiveQuality, drawingRatio } from '@/three'

const levels = ['draft', 'standard', 'fine'] as const

function frames(quality: AdaptiveQuality<string>, count: number, ms: number) {
  let switches = 0
  for (let i = 0; i < count; i++) if (quality.sample(ms, true)) switches++
  return switches
}

test('automatic resolution drops one step after sustained slow movement, keeping textures stable', () => {
  const quality = new AdaptiveQuality(levels, 'auto', 'fine')
  assert.equal(frames(quality, 50, 40), 0)
  assert.equal(quality.sample(40, true), true)
  assert.equal(quality.level, 'standard')
  assert.equal(frames(quality, 200, 40), 1)
  assert.equal(quality.level, 'draft')
  assert.equal(quality.assets, 'fine')
})

test('pauses and long gaps reset the slow streak and exclude idle time', () => {
  const quality = new AdaptiveQuality(levels, 'auto', 'fine')
  assert.equal(frames(quality, 50, 40), 0)
  assert.equal(quality.sample(40, false), false)
  assert.equal(quality.sample(200, true), false)
  assert.equal(frames(quality, 49, 40), 0)
  assert.equal(quality.level, 'fine')
  assert.equal(quality.sample(40, true), true)
  assert.equal(quality.level, 'standard')
  assert.equal(frames(quality, 25, 40), 0)
  assert.equal(quality.sample(1000, true), false)
  assert.equal(frames(quality, 49, 40), 0)
  assert.equal(quality.sample(40, true), true)
  assert.equal(quality.level, 'draft')
  assert.equal(quality.assets, 'fine')
})

test('headroom must persist, and an idle or interrupted sample cannot promote the level', () => {
  const quality = new AdaptiveQuality(levels, 'auto', 'draft')
  // At 16 ms per frame, 63 consecutive intervals fill one sample window.
  assert.equal(frames(quality, 4 * 63, 16), 0)
  quality.sample(16, false)
  assert.equal(frames(quality, 4 * 63, 16), 0)
  assert.equal(quality.sample(1000, true), false)
  assert.equal(frames(quality, 4 * 63, 16), 0)
  assert.equal(frames(quality, 63, 16), 1)
  assert.equal(quality.level, 'standard')
  assert.equal(frames(quality, 80, 25), 0)
  assert.equal(frames(quality, 9 * 63, 16), 0)
  assert.equal(frames(quality, 63, 16), 1)
  assert.equal(quality.level, 'fine')
  assert.equal(quality.assets, 'draft')
})

test('manual modes stay fixed, and returning to Auto restores device defaults', () => {
  const quality = new AdaptiveQuality(levels, 'auto', 'draft')
  quality.select('standard')
  assert.equal(frames(quality, 1000, 16), 0)
  assert.equal(frames(quality, 100, 50), 0)
  assert.equal(quality.assets, 'standard')
  quality.select('auto')
  assert.equal(quality.level, 'draft')
  assert.equal(quality.assets, 'draft')
})

test('a second renderer can set its own density limit and ordered quality levels', () => {
  const quality = new AdaptiveQuality(['basic', 'sharp'] as const, 'auto', 'sharp')
  assert.equal(drawingRatio(2, 390, 844, 3), 2)
  assert.equal(drawingRatio(2, 800, 600, 2, 480000), 1)
  assert.equal(frames(quality, 52, 40), 1)
  assert.equal(quality.level, 'basic')
  assert.equal(quality.assets, 'sharp')
  quality.select('basic')
  assert.equal(quality.assets, 'basic')
  void (() => {
    // @ts-expect-error Quality names belong to the supplied profiles.
    quality.select('balanced')
  })
})
