import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAudioOutput } from '@/core'

test('output retries trusted gestures, ignores late activation after mute and releases listeners', async () => {
  let attempts = 0
  const gain = { gain: { value: 1, setTargetAtTime() {} }, connect() {}, disconnect() {} }
  const ctx = {
    state: 'suspended',
    createGain: () => gain,
    onstatechange: () => {},
    resume() {
      attempts++
      return Promise.reject(new Error('blocked'))
    },
    close() {},
  }
  const output = createAudioOutput({
    level: 0.3,
    fade: 0.1,
    create: () => ctx as unknown as AudioContext,
  })
  const states: boolean[] = []
  const notify = (waiting: boolean) => states.push(waiting)
  const listeners = new Map<string, (e: Event) => void>()
  const target = {
    addEventListener: (key: string, fn: (e: Event) => void) => listeners.set(key, fn),
    removeEventListener: (key: string) => listeners.delete(key),
  }
  assert.equal(output.enabled, false)
  assert.throws(() => output.ctx, /unavailable/)
  assert.throws(() => output.master, /unavailable/)
  output.setEnabled(true, notify)
  assert.equal(output.ctx, ctx)
  assert.equal(output.master, gain)
  assert.deepEqual(states, [true])
  const toggle = { isTrusted: true } as Event
  output.watchUnlock(target as unknown as Window, (event) => event === toggle)
  listeners.get('click')!(toggle)
  listeners.get('click')!({ isTrusted: false } as Event)
  assert.equal(attempts, 1)
  listeners.get('keydown')!({ isTrusted: true } as Event)
  assert.equal(attempts, 2)
  output.setEnabled(false, notify)
  ctx.state = 'running'
  ctx.onstatechange()
  assert.equal(output.enabled, false)
  output.setEnabled(true, notify)
  assert.equal(output.enabled, true)
  assert.equal(states.at(-1), false)
  await output.dispose()
  assert.equal(listeners.size, 0)
  assert.equal(ctx.onstatechange, null)
  assert.throws(() => output.ctx, /unavailable/)
  assert.throws(() => output.master, /unavailable/)
})
