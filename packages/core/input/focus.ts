function available(control: HTMLElement) {
  // Descendants of collapsed details can still have layout boxes.
  return (
    control.tabIndex >= 0 &&
    !control.matches(':disabled') &&
    !control.closest('[inert]') &&
    control.checkVisibility({ visibilityProperty: true })
  )
}

export function wrapTab(event: KeyboardEvent, dialog?: HTMLDialogElement) {
  const scope = dialog ?? document.body
  const controls = Array.from(
    scope.querySelectorAll<HTMLElement>(
      'button, input:not([type="hidden"]), select, textarea, a[href], summary, [tabindex]'
    )
  )
  // WebKit can skip native controls unless their tab order is explicit.
  for (const control of controls) {
    if (!control.hasAttribute('tabindex')) control.tabIndex = 0
  }

  // Leave intermediate steps to the browser. Only wrap at a boundary.
  const edge = event.shiftKey ? controls.find(available) : controls.findLast(available)
  if (document.activeElement !== edge && document.activeElement !== dialog) return
  event.preventDefault()
  const next = event.shiftKey ? controls.findLast(available) : controls.find(available)
  next?.focus()
}
type Input<Key extends string = never> = {
  look: { y: number }
  pressed: (button: 'left' | 'right' | 'up' | 'down' | 'confirm' | Key) => boolean
}

export function createControllerFocus({
  first,
  toolbar,
  scrollSpeed = 600,
}: {
  first?: string
  toolbar?: { scope: string; priority?: string; groups: readonly string[]; keepFocus?: string }
  scrollSpeed?: number
} = {}) {
  function horizontalStep(pad: Input) {
    return Number(pad.pressed('right')) - Number(pad.pressed('left'))
  }
  function direction(pad: Input, horizontal = horizontalStep(pad)) {
    return horizontal || Number(pad.pressed('down')) - Number(pad.pressed('up'))
  }

  function focusNext(choices: HTMLElement[], direction: number) {
    if (!choices.length) return
    const current = choices.findIndex((choice) => choice === document.activeElement)
    const start = current < 0 && direction < 0 ? 0 : current
    focusControl(choices[(start + direction + choices.length) % choices.length])
  }

  function focusControl(next: HTMLElement) {
    if (next.classList.contains('gamepad-focus')) return
    next.focus()
    if (document.activeElement !== next) return
    next.classList.add('gamepad-focus')
    next.addEventListener('blur', () => next.classList.remove('gamepad-focus'), { once: true })
  }

  function controlDialog(
    { dialog, scroller }: { dialog: HTMLDialogElement; scroller: HTMLElement },
    pad: Input,
    dt: number
  ) {
    if (pad.look.y) scroller.scrollTop += pad.look.y * dt * scrollSpeed
    const active = document.activeElement
    const horizontal = horizontalStep(pad)
    const step = direction(pad, horizontal)
    if (
      active instanceof HTMLSelectElement &&
      active.length &&
      dialog.contains(active) &&
      (horizontal || pad.pressed('confirm'))
    ) {
      active.selectedIndex =
        (active.selectedIndex + (horizontal || 1) + active.length) % active.length
      active.dispatchEvent(new Event('change', { bubbles: true }))
    } else if (step) {
      const choices = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:enabled, input:enabled:not([inert]), textarea:enabled, select:enabled, summary, a[href]'
        )
      ).filter((el) => el.getClientRects().length && !el.closest('[inert]'))
      if (first && active === dialog && step > 0) {
        const preferred = choices.find((el) => el.matches(first))
        if (preferred) return focusControl(preferred)
      }
      focusNext(choices, step)
    } else if (
      pad.pressed('confirm') &&
      active instanceof HTMLElement &&
      active !== dialog &&
      dialog.contains(active)
    ) {
      active.click()
    }
  }
  // Only D-pad focus takes over Confirm. Mouse and keyboard focus leave
  // the normal walkthrough interaction available.
  function controlWalkthrough(
    canvas: HTMLCanvasElement,
    pad: Input<'back'> & {
      move: { x: number; y: number }
      look: { x: number; y: number }
    },
    reveal: () => void,
    back: () => void
  ) {
    if (!toolbar) return false
    const active = document.activeElement
    const selected =
      active instanceof HTMLButtonElement && active.classList.contains('gamepad-focus')
    if (pad.move.x || pad.move.y || pad.look.x || pad.look.y) {
      if (selected) canvas.focus()
      return false
    }
    if (pad.pressed('back')) {
      // Let Back act on the focused control before returning to the scene.
      back()
      if (document.activeElement === active) canvas.focus()
      return true
    }
    const step = direction(pad)
    if (step) {
      reveal()
      const root = canvas.closest(toolbar.scope)
      if (!root) return false
      const choices: HTMLButtonElement[] = []
      if (toolbar.priority) appendButtons(root, toolbar.priority, choices)
      if (selected || !choices.length)
        for (const group of toolbar.groups) appendButtons(root, group, choices)
      focusNext(choices, step)
      return true
    }
    if (selected && pad.pressed('confirm')) {
      if (!toolbar.keepFocus || !active.matches(toolbar.keepFocus)) canvas.focus()
      if (!active.disabled && !active.hidden && !active.closest('[inert]')) active.click()
      return true
    }
    return false
  }
  return { controlWalkthrough, controlDialog }
}

function appendButtons(root: Element, selector: string, choices: HTMLButtonElement[]) {
  for (const button of root.querySelectorAll<HTMLButtonElement>(selector)) {
    if (
      !button.disabled &&
      !button.hidden &&
      !button.closest('[inert]') &&
      button.getClientRects().length &&
      getComputedStyle(button).visibility === 'visible'
    )
      choices.push(button)
  }
}
