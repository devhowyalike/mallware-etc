type LoopOptions = {
  fade: number
  randomStart?: boolean
  crossfade?: number
  // Omit this to keep the loop running silently between visits.
  stopAfter?: number
  warning: string
}

// Encoding and resampling can leave a step even in a pre-crossfaded MP3.
// Fold the tail into the start once, then wrap before the original tail.
function crossfadeLoop(buffer: AudioBuffer, seconds: number) {
  const frames = Math.min(Math.round(seconds * buffer.sampleRate), Math.floor(buffer.length / 2))
  if (frames < 2) return buffer.duration
  const end = buffer.length - frames
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel)
    for (let i = 0; i < frames; i++) {
      const angle = (i / (frames - 1)) * (Math.PI / 2)
      samples[i] = samples[end + i] * Math.cos(angle) + samples[i] * Math.sin(angle)
    }
  }
  return end / buffer.sampleRate
}

export function createAudioLoop(
  ctx: BaseAudioContext,
  output: AudioNode,
  loading: Promise<AudioBuffer>,
  { fade, randomStart, crossfade, stopAfter, warning }: LoopOptions
) {
  let disposed = false
  let level = 0
  let buffer: AudioBuffer | undefined
  let loopEnd = 0
  let playing: { source: AudioBufferSourceNode; gain: GainNode } | undefined

  function update() {
    if (!buffer) return
    if (!playing) {
      if (!level && stopAfter !== undefined) return
      const source = ctx.createBufferSource()
      const gain = ctx.createGain()
      gain.gain.value = 0
      source.buffer = buffer
      source.loop = true
      source.loopEnd = loopEnd
      source.connect(gain).connect(output)
      if (randomStart) source.start(0, Math.random() * loopEnd)
      else source.start()
      playing = { source, gain }
    }
    playing.gain.gain.setTargetAtTime(level, ctx.currentTime, fade)
    if (!level && stopAfter !== undefined) {
      playing.source.stop(ctx.currentTime + stopAfter)
      playing = undefined
    }
  }

  // The listener may have moved or muted sound while the buffer was loading.
  loading
    .then((result) => {
      if (disposed) return
      loopEnd = crossfade ? crossfadeLoop(result, crossfade) : result.duration
      buffer = result
      update()
    })
    .catch((error) => console.warn(warning, error))

  function volume(target: number) {
    if (disposed) return
    if (target === level) return
    level = target
    update()
  }
  return Object.assign(volume, {
    dispose() {
      if (disposed) return
      disposed = true
      playing?.source.stop()
      playing?.gain.disconnect()
      playing = undefined
      buffer = undefined
    },
  })
}
