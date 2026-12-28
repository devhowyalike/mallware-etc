import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type Connection,
  createNetwork,
  fileSource,
  settleAll,
  sharedByKey,
  sharedLoad,
  speculationAllowed,
} from '@/core'

const tick = () => new Promise((resolve) => setTimeout(resolve))

test('preloads share in-flight work, retry failures and reuse the successful result', async () => {
  const first = Promise.withResolvers<string>()
  let attempts = 0
  const asset = sharedLoad(() => (++attempts === 1 ? first.promise : Promise.resolve('ready')))
  assert.equal(attempts, 0)
  const preload = asset.load()
  assert.equal(asset.load(), preload)
  assert.equal(asset.request, preload)
  first.reject(new Error('offline'))
  await assert.rejects(preload, /offline/)
  assert.equal(asset.request, undefined)
  const retry = asset.load()
  assert.equal(await retry, 'ready')
  assert.equal(asset.load(), retry)
  assert.equal(attempts, 2)
})

test('keyed loads share concurrent requests and retry only failed keys', async () => {
  const calls: string[] = []
  const load = sharedByKey(async (key: string) => {
    calls.push(key)
    if (calls.length === 2) throw new Error('offline')
    return key
  })
  const first = load('sky')
  assert.equal(load('sky'), first)
  await assert.rejects(load('brick'), /offline/)
  assert.equal(await load('brick'), 'brick')
  assert.equal(load('sky'), first)
  assert.deepEqual(calls, ['sky', 'brick', 'brick'])
})

test('speculation respects Data Saver and slow connections', () => {
  assert.ok(speculationAllowed(undefined))
  assert.ok(speculationAllowed({ effectiveType: '4g' }))
  assert.ok(speculationAllowed({ effectiveType: '3g' }))
  assert.ok(!speculationAllowed({ saveData: true, effectiveType: '4g' }))
  assert.ok(!speculationAllowed({ effectiveType: '2g' }))
  assert.ok(!speculationAllowed({ effectiveType: 'slow-2g' }))
})

test('visits start at once, share hints and promote queued work without duplicates', async () => {
  const started: string[] = []
  const gates = new Map<string, ReturnType<typeof Promise.withResolvers<string>>>()
  const job = (key: string) => () => {
    started.push(key)
    const gate = Promise.withResolvers<string>()
    gates.set(key, gate)
    return gate.promise
  }
  const network = createNetwork({
    limits: { approach: 1, likely: 1, idle: 1 },
    connection: () => undefined,
  })
  network.hint('a', job('a'), 'idle', 'idle')
  network.hint('b', job('b'), 'likely', 'plan')
  network.hint('c', job('c'), 'approach', 'doors')
  // Only one speculative job runs. The rest wait in priority order.
  assert.deepEqual(started, ['a'])
  assert.deepEqual(
    network.queued().map(({ key }) => key),
    ['c', 'b']
  )
  // A visit promotes a queued job past the limit and shares it afterwards.
  const first = network.need('b', job('b-duplicate'))
  const second = network.need('b', job('b-duplicate'))
  assert.equal(first, second)
  assert.deepEqual(started, ['a', 'b'])
  gates.get('a')!.resolve('A')
  await tick()
  // The approach outranks nothing else left, so it starts next.
  assert.deepEqual(started, ['a', 'b', 'c'])
  gates.get('b')!.resolve('B')
  assert.equal(await first, 'B')
  // Loaded results are reused until released.
  assert.equal(await network.need('b', job('b-again')), 'B')
  network.release('b')
  void network.need('b', job('b-again'))
  assert.deepEqual(started, ['a', 'b', 'c', 'b-again'])
})

test('withdrawn hints drop only queued work that no reason still wants', async () => {
  const started: string[] = []
  const network = createNetwork({
    limits: { approach: 1, likely: 1, idle: 1 },
    connection: () => undefined,
  })
  const pending = Promise.withResolvers<void>()
  const job = (key: string) => () => {
    started.push(key)
    return pending.promise
  }
  network.hint('running', job('running'), 'approach', 'doors')
  network.hint('shared', job('shared'), 'approach', 'doors')
  network.hint('shared', job('shared'), 'likely', 'plan')
  network.hint('doors-only', job('doors-only'), 'approach', 'doors')
  network.withdraw('doors')
  // The running job keeps going, because a visit may join it.
  assert.equal(network.state('running'), 'running')
  assert.equal(network.state('shared'), 'queued')
  assert.equal(network.state('doors-only'), undefined)
  network.withdraw('plan')
  assert.equal(network.state('shared'), undefined)
  pending.resolve()
  await tick()
  assert.deepEqual(started, ['running'])
})

test('Data Saver keeps hints from queueing but never blocks a visit', async () => {
  const connection: Connection = { saveData: true }
  const network = createNetwork({ connection: () => connection })
  let runs = 0
  network.hint('file', async () => runs++, 'approach', 'doors')
  assert.equal(network.state('file'), undefined)
  await network.need('file', async () => runs++)
  assert.equal(runs, 1)
})

test('failures are shared within a visit and retried by the next one', async () => {
  const network = createNetwork({ connection: () => undefined })
  let attempts = 0
  const fail = async () => {
    attempts++
    throw new Error('offline')
  }
  network.beginVisit()
  await assert.rejects(network.need('file', fail))
  await assert.rejects(network.need('file', fail))
  assert.equal(attempts, 1)
  network.endVisit()
  await assert.rejects(network.need('file', fail))
  // Outside a visit the failure is forgotten at once.
  await assert.rejects(network.need('file', fail))
  assert.equal(attempts, 3)
})

