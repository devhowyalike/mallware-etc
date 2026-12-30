// One lifetime per announcement. Pauses retain the unread portion without polling.
export function createAnnouncementTimer(duration: number, expire: () => void) {
  let remaining = duration
  let started = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let finished = false

  function pause() {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    remaining -= performance.now() - started
  }

  function resume() {
    if (finished || timer !== undefined) return
    started = performance.now()
    timer = setTimeout(
      () => {
        timer = undefined
        finished = true
        expire()
      },
      Math.max(0, remaining)
    )
  }

  return { pause, resume }
}
