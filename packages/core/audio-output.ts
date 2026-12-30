// Create and resume synchronously inside user activation. A pending resume
// never owns state, so late completion cannot override a newer mute.
export function createAudioOutput({
  level,
  fade,
  create = () => new AudioContext(),
}: {
  level: number
  fade: number
  create?: () => AudioContext
}) {
  let ctx: AudioContext
  let master: GainNode
  let unwatch: (() => void) | undefined
  let disposed = false
  let requested = false
  let enabled = false
  let report: ((waiting: boolean) => void) | undefined
  function sync() {
    enabled = requested && ctx.state === 'running'
    report?.(requested && !enabled)
  }
  function resume() {
    void ctx.resume().catch(() => {})
    sync()
  }
  function setEnabled(on: boolean, notify: (waiting: boolean) => void) {
    if (disposed) throw new Error('Audio output disposed')
    if (!ctx) {
      ctx = create()
      master = ctx.createGain()
      master.connect(ctx.destination)
      master.gain.value = 0
      ctx.onstatechange = sync
    }
    requested = on
    report = notify
    master.gain.setTargetAtTime(on ? level : 0, ctx.currentTime, fade)
    if (on) resume()
    else sync()
  }
  function initialized<T>(node: T | undefined) {
    if (!node || disposed)
      throw new Error('Audio output unavailable before setEnabled or after dispose')
    return node
  }
  function watchUnlock(target: Window, ignore?: (event: Event) => boolean) {
    if (disposed) throw new Error('Audio output disposed')
    unwatch?.()
    function retry(event: Event) {
      if (requested && !enabled && event.isTrusted && !ignore?.(event)) resume()
    }
    target.addEventListener('keydown', retry, true)
    target.addEventListener('click', retry, true)
    function stop() {
      target.removeEventListener('keydown', retry, true)
      target.removeEventListener('click', retry, true)
      if (unwatch === stop) unwatch = undefined
    }
    unwatch = stop
    return stop
  }
  return {
    setEnabled,
    watchUnlock,
    get enabled() {
      return enabled
    },
    /** Available after the first setEnabled call and before disposal. */
    get ctx() {
      return initialized(ctx)
    },
    /** Available after the first setEnabled call and before disposal. */
    get master() {
      return initialized(master)
    },
    dispose() {
      if (disposed) return
      disposed = true
      unwatch?.()
      unwatch = undefined
      requested = enabled = false
      report = undefined
      if (!ctx) return
      ctx.onstatechange = null
      master.disconnect()
      return ctx.close()
    },
  }
}
