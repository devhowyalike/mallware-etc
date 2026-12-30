type ScrollOptions = { trackInset?: number; minimumThumbHeight?: number }
// Native dialogs own their open state, including Escape and form submissions.
export interface MountedDialog {
  dialog: HTMLDialogElement
  scroller: HTMLElement
  dismiss: () => void
}

interface ModalOptions<Id> {
  id: Id
  dismiss?: () => void
  onclose?: (choice: string) => void
}

// Svelte action for a native dialog and an optional persistent base beneath it.
export function createDialogs<Id extends string>({
  base,
  panel,
  focus,
  onclose,
  scrollbar,
}: {
  base?: Id
  panel?: (dialog: HTMLDialogElement) => boolean
  focus?: (id: Id, dialog: HTMLDialogElement) => void
  onclose?: (id: Id) => void
  scrollbar?: ScrollOptions
} = {}) {
  const mounted = new Map<string, MountedDialog>()
  function modal(dialog: HTMLDialogElement, options: ModalOptions<Id>) {
    const { id } = options
    const button = dialog.querySelector<HTMLButtonElement>('[data-dialog-close]')
    function close() {
      if (options.dismiss) options.dismiss()
      else dialog.close()
    }
    // Chrome can make a second native cancel non-cancelable. Handle Escape
    // before that default action can bypass custom dismissal.
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (!options.dismiss && !panel?.(dialog)) return
      event.preventDefault()
      if (!event.repeat) close()
    }
    function cancel(event: Event) {
      if (!options.dismiss) return
      event.preventDefault()
      options.dismiss()
    }
    function closed() {
      if (dialog.open || mounted.get(id) !== entry) return
      const choice = dialog.returnValue
      dialog.returnValue = ''
      options.onclose?.(choice)
      onclose?.(id)
    }
    button?.addEventListener('click', close)
    dialog.addEventListener('keydown', handleEscape)
    dialog.addEventListener('cancel', cancel)
    dialog.addEventListener('close', closed)
    const scroller = dialog.querySelector<HTMLElement>('.dialog-body') ?? dialog
    const entry = { dialog, scroller, dismiss: close }
    mounted.set(id, entry)
    const outside = backdrop(dialog, close)
    const track = scrollbar && setupDialogScrollbar(dialog, scroller, scrollbar)
    return {
      update(next: ModalOptions<Id>) {
        options = next
      },
      destroy() {
        button?.removeEventListener('click', close)
        dialog.removeEventListener('keydown', handleEscape)
        dialog.removeEventListener('cancel', cancel)
        dialog.removeEventListener('close', closed)
        outside.destroy()
        track?.destroy()
        if (mounted.get(id) === entry) mounted.delete(id)
      },
    }
  }

  // Back uses the same nested navigation as Escape and the close button.
  function dismissDialog(dialog: HTMLDialogElement) {
    const entry = mounted.get(dialog.id)
    if (entry?.dialog === dialog) entry.dismiss()
  }

  function isDialogOpen(id: Id) {
    return mounted.get(id)?.dialog.open ?? false
  }

  function activeModal() {
    let underlying: MountedDialog | undefined
    for (const entry of mounted.values()) {
      if (!entry.dialog.open) continue
      if (entry.dialog.id !== base) return entry
      underlying = entry
    }
    return underlying
  }

  function activeDialog() {
    return activeModal()?.dialog
  }

  function closeDialogs() {
    activeDialog()?.close()
    if (base) mounted.get(base)?.dialog.close()
  }

  function showModal(id: Id, keepBackdrop = false) {
    const entry = mounted.get(id)
    if (!entry) throw new Error(`Dialog "${id}" is not mounted`)
    const { dialog, scroller } = entry
    dialog.classList.toggle('keep-backdrop', keepBackdrop)
    // Header panels leave adjacent controls available for native hover and clicks.
    if (panel?.(dialog)) dialog.show()
    else dialog.showModal()
    focus?.(id, dialog)
    scroller.scrollTop = 0
    if (scroller !== dialog) scroller.focus({ preventScroll: true })
  }
  return { modal, dismissDialog, isDialogOpen, activeModal, activeDialog, closeDialogs, showModal }
}
// The browser targets the dialog itself for clicks on the backdrop and on padding.
function backdrop(dialog: HTMLDialogElement, dismiss: () => void) {
  function click(event: MouseEvent) {
    if (event.target !== dialog) return
    const rect = dialog.getBoundingClientRect()
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      dismiss()
  }
  dialog.addEventListener('click', click)
  return { destroy: () => dialog.removeEventListener('click', click) }
}

