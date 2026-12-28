// Create one shared load per resource. The first load() starts the work. If a
// visitor enters the gallery while its artwork is preloading, both callers
// await the same promise. Later visits reuse the result without another download.
// Callers can check request without starting a load. It is undefined before
// the first load and after a failure, so the next visit can retry only the
// missing resource while keeping everything that loaded successfully.
export function sharedLoad<T>(start: () => Promise<T>) {
  let request: Promise<T> | undefined

  function load() {
    request ??= start().catch((error) => {
      request = undefined
      throw error
    })
    return request
  }

  return {
    load,
    get request() {
      return request
    },
  }
}

// Keep independent retries for each resource in a family of related files.
export function sharedByKey<K, T>(start: (key: K) => Promise<T>) {
  const loads = new Map<K, ReturnType<typeof sharedLoad<T>>>()
  return (key: K) => {
    let entry = loads.get(key)
    if (!entry) {
      entry = sharedLoad(() => start(key))
      loads.set(key, entry)
    }
    return entry.load()
  }
}

// Wait for every task, then fail with the first error. Callers that release
// a shared resource afterwards, such as decoder workers, never cut off tasks
// that are still starting or running.
// A caller can name errors that matter more, such as a shared decoder
// failing, so they are not hidden behind an unrelated failure.
export async function settleAll<T extends readonly unknown[]>(
  tasks: readonly [...{ [K in keyof T]: Promise<T[K]> }],
  prefer: (error: unknown) => boolean = () => false
): Promise<T> {
  const results = await Promise.allSettled(tasks)
  const failures = results.filter(
    (result): result is PromiseRejectedResult => result.status === 'rejected'
  )
  const failure = failures.find((result) => prefer(result.reason)) ?? failures[0]
  if (failure) throw failure.reason
  return results.map((result) => (result as PromiseFulfilledResult<unknown>).value) as unknown as T
}