test('a queued job runs at the best priority its remaining reasons ask for', () => {
  const network = createNetwork({
    limits: { approach: 0, likely: 0, idle: 0 },
    connection: () => undefined,
  })
  const run = async () => {}
  network.hint('file', run, 'likely', 'plan')
  network.hint('file', run, 'approach', 'doors')
  assert.deepEqual(network.queued(), [{ key: 'file', priority: 'approach' }])
  network.withdraw('doors')
  assert.deepEqual(network.queued(), [{ key: 'file', priority: 'likely' }])
})

test('speculation waits while a visit is in flight', async () => {
  const network = createNetwork({ connection: () => undefined })
  const started: string[] = []
  network.beginVisit()
  network.hint('file', async () => started.push('file'), 'approach', 'doors')
  assert.deepEqual(started, [])
  network.endVisit()
  assert.deepEqual(started, ['file'])
})

test('bytes that fail to decode are requested again, and good bytes are kept', async () => {
  const original = globalThis.fetch
  const fetched: string[] = []
  globalThis.fetch = (async (url: string) => {
    fetched.push(url)
    return new Response(new Blob(['bytes']))
  }) as typeof fetch
  try {
    const network = createNetwork({ connection: () => undefined })
    const open = fileSource(network, new Set(['kept']))
    await assert.rejects(
      open('broken', async () => {
        throw new Error('corrupt')
      })
    )
    assert.equal(await open('broken', async (_, bytes) => bytes!.text()), 'bytes')
    assert.equal(await open('kept', async (_, bytes) => bytes!.text()), 'bytes')
    assert.equal(await open('kept', async (_, bytes) => bytes!.text()), 'bytes')
    assert.deepEqual(fetched, ['broken', 'broken', 'kept'])
  } finally {
    globalThis.fetch = original
  }
})

test('settleAll waits for every task before failing', async () => {
  const slow = Promise.withResolvers<string>()
  let settled = false
  const all = settleAll([Promise.reject(new Error('first')), slow.promise]).finally(() => {
    settled = true
  })
  await tick()
  assert.ok(!settled)
  slow.resolve('done')
  await assert.rejects(all, /first/)
})

test('a damaged file downloads again past the HTTP cache, and only once that way', async () => {
  const network = createNetwork({ connection: () => undefined })
  const reloads: boolean[] = []
  const run = async ({ reload }: { reload: boolean }) => {
    reloads.push(reload)
    return 'bytes'
  }
  await network.need('file', run)
  network.evict('file')
  await network.need('file', run)
  network.release('file')
  await network.need('file', run)
  assert.deepEqual(reloads, [false, true, false])
})

test('a decoder can clear its input of blame for an unrelated failure', async () => {
  const original = globalThis.fetch
  let fetches = 0
  globalThis.fetch = (async () => {
    fetches++
    return new Response(new Blob(['bytes']))
  }) as typeof fetch
  try {
    const network = createNetwork({ connection: () => undefined })
    const open = fileSource(network, new Set(['transcoder']))
    const unrelated = async () => {
      throw new Error('another file failed')
    }
    await assert.rejects(open('transcoder', unrelated, () => false))
    await open('transcoder', async () => {})
    assert.equal(fetches, 1)
  } finally {
    globalThis.fetch = original
  }
})

test('settleAll reports a preferred failure over an earlier one', async () => {
  class Shared extends Error {}
  await assert.rejects(
    settleAll(
      [Promise.reject(new Error('texture')), Promise.reject(new Shared('decoder'))],
      (error) => error instanceof Shared
    ),
    Shared
  )
})

test('only fast idle connections get a second slot and a visit still takes priority', async () => {
  const connection: Connection = { effectiveType: '4g', downlink: 10 }
  const network = createNetwork({ connection: () => connection })
  const started: string[] = []
  const releases = new Map<string, () => void>()
  const run = (key: string) => () =>
    new Promise<void>((resolve) => {
      started.push(key)
      releases.set(key, resolve)
    })
  for (const key of ['a', 'b', 'c', 'd']) network.hint(key, run(key), 'idle', key)
  assert.deepEqual(started, ['a', 'b'])
  network.withdraw('c')
  network.beginVisit()
  const joined = network.need('b', run('b'))
  const visit = network.need('foreground', run('foreground'))
  releases.get('b')!()
  releases.get('foreground')!()
  await Promise.all([joined, visit])
  await tick()
  assert.deepEqual(started, ['a', 'b', 'foreground'])
  connection.downlink = 1.5
  network.endVisit()
  assert.equal(network.state('d'), 'queued')
  connection.downlink = 10
  network.pump()
  assert.deepEqual(started, ['a', 'b', 'foreground', 'd'])
  releases.get('a')!()
  releases.get('d')!()
})

test('an unknown connection can earn a second idle slot from a real file transfer', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const network = createNetwork({ connection: () => undefined })
  const gate = Promise.withResolvers<Blob>()
  const started: string[] = []
  for (const key of ['a', 'b', 'c', 'd'])
    network.hint(
      key,
      () => {
        started.push(key)
        return key === 'a' ? gate.promise : new Promise<Blob>(() => {})
      },
      'idle',
      'neighbors'
    )
  assert.deepEqual(started, ['a'])
  now = 100
  gate.resolve(new Blob([new Uint8Array(100000)]))
  await tick()
  assert.deepEqual(started, ['a', 'b', 'c'])
})
