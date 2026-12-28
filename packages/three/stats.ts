import type { WebGLRenderer } from 'three'
import {
  type FrameDisplay as Display,
  type FrameLog,
  ProgramStats,
  refreshInterval,
  summarizeFrames as summarize,
} from '@/core/diagnostics.js'
import { storedPreference } from '@/core/preferences.js'
import type { VisitRecorder, VisitTiming } from '@/core/scenes/timing.js'
import type { Arrival } from '@/core/spatial/coordinates.js'

export type StatsReadouts = {
  panel: HTMLElement
  timing: HTMLElement
  preparation: HTMLElement
  details: HTMLElement
  programs: HTMLElement
  recording: HTMLElement
  graph: HTMLCanvasElement
  visible: boolean
  close?(): void
}

type Recording<Player extends Arrival, Year extends string> = {
  log: FrameLog<Player, Year>
  input(): string
  stop(): void
  snapshot(): { player: Player; year: Year; level: string }
}

// Replacing identical text still replaces the DOM text node.
function setLine(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text
}

function download(log: { csv(): string }) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([log.csv()], { type: 'text/csv' }))
  link.download = 'walkthrough-performance.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}

export function rendererStats<Player extends Arrival, Year extends string>(
  renderer: Pick<WebGLRenderer, 'domElement' | 'info'>,
  overlay: StatsReadouts,
  {
    timings,
    record,
  }: {
    timings?: VisitRecorder
    record?: () => Recording<Player, Year>
  } = {}
) {
  const { info, domElement: canvas } = renderer
  const initialReset = info.autoReset
  const listeners = new AbortController()
  const { signal } = listeners
  const { panel, timing, details, programs, graph, recording } = overlay
  const ctx = graph.getContext('2d')!
  const recordHint = recording.textContent
  if (!record) recording.hidden = true
  let trace: Recording<Player, Year> | undefined
  let display: Display
  let previous:
    | { player: Player; year: Year; level: string; display: Display; input: string }
    | undefined
  let started = 0,
    ended = 0,
    interval = 0
  function resize() {
    display = {
      width: innerWidth,
      height: innerHeight,
      density: devicePixelRatio,
      renderWidth: canvas.width,
      renderHeight: canvas.height,
    }
  }

  const savedVisibility = storedPreference(panel.id)
  const override = new URLSearchParams(location.search).get('stats')
  overlay.visible = (override ?? savedVisibility.read()) !== '0'
  let last = 0,
    painted = 0,
    idle = false
  let calls = 0,
    triangles = 0
  const intervals: number[] = [],
    frames: number[] = []
  let shaders: ProgramStats
  function reset() {
    shaders = new ProgramStats(info.programs)
    programs.textContent = ''
    interval = started = ended = 0
    last = painted = calls = triangles = 0
    intervals.length = frames.length = 0
    idle = false
    // Count all passes together, including shadows and nested mirror renders.
    info.autoReset = !overlay.visible
    info.reset()
    overlay.close?.()
    panel.hidden = !overlay.visible || document.hidden
    timing.textContent = 'Waiting for frames…'
    details.textContent = ''
    ctx.clearRect(0, 0, graph.width, graph.height)
  }
  reset()
  function setVisibility(visible: boolean) {
    overlay.visible = visible
    reset()
    savedVisibility.write(visible ? '1' : '0')
    // The explicit choice should survive a reload of a stats preview link.
    const url = new URL(location.href)
    if (url.searchParams.has('stats')) {
      url.searchParams.delete('stats')
      history.replaceState(history.state, '', url)
    }
  }
  document.addEventListener('visibilitychange', reset, { signal })
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if (record && event.shiftKey && event.code === 'KeyR') {
        if (event.repeat || (!overlay.visible && !trace)) return
        event.preventDefault()
        if (trace) {
          trace.stop()
          previous = undefined
          download(trace.log)
          trace = undefined
        } else {
          started = ended = 0
          trace = record()
        }
        recording.style.color = trace ? '#ffab93' : ''
        recording.textContent = trace ? '● REC · Shift+R to save' : recordHint
        return
      }
      if (event.key !== 'F3' || event.shiftKey) return
      event.preventDefault()
      if (event.repeat) return
      setVisibility(!overlay.visible)
    },
    { signal }
  )

  let displayed: VisitTiming | undefined
  // Read the previous frame before starting any work for the next one.
  function sample(now: number) {
    if (panel.hidden) return
    const log = trace?.log
    const start = log ? performance.now() : 0
    const ms = now - last
    const drew = info.render.calls > 0
    const names: string[] | undefined = log ? [] : undefined
    if (shaders.sample(info.programs, now, drew && last ? ms : 0, names)) idle = false
    if (!drew && names?.length) log?.event(start, 'programs-idle', ...names)
    if (drew) {
      calls = info.render.calls
      triangles = info.render.triangles
      info.reset()
      idle = false
    }
    if (last && ms > 0) {
      intervals.push(ms)
      if (intervals.length > 180) intervals.shift()
      if (drew) {
        if (log && ended && previous)
          log.append(
            now,
            ms,
            previous.player,
            previous,
            previous.level,
            calls,
            triangles,
            shaders,
            interval,
            started,
            ended,
            previous.display,
            previous.input,
            names
          )
        frames.push(ms)
        if (frames.length > 96) frames.shift()
      }
    }
    started = start
    last = now
    const visit = timings?.visit
    if (visit && visit !== displayed) {
      const summary = visit.summary()
      if (summary) {
        displayed = visit
        overlay.preparation.textContent = summary
      }
    }
    if (idle || now - painted < 250 || !intervals.length) return
    painted = now
    interval = refreshInterval(intervals)
    const color = (ms: number) =>
      ms >= 2.5 * interval ? '#ff8879' : ms >= 1.5 * interval ? '#ffd17e' : '#84e2bd'
    ctx.clearRect(0, 0, graph.width, graph.height)
    if (frames.length) {
      const { fps, average, dropped, percent } = summarize(frames, interval)
      timing.style.color = color(average)
      setLine(
        timing,
        `${fps.toFixed(1)} FPS   ${average.toFixed(1)} ms\nEst. drops ${dropped} (${percent.toFixed(1)}%)`
      )
      frames.forEach((duration, i) => {
        ctx.fillStyle = color(duration)
        ctx.fillRect(graph.width - 2 * (frames.length - i), 32, 2, (-8 * duration) / interval)
      })
      if (!drew) frames.length = 0
    } else {
      timing.style.color = ''
      setLine(timing, 'Idle')
      idle = true
    }
    const { added, spike } = shaders.recent(interval)
    programs.style.color = spike ? color(spike) : ''
    setLine(
      programs,
      `Programs    ${shaders.total}\nNew (2s)    +${added}` +
        (spike ? ` · ${Math.round(spike)} ms` : '')
    )
    setLine(
      details,
      [
        `Draw calls  ${calls || '—'}`,
        `Triangles   ${calls ? triangles.toLocaleString('en-US') : '—'}`,
      ].join('\n')
    )
  }

  function finish() {
    if (!trace || panel.hidden) return
    ended = performance.now()
    // Events between callbacks can change the year and teleport the player
    // before sample() receives the interval for this draw.
    const input = trace.input()
    if (info.render.calls) {
      const { player, year, level } = trace.snapshot()
      previous = { player: { ...player }, year, level, display, input }
    } else previous = undefined
  }
  resize()
  return {
    sample,
    finish,
    resize,
    setVisibility,
    dispose() {
      listeners.abort()
      trace?.stop()
      trace = undefined
      info.autoReset = initialReset
      info.reset()
    },
  }
}
