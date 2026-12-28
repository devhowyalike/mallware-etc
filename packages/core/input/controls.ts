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
  function pointerLook(dx: number, dy: number, sensitivity: number) {
    look(dx * sensitivity, (inverted() ? -dy : dy) * sensitivity)
  }

  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (drag.active || e.button !== 0) return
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
      if (!drag.active && e.pointerType === 'mouse')
        canvas.classList.toggle(hoverClass, !!targetAt(e))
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
      if (!drag.tap(e)) return
      const target = targetAt(e)
      if (target) activate(target)
      else if (e.pointerType === 'mouse' && canvas.requestPointerLock) {
        // Drag look remains available when a host frame denies pointer lock.
        canvas.requestPointerLock()?.catch(() => {})
      }
    },
    { signal }
  )
  const cancel = (e: PointerEvent) => drag.reset(e.pointerId)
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
  document.addEventListener('pointerlockchange', reset, { signal })
  return {
    reset: () => drag.reset(),
    dispose() {
      controller.abort()
      drag.reset()
      canvas.classList.remove(hoverClass)
    },
  }
}
