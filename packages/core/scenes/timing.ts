type Work = 'images' | 'fetch' | 'decode' | 'geometry'
export type Entry = {
  section: string
  stage: 'idle' | 'downloaded' | 'built' | 'prepared' | 'active'
  jobs: string[]
  done: number
}
type Span = [number, number]

// Parallel files overlap. Count each millisecond once within a category.
function elapsed(spans: Span[], cover: number, end: number) {
  let total = 0
  let cursor = cover
  for (const [start, finish] of spans.sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, Math.min(finish, end) - Math.max(cursor, start))
    cursor = Math.max(cursor, finish)
  }
  return Math.round(total)
}

// Stats builds retain only the latest visit. Durations overlap, particularly
// file requests and decoding. Driver calls measure CPU time, not GPU execution.
export class VisitTiming {
  private cover?: number
  private lastAsset?: number
  private built?: number
  private shader = 0
  private texture = 0
  private buffer = 0
  private spans: Record<Work, Span[]> = { images: [], fetch: [], decode: [], geometry: [] }
  private draw?: number
  private end?: number
  constructor(
    readonly id: string,
    readonly year: string,
    readonly cached: boolean,
    private readonly entry?: Entry
  ) {}

  phase = (phase: 'covered' | 'built' | 'reveal' | 'asset' | 'instant') => {
    const now = performance.now()
    if (phase === 'instant') this.cover = this.end = now
    if (phase === 'covered') this.cover = now
    if (phase === 'asset') this.lastAsset = now
    if (phase === 'built') this.built = now
    if (phase === 'reveal') this.end = now
  }

  interval(key: string, kind: Work, start: number) {
    if (this.end !== undefined || !(this.entry?.section === key || this.entry?.jobs.includes(key)))
      return
    this.spans[kind].push([start, performance.now()])
  }

  start() {
    if (this.cover !== undefined && this.end === undefined) return performance.now()
  }
  record(kind: 'shader' | 'texture' | 'buffer' | 'draw', start?: number) {
    if (start === undefined) return
    const duration = performance.now() - start
    if (kind === 'draw') this.draw ??= duration
    else this[kind] += duration
  }

  summary() {
    const { cover, end } = this
    if (cover === undefined || end === undefined) return ''
    const wait = (until = 0) => Math.round(Math.max(0, Math.min(end, until) - cover))
    const entry = this.entry
    const total = entry?.jobs.length ?? 0
    const status = entry ? ['At entry    ' + entry.stage] : []
    if (entry && total) {
      const percent = Math.round((100 * entry.done) / total)
      status.push(`Jobs ready  ${percent}% (${entry.done}/${total})`)
    }
    const time = (kind: Work) =>
      this.spans[kind].length ? elapsed(this.spans[kind], cover, end) + ' ms' : '—'
    return [
      this.id + ' ' + this.year + (this.cached ? ' · cached' : ''),
      ...status,
      'Covered     ' + wait(this.end) + ' ms',
      'Assets      ' + wait(this.lastAsset) + ' ms',
      ...(this.spans.images.length ? ['Images      ' + time('images')] : []),
      ...(this.spans.fetch.length ? ['Fetch       ' + time('fetch')] : []),
      ...(this.spans.decode.length ? ['Decode      ' + time('decode')] : []),
      'Geometry    ' + time('geometry'),
      'Scene ready ' + wait(this.built) + ' ms',
      'Shader CPU  ' + Math.round(this.shader) + ' ms',
      'Texture CPU ' + Math.round(this.texture) + ' ms',
      'Buffer CPU  ' + Math.round(this.buffer) + ' ms',
      'Draw CPU    ' + (this.draw === undefined ? '—' : Math.round(this.draw) + ' ms'),
    ].join('\n')
  }
}

export function unmeasured<T>(_key: string, _kind: Work, work: () => Promise<T>) {
  return work()
}

// Each network can opt into its own visit diagnostics. Read the latest visit
// on completion because a visitor can join work that began speculatively.
export class VisitRecorder {
  visit?: VisitTiming

  begin(id: string, year: string, cached: boolean, entry: () => Entry) {
    this.visit = new VisitTiming(id, year, cached, entry())
    return this.visit
  }

  timed = <T>(key: string, kind: Work, work: () => Promise<T>) => {
    const start = performance.now()
    return work().finally(() => this.visit?.interval(key, kind, start))
  }
}
