import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type LoadingManager, Texture } from 'three'
import { ktx2Batch } from '@/three'

test('a material batch keeps bytes reusable and releases workers and temporary URLs', async () => {
  const blob = new Blob(['image'])
  const seen: ArrayBuffer[] = []
  const urls: string[] = []
  let disposed = 0
  const options = {
    transcoder: { wrapper: 'script', wasm: 'wasm' },
    failed: (e: unknown) => e === 'worker',
    open: <T>(url: string, use: (url: string, bytes?: Blob) => Promise<T>) => use(url, blob),
    create(manager: LoadingManager) {
      urls.push(
        manager.resolveURL('basis_transcoder.js'),
        manager.resolveURL('basis_transcoder.wasm')
      )
      return {
        loadAsync: async () => new Texture(),
        parse(bytes: ArrayBuffer, done: (map: Texture) => void) {
          seen.push(bytes)
          done(new Texture())
        },
        dispose() {
          disposed++
        },
      }
    },
  }
  const { value, decode } = await ktx2Batch(options, ({ load }) => load('panel'))
  assert.ok(value instanceof Texture)
  await decode('print', blob)
  assert.equal(disposed, 2)
  assert.notEqual(seen[0], seen[1])
  assert.deepEqual(urls.slice(0, 2), ['script', 'wasm'])
  for (const url of urls.slice(2)) await assert.rejects(fetch(url))
})

test('a failed worker takes precedence over bad artwork and both tasks settle before cleanup', async () => {
  const log: string[] = []
  await assert.rejects(
    ktx2Batch(
      {
        transcoder: { wrapper: 'script', wasm: 'binary' },
        failed: (e) => e === 'worker',
        async open<T>(
          url: string,
          use: (url: string) => Promise<T>,
          damaged?: (error: unknown) => boolean
        ) {
          try {
            return await use(url)
          } catch (e) {
            if (damaged?.(e)) log.push(url)
            throw e
          }
        },
        create: () => ({
          async loadAsync(url: string): Promise<Texture> {
            if (url === 'late') {
              await new Promise((resolve) => setTimeout(resolve, 5))
              throw 'worker'
            }
            throw 'invalid'
          },
          parse() {
            assert.fail()
          },
          dispose() {
            log.push('disposed')
          },
        }),
      },
      ({ load }) => Promise.all([load('bad'), load('late')])
    ),
    (e) => e === 'worker'
  )
  assert.deepEqual(log, ['bad', 'disposed', 'binary', 'script'])
})
