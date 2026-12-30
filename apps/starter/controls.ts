import {
  createControllerFocus,
  createGamepadReader,
  modified,
  movementKeys,
  pointerDrag,
  pollGamepads,
  wrapTab,
} from '@/core'
import { type Room, rooms } from '@/starter/place.ts'
import type { MountedDialog } from '@/svelte'
import type { createView } from '@/three'

export function starterControls(
  canvas: HTMLCanvasElement,
  {
    advance,
    activeModal,
    visit,
    history,
    inspect,
    cycle,
    nextRoom,
    loading,
  }: {
    advance: ReturnType<typeof createView>['advance']
    activeModal(): MountedDialog | undefined
    visit(room: Room): void
    history(): void
    inspect(): boolean
    cycle(): void
    nextRoom(): void
    loading(): boolean
  }
) {
  // GET BUSY uses A and D to turn instead of strafing.
  const keys = movementKeys({ KeyA: 'turnLeft', KeyD: 'turnRight' })
  const drag = pointerDrag()
  function reset() {
    keys.reset()
    drag.reset()
  }
  window.addEventListener('blur', reset)
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || modified(e)) return
    if (e.target instanceof HTMLSelectElement) {
      if (e.key === 'Escape') canvas.focus()
      return
    }
    const modal = activeModal()
    if (modal) {
      if (e.key === 'Tab') wrapTab(e, modal.dialog)
      if (e.code === 'KeyI' && !e.repeat) modal.dismiss()
      return
    }
    if (keys.press(e.code, e.repeat)) return e.preventDefault()
    if (e.repeat) return
    if (e.code === 'KeyE') inspect()
    if (e.code === 'KeyI') history()
    if (e.code === 'KeyY') cycle()
    if (e.code.startsWith('Digit')) {
      const shortcut = Number(e.code.slice(5))
      const room = rooms.find((room) => room.shortcut === shortcut)
      if (room) visit(room.id)
    }
  })
  window.addEventListener('keyup', (e) => keys.release(e.code))
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-code]')) {
    const code = button.dataset.code!
    button.onpointerdown = (e) => {
      if (e.button !== 0) return
      button.setPointerCapture(e.pointerId)
      keys.press(code, false, e.pointerId)
    }
    button.onpointerup =
      button.onpointercancel =
      button.onlostpointercapture =
        (e) => keys.release(e.pointerId)
    // Keyboard and assistive clicks have no pointer press to hold.
    button.onclick = (e) => {
      if (e.detail || loading() || activeModal()) return
      keys.press(code, false, 'step')
      walk(0.1)
      keys.release('step')
    }
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || !drag.start(e)) return
    canvas.focus()
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    const delta = drag.move(e)
    if (delta && !activeModal() && !loading()) advance(0, -delta.x * 0.0038, delta.y * 0.0038)
  }
  canvas.onpointerup =
    canvas.onpointercancel =
    canvas.onlostpointercapture =
      (e) => drag.reset(e.pointerId)

  const focus = createControllerFocus({
    toolbar: { scope: 'body', priority: '#shops button', groups: ['header button'] },
  })
  // The toolbar stays visible and Back only needs to return focus to the canvas.
  const noop = () => {}
  const poll = pollGamepads(
    navigator,
    createGamepadReader(
      {
        confirm: { index: 0 },
        back: { index: 1 },
        year: { index: 4 },
        visit: { index: 5 },
        up: { index: 12 },
        down: { index: 13 },
        left: { index: 14 },
        right: { index: 15 },
      },
      {
        allowUnmapped: true,
        // Keep the original independent left-stick axes for turning and walking.
        stick(out, x, y) {
          out.x = Math.abs(x) > 0.15 ? x : 0
          out.y = Math.abs(y) > 0.15 ? y : 0
        },
      }
    )
  )
  function update(dt: number) {
    const input = poll()
    const pad = input && document.hasFocus() ? input : undefined
    if (!pad?.active && !keys.active) return
    const modal = activeModal()
    if (modal) {
      if (pad?.pressed('back')) modal.dismiss()
      else if (pad?.active) focus.controlDialog(modal, pad, dt)
      return
    }
    if (loading()) return
    if (pad?.active && focus.controlWalkthrough(canvas, pad, noop, noop)) return
    if (pad?.pressed('confirm')) {
      if (!inspect()) history()
      return
    }
    if (pad?.pressed('year')) return cycle()
    if (pad?.pressed('visit')) return nextRoom()
    walk(dt, pad)
  }
  function walk(dt: number, pad?: ReturnType<typeof poll>) {
    const forward = keys.forward - (pad?.move.y ?? 0)
    const turn = keys.turn + (pad?.move.x ?? 0) + (pad?.look.x ?? 0)
    advance(forward * dt * 3, -turn * dt * 2, (pad?.look.y ?? 0) * dt * 1.4)
  }
  return { reset, update }
}