// Overlay scrollbars disappear at rest on iOS. Keep native scrolling and
// add a persistent track only where the browser reserves no scrollbar space.
function setupDialogScrollbar(
  dialog: HTMLDialogElement,
  scroller: HTMLElement,
  settings: ScrollOptions
) {
  // Native showModal(), Escape and dialog forms all change the open attribute.
  let active: ReturnType<typeof attachScrollbar> | undefined
  function sync() {
    if (dialog.open) active ??= attachScrollbar(dialog, scroller, settings)
    else {
      active?.destroy()
      active = undefined
    }
  }
  const observer = new MutationObserver(sync)
  observer.observe(dialog, { attributeFilter: ['open'] })
  sync()
  return {
    destroy() {
      observer.disconnect()
      active?.destroy()
    },
  }
}

function attachScrollbar(
  dialog: HTMLDialogElement,
  scroller: HTMLElement,
  { trackInset = 18, minimumThumbHeight = 28 }: ScrollOptions
) {
  const close = dialog.querySelector<HTMLElement>('.close')
  const footer = dialog.querySelector<HTMLElement>('.dialog-footer')
  const track = document.createElement('span')
  const thumb = document.createElement('span')
  track.className = 'dialog-scrollbar'
  track.setAttribute('aria-hidden', 'true')
  track.hidden = true
  track.append(thumb)

  let range = 0,
    travel = 0
  function position() {
    const top = scroller.scrollTop
    dialog.classList.toggle('scrolled', top > 0)
    if (track.hidden) return
    // Safari can report positions outside the range during elastic scrolling.
    const progress = Math.min(1, Math.max(0, top / range))
    thumb.style.transform = `translateY(${progress * travel}px)`
  }

  function measure() {
    if (!dialog.open) return
    // Use sticky elements' heights because their offsets change while scrolling.
    const heading = dialog.querySelector<HTMLElement>('.dialog-heading')
    dialog.style.scrollPaddingTop =
      heading && dialog.classList.contains('dialog-sticky') ? `${heading.offsetHeight}px` : ''
    const footerHeight = footer?.offsetHeight ?? 0
    if (footer) dialog.style.scrollPaddingBottom = `${footerHeight}px`
    range = scroller.scrollHeight - scroller.clientHeight
    const style = getComputedStyle(scroller)
    const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)
    if (range <= 0 || scroller.offsetWidth - scroller.clientWidth > Math.ceil(borders)) {
      track.hidden = true
      position()
      return
    }

    const rect = dialog.getBoundingClientRect()
    const top =
      (heading?.offsetHeight ?? (close ? close.offsetTop + close.offsetHeight : 0)) + trackInset
    const height = rect.height - top - footerHeight - trackInset
    track.hidden = height <= minimumThumbHeight
    if (track.hidden) return
    const size = Math.max(
      minimumThumbHeight,
      (height * scroller.clientHeight) / scroller.scrollHeight
    )
    travel = height - size
    track.style.left = `${rect.right}px`
    track.style.top = `${rect.top + top}px`
    track.style.height = `${height}px`
    thumb.style.height = `${size}px`
    position()
  }

  let grab = 0
  function seek(event: PointerEvent) {
    const offset = event.clientY - track.getBoundingClientRect().top - grab
    scroller.scrollTop = (offset * range) / travel
  }
  track.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return
    const rect = thumb.getBoundingClientRect()
    const y = event.clientY - rect.top
    grab = y >= 0 && y <= rect.height ? y : rect.height / 2
    track.setPointerCapture(event.pointerId)
    seek(event)
  }
  track.onpointermove = (event) => {
    if (track.hasPointerCapture(event.pointerId)) seek(event)
  }

  // Expanding credits or switching history topics can change the content
  // height while the dialog itself stays at its maximum height.
  const observer = new ResizeObserver(measure)
  observer.observe(dialog)
  if (footer) observer.observe(footer)
  if (scroller !== dialog) observer.observe(scroller)
  for (const child of scroller.children) observer.observe(child)
  dialog.append(track)
  scroller.addEventListener('scroll', position)
  window.addEventListener('resize', measure)
  return {
    destroy() {
      observer.disconnect()
      scroller.removeEventListener('scroll', position)
      window.removeEventListener('resize', measure)
      track.remove()
    },
  }
}
