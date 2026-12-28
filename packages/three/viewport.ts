import type { PerspectiveCamera } from 'three'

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
