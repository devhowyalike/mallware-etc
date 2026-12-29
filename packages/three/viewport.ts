import { type PerspectiveCamera, Vector2, type WebGLRenderer } from 'three'

const size = new Vector2()

// Writing either canvas dimension clears the buffer, even at the same size.
export function resizeDrawingBuffer(
  renderer: Pick<WebGLRenderer, 'getSize' | 'getPixelRatio' | 'setDrawingBufferSize'>,
  width: number,
  height: number,
  ratio: number
) {
  renderer.getSize(size)
  if (size.x === width && size.y === height && renderer.getPixelRatio() === ratio) return false
  renderer.setDrawingBufferSize(width, height, ratio)
  return true
}

// Safari exposes the total toolbar height, but not the split between edges.
// Portrait has a larger bottom toolbar. Landscape groups the controls on top.
export function frameViewport(
  camera: PerspectiveCamera,
  width: number,
  height: number,
  screenHeight = height
) {
  const extra = Math.max(0, Math.min(200, screenHeight - height))
  const top = width > height ? extra : Math.round(extra * 0.4)
  if (extra) camera.setViewOffset(width, height, 0, -top, width, height + extra)
  else {
    camera.aspect = width / height
    camera.clearViewOffset()
  }
  return { top, height: height + extra }
}

// Convert normalized Y between the interactive viewport and the extended canvas.
export function canvasY(camera: PerspectiveCamera, y: number) {
  const v = camera.view
  return v?.enabled ? 1 - ((1 - y) * v.fullHeight - 2 * v.offsetY) / v.height : y
}

export function viewportY(camera: PerspectiveCamera, y: number) {
  const v = camera.view
  return v?.enabled ? 1 - ((1 - y) * v.height + 2 * v.offsetY) / v.fullHeight : y
}

type ViewportPage = Pick<
  Window,
  'innerWidth' | 'innerHeight' | 'addEventListener' | 'removeEventListener'
> & {
  screen: Pick<Screen, 'width' | 'height'>
  visualViewport: Pick<VisualViewport, 'scale'> | null
  scrollY: number
  scrollTo(x: number, y: number): void
}

// One binding per full-page canvas. Apply the scrollable layout before aligning
// the visible area, including when Safari resets scroll after its last resize.
export function createPageViewport(
  camera: PerspectiveCamera,
  signal: AbortSignal,
  layout: (top: number, height: number, extended: boolean) => void,
  page: ViewportPage = window
) {
  let top = 0
  let height = 0
  let extended = false
  function align() {
    if ((page.visualViewport?.scale ?? 1) === 1 && Math.abs(page.scrollY - top) >= 1)
      page.scrollTo(0, top)
  }
  return function resize(extend: boolean) {
    const { innerWidth: w, innerHeight: h, screen } = page
    // iOS can report portrait screen dimensions in either orientation.
    const screenHeight = w > h ? Math.min(screen.width, screen.height) : screen.height
    const frame = frameViewport(camera, w, h, extend ? screenHeight : h)
    const active = frame.height > h
    const changed = active !== extended
    if (changed) {
      if (active) page.addEventListener('scroll', align, { signal, passive: true })
      else page.removeEventListener('scroll', align)
    }
    if (changed || frame.top !== top || frame.height !== height) {
      extended = active
      top = frame.top
      height = frame.height
      layout(top, height, extended)
    }
    if (extended) align()
    return { width: w, height }
  }
}
