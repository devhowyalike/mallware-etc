import { LoadingManager, type Texture } from 'three'
import { settleAll } from '@/core/loading/shared-load.js'
import { direct, type Open, type Use } from '@/core/travel/network.js'

type Loader<T> = {
  loadAsync(url: string): Promise<T>
  parse(bytes: ArrayBuffer, resolve: (texture: T) => void, reject: (error: unknown) => void): void
  dispose(): void
}

function decoder<T>(loader: Loader<T>): Use<T> {
  return async (href, bytes) => {
    if (!bytes) return loader.loadAsync(href)
    // Parsing transfers the buffer to a worker. Keep the Blob intact for retries.
    const buffer = await bytes.arrayBuffer()
    return new Promise<T>((resolve, reject) => loader.parse(buffer, resolve, reject))
  }
}

export type TextureBatch<T> = {
  load(url: string): Promise<T>
  load<R>(url: string, validate: (texture: T) => R): Promise<R>
  all: typeof settleAll
}

export function ktx2Batch<T extends Texture, R>(
  {
    transcoder,
    create,
    failed,
    open = direct,
  }: {
    transcoder: { wrapper: string; wasm: string }
    create: (manager: LoadingManager) => Loader<T>
    failed: (error: unknown) => boolean
    open?: Open
  },
  build: (batch: TextureBatch<T>) => Promise<R>
) {
  function loader(wrapper: string, wasm: string) {
    return create(
      new LoadingManager().setURLModifier((url) =>
        url === 'basis_transcoder.js' ? wrapper : url === 'basis_transcoder.wasm' ? wasm : url
      )
    )
  }
  function later(script?: Blob, binary?: Blob): Use<T> {
    return async (href, bytes) => {
      const urls: string[] = []
      function resolve(blob: Blob | undefined, fallback: string) {
        if (!blob) return fallback
        const url = URL.createObjectURL(blob)
        urls.push(url)
        return url
      }
      try {
        const worker = loader(resolve(script, transcoder.wrapper), resolve(binary, transcoder.wasm))
        try {
          return await decoder(worker)(href, bytes)
        } finally {
          worker.dispose()
        }
      } finally {
        for (const url of urls) URL.revokeObjectURL(url)
      }
    }
  }
  return open(
    transcoder.wrapper,
    (wrapper, script) =>
      open(
        transcoder.wasm,
        async (wasm, binary) => {
          const worker = loader(wrapper, wasm)
          const decode = decoder(worker)
          const pending: Promise<unknown>[] = []
          function load(url: string): Promise<T>
          function load<V>(url: string, validate: (texture: T) => V): Promise<V>
          function load<V>(url: string, validate?: (texture: T) => V) {
            const task = open(
              url,
              async (href, bytes) => {
                const texture = await decode(href, bytes)
                return validate ? validate(texture) : texture
              },
              (error) => !failed(error)
            )
            pending.push(task)
            return task
          }
          const batch: TextureBatch<T> = { load, all: (tasks) => settleAll(tasks, failed) }
          try {
            const value = await build(batch)
            return { value, decode: later(script, binary) }
          } catch (error) {
            const results = await Promise.allSettled(pending)
            for (const result of results)
              if (result.status === 'rejected' && failed(result.reason)) throw result.reason
            throw error
          } finally {
            await Promise.allSettled(pending)
            worker.dispose()
          }
        },
        failed
      ),
    failed
  )
}
