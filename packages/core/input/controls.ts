import { pointerDrag } from '@/core/input/pointer.js'

export function pointerControls<T>(
  canvas: HTMLCanvasElement,
  {
    look,
    walking,
    dismissHint,
    reset,
    inverted,
    targetAt,
    activate,
    lockedAction,
    dragSensitivity = 0.0038,
    lockSensitivity = 0.002,
    hoverClass = 'interactive',
  }: {
    look(x: number, y: number): void
    walking(): void
    dismissHint(): void
    reset(): void
    inverted(): boolean
    targetAt(event: PointerEvent): T | undefined
    activate(target: T): void
    lockedAction(): void
    dragSensitivity?: number
    lockSensitivity?: number
    hoverClass?: string
  }
) {
  const drag = pointerDrag()
  const document = canvas.ownerDocument
  const locked = () => document.pointerLockElement === canvas
  const controller = new AbortController()
  const { signal } = controller
  const view = document.defaultView
  let hover: PointerEvent | undefined
  let pending: number | undefined
  let hovered: boolean | undefined
  let releasedAt = -Infinity
  function setHover(active: boolean) {
    if (hovered === active) return
    hovered = active
    canvas.classList.toggle(hoverClass, active)
  }
  function checkHover() {
    pending = undefined
    const event = hover
    hover = undefined
    if (event && !locked()) setHover(!!targetAt(event))
  }
  function cancelHover() {
    if (pending !== undefined) view?.cancelAnimationFrame(pending)
    pending = undefined
    hover = undefined
  }
  function clearHover() {
    cancelHover()
    setHover(false)
  }
  // Only the pointer that started the drag can end it.
  function endDrag(time: number, pointerId?: number) {
    if (!drag.active) return
    drag.reset(pointerId)
    if (!drag.active) releasedAt = time
  }
  function resetPointer() {
    clearHover()
    endDrag(performance.now())
  }
  function pointerLook(dx: number, dy: number, sensitivity: number) {
    look(dx * sensitivity, (inverted() ? -dy : dy) * sensitivity)
  }

  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (drag.active || e.button !== 0) return
      cancelHover()
      if (locked()) {
        lockedAction()
        return
      }
      canvas.focus()
      drag.start(e)
      canvas.setPointerCapture(e.pointerId)
    },
    { signal }
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (locked()) return
      // Only the last hover position can change the next painted cursor.
      // Drags and taps still use every input event.
      if (!drag.active && e.pointerType === 'mouse') {
        hover = e
        if (view) pending ??= view.requestAnimationFrame(checkHover)
        else checkHover()
        return
      }
      const delta = drag.move(e)
      if (!delta) return
      pointerLook(delta.x, delta.y, dragSensitivity)
      if (delta.dragging) {
        walking()
      }
    },
    { signal }
  )
  canvas.addEventListener(
    'pointerup',
    (e) => {
      const { active } = drag
      const tapped = drag.tap(e)
      if (active && !drag.active) releasedAt = e.timeStamp
      if (!tapped) return
      const target = targetAt(e)
      if (e.pointerType === 'mouse') setHover(!!target)
      if (target) activate(target)
      else if (e.pointerType === 'mouse' && canvas.requestPointerLock) {
        // Drag look remains available when a host frame denies pointer lock.
        canvas.requestPointerLock()?.catch(() => {})
      }
    },
    { signal }
  )
  const cancel = (e: PointerEvent) => endDrag(e.timeStamp, e.pointerId)
  canvas.addEventListener('pointerleave', clearHover, { signal })
  canvas.addEventListener('pointercancel', cancel, { signal })
  canvas.addEventListener('lostpointercapture', cancel, { signal })
  document.addEventListener(
    'mousemove',
    (e) => {
      if (locked() && (e.movementX || e.movementY)) {
        dismissHint()
        pointerLook(e.movementX, e.movementY, lockSensitivity)
      }
    },
    { signal }
  )
  document.addEventListener(
    'pointerlockchange',
    () => {
      clearHover()
      reset()
    },
    { signal }
  )
  return {
    // True from the press until that pointer lifts, even while it rests.
    get dragging() {
      return drag.active
    },
    // When the last drag ended, on the animation frame clock. A release can
    // fall between frames, so polling dragging alone would miss it.
    get releasedAt() {
      return releasedAt
    },
    // Invalidate a stale target without interrupting an active drag.
    clearHover,
    reset: resetPointer,
    dispose() {
      controller.abort()
      resetPointer()
    },
  }
}
