import type { Arrival } from '@/core/spatial/coordinates.js'
// A late callback can be followed by a short one (e.g. 23 ms then 10 ms).
// Average across three refreshes to absorb that jitter, then take the median
// so isolated stalls don't set the baseline. Include idle callbacks too.
export function refreshInterval(intervals: number[]) {
  const samples = intervals.length < 3 ? intervals.slice() : []
  for (let i = 2; i < intervals.length; i++) {
    samples.push((intervals[i - 2] + intervals[i - 1] + intervals[i]) / 3)
  }
  samples.sort((a, b) => a - b)
  return samples[Math.floor((samples.length - 1) / 2)]
}

export function summarizeFrames(frames: number[], interval: number) {
  let elapsed = 0,
    dropped = 0
  for (let i = 0; i < frames.length; i++) {
    const ms = frames[i]
    elapsed += ms
    // A late callback can borrow most of the next interval. Count both
    // together when the next callback is early, preserving any net stall.
    const next = frames[i + 1]
    if (ms >= 1.5 * interval && next < 0.75 * interval) {
      dropped += Math.max(0, Math.round((ms + next) / interval) - 2)
    } else {
      dropped += Math.max(0, Math.round(ms / interval) - 1)
    }
  }
  return {
    fps: (1000 * frames.length) / elapsed,
    average: elapsed / frames.length,
    dropped,
    percent: (100 * dropped) / (frames.length + dropped),
  }
}

// Count newly observed programs even when a disposal keeps the cache size
// unchanged. Weak references let Three.js release unused programs normally.
export class ProgramStats {
  private readonly seen: WeakSet<object>
  private readonly events: { time: number; count: number; duration: number }[] = []
  total: number
  added = 0

  constructor(programs: object[] | null) {
    this.seen = new WeakSet(programs)
    this.total = programs?.length ?? 0
  }

  sample(programs: object[] | null, now: number, duration: number, names?: string[]) {
    const total = programs?.length ?? 0
    let added = 0
    if (programs) {
      for (const program of programs) {
        if (this.seen.has(program)) continue
        this.seen.add(program)
        names?.push(programName(program))
        added++
      }
    }
    this.added = added
    let changed = total !== this.total || added > 0
    this.total = total
    if (added) this.events.push({ time: now, count: added, duration })
    while (this.events.length && now - this.events[0].time >= 2000) {
      this.events.shift()
      changed = true
    }
    return changed
  }

  recent(interval: number) {
    let added = 0,
      slowest = 0
    for (const event of this.events) {
      added += event.count
      slowest = Math.max(slowest, event.duration)
    }
    return { added, spike: slowest >= 1.5 * interval ? slowest : 0 }
  }
}

export type FrameDisplay = {
  width: number
  height: number
  density: number
  renderWidth: number
  renderHeight: number
}

type Sample = {
  now: number
  ms: number
  location: string
  year: string
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  level: string
  calls: number
  triangles: number
  total: number
  added: number
  interval: number
  started: number
  ended: number
  display: FrameDisplay
  input: string
  names: string[]
}

export class FrameLog<Player extends Arrival, Year extends string> {
  private rows: Sample[] = []
  private events: { time: number; details: string[] }[] = []

  event(time: number, ...details: string[]) {
    this.events.push({ time, details })
  }

  constructor(
    private start: number,
    private agent: string,
    private describe: (player: Player, year: Year) => { name: string; year: string }
  ) {}

  append(
    now: number,
    ms: number,
    player: Player,
    mode: { year: Year },
    level: string,
    calls: number,
    triangles: number,
    shaders: ProgramStats,
    interval: number,
    started: number,
    ended: number,
    display: FrameDisplay,
    input = '',
    names: string[] = []
  ) {
    const { x, y, z, yaw, pitch } = player
    const { name: location, year } = this.describe(player, mode.year)
    this.rows.push({
      now,
      ms,
      location,
      year,
      x,
      y,
      z,
      yaw,
      pitch,
      level,
      calls,
      triangles,
      total: shaders.total,
      added: shaders.added,
      interval,
      started,
      ended,
      display,
      input,
      names,
    })
  }

  // Format and escape only when saving, outside the animation loop.
  csv() {
    const quote = (value: string) => `"${value.replaceAll('"', '""')}"`
    const field = (value: string) => (/[,\r\n"]/.test(value) ? quote(value) : value)
    const agent = quote(this.agent)
    this.events.sort((a, b) => a.time - b.time)
    let index = 0
    const lines = [
      'elapsed_ms,frame_ms,area,year,x,y,z,yaw,pitch,quality,draw_calls,triangles,programs,new_programs,' +
        'estimated_callback_hz,callback_start_ms,callback_end_ms,viewport_width,viewport_height,device_pixel_ratio,render_width,render_height,user_agent,active_input,new_program_names,events',
    ]
    for (const r of this.rows) {
      const d = r.display
      const events = []
      while (
        index < this.events.length &&
        (this.events[index].time <= r.ended || r === this.rows.at(-1))
      ) {
        const { time, details } = this.events[index++]
        events.push(`${(time - this.start).toFixed(2)} ${details.filter(Boolean).join(' ')}`)
      }
      lines.push(
        [
          Math.round(r.now - this.start),
          r.ms.toFixed(2),
          field(r.location),
          field(r.year),
          r.x.toFixed(2),
          r.y.toFixed(2),
          r.z.toFixed(2),
          r.yaw.toFixed(3),
          r.pitch.toFixed(3),
          field(r.level),
          r.calls,
          r.triangles,
          r.total,
          r.added,
          r.interval ? (1000 / r.interval).toFixed(2) : '',
          (r.started - this.start).toFixed(2),
          (r.ended - this.start).toFixed(2),
          d.width,
          d.height,
          d.density,
          d.renderWidth,
          d.renderHeight,
          agent,
          quote(r.input),
          quote(r.names.join(' | ')),
          quote(events.join(' | ')),
        ].join(',')
      )
    }
    return `${lines.join('\n')}\n`
  }
}

type Program = { id?: number; type?: string; name?: string }

export function programName(program: Program) {
  return [program.id, program.type, program.name]
    .filter((v) => v !== undefined && v !== '')
    .join(':')
}
