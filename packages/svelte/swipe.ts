import { on } from 'svelte/events'

// Keep taps on the buttons and vertical scrolling in the panel native.
export function swipeNotification(row: HTMLElement, banner = false) {
  delete row.dataset.swiped
  let start: PointerEvent | undefined
  let drag: number | undefined
  let previousFocus: HTMLElement | undefined
  let settling: Animation | undefined

  function release() {
    start = undefined
    if (previousFocus && document.activeElement === row) {
      row.blur()
      previousFocus.focus({ preventScroll: true })
    }
    previousFocus = undefined
  }

  function finish(event: PointerEvent) {
    if (!start || event.pointerId !== start.pointerId) return
    if (drag === undefined) return release()
    const width = row.offsetWidth
    const offset = event.clientX - start.clientX
    const dismiss = event.type === 'pointerup' && Math.abs(offset) >= width * 0.45
    const end = dismiss ? Math.sign(offset) * (width + 32) : 0
    start = undefined
    settling = row.animate(
      [
        { transform: `translateX(${drag}px)` },
        { transform: `translateX(${end}px)`, opacity: dismiss ? 0 : 1 },
      ],
      {
        duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        easing: 'ease-out',
        fill: 'forwards',
      }
    )
    row.style.removeProperty('transform')
    drag = undefined
    settling.onfinish = () => {
      if (dismiss && !row.inert && row.getClientRects().length) {
        // Keep the final frame until the hidden banner has skipped its normal exit.
        row.dataset.swiped = ''
        row.querySelector<HTMLButtonElement>('[data-dismiss]')?.click()
        return
      }
      settling?.cancel()
      settling = undefined
      release()
    }
  }

  const cleanup = [
    on(row, 'pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0 || settling) return
      start = event
      // The live banner already pauses its timer and replacement while focused.
      const active = document.activeElement
      if (
        event.pointerType === 'touch' &&
        banner &&
        active instanceof HTMLElement &&
        !row.contains(active)
      ) {
        previousFocus = active
        row.focus({ preventScroll: true })
      }
    }),
    on(row, 'pointermove', (event) => {
      if (!start || event.pointerId !== start.pointerId) return
      const dx = event.clientX - start.clientX
      if (drag === undefined) {
        if (Math.abs(dx) < 8) return
        if (Math.abs(dx) <= Math.abs(event.clientY - start.clientY)) {
          return release()
        }
        row.setPointerCapture(event.pointerId)
      }
      drag = dx
      row.style.transform = `translateX(${dx}px)`
    }),
    on(row, 'pointerup', finish),
    on(row, 'pointercancel', finish),
    on(row, 'lostpointercapture', (event) => {
      // Touch starts on a child button. Transferring its implicit capture
      // to the row bubbles a loss event from the button during the drag.
      if (event.target === row) finish(event)
    }),
    on(row, 'pointerleave', (event) => {
      if (drag === undefined && start?.pointerId === event.pointerId) release()
    }),
  ]
  return () => {
    release()
    if (row.hasAttribute('data-swiped')) requestAnimationFrame(() => settling?.cancel())
    else settling?.cancel()
    row.style.removeProperty('transform')
    for (const remove of cleanup) remove()
  }
}
