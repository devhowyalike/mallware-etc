export function nextPaint() {
  return new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  )
}

type CoverStyle = {
  cover: number
  reveal: number
  frames?: Keyframe[]
  fadeWhenReady?: boolean
}

// Drives the LoadingScreen markup without loading a component runtime at startup.
export function createTravelCover<Kind extends string, Theme = never>(
  screen: HTMLElement,
  walkthrough: HTMLElement,
  options: {
    styles: Record<Kind, CoverStyle>
    poster?: HTMLElement
    posterDuration?: number
    theme?: (value: Theme) => () => void
  }
) {
  let { poster } = options
  const { styles, posterDuration, theme: applyTheme } = options
  const status = screen.querySelector('.loading-phrases span')!
  const bar = screen.querySelector<HTMLElement>('.loading-progress')

  // Several cached jobs can finish before a single paint. Keep the latest
  // value and clear it synchronously when travel ends or fails.
  let pending: number | undefined
  let frame: number | undefined
  function paintProgress() {
    frame = undefined
    if (!bar || pending === undefined) return
    bar.style.setProperty('--progress', String(pending))
    if (bar.hidden) bar.hidden = false
  }
  function progress(value: number | undefined) {
    if (!bar || pending === value) return
    pending = value
    if (value === undefined) {
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = undefined
      if (!bar.hidden) bar.hidden = true
    } else frame ??= requestAnimationFrame(paintProgress)
  }
  let opening: Animation | undefined
  let animation: Animation | undefined
  let phase: 'idle' | 'covering' | 'covered' | 'arriving' | 'revealing' = 'idle'
  let cameraDuration = 0

  function stopOpening() {
    opening?.cancel()
    opening = undefined
    poster?.remove()
    poster = undefined
  }

  function ready(reducedMotion: boolean) {
    walkthrough.inert = false
    if (!poster || reducedMotion) return stopOpening()
    opening = poster.animate(
      { opacity: [1, 0] },
      { duration: posterDuration ?? 0, easing: 'ease-in-out', fill: 'forwards' }
    )
    opening.onfinish = stopOpening
  }

  async function transition({
    kind,
    reducedMotion,
    message,
    theme,
    prepare,
    arrive,
    measure,
  }: {
    kind: Kind
    reducedMotion: boolean
    message: string
    theme?: Theme
    prepare?: () => Promise<void>
    arrive: () => void | Promise<void>
    measure?: (phase: 'covered' | 'built' | 'reveal' | 'instant') => void
  }) {
    if (phase !== 'idle') throw new Error('Travel already in progress')
    const style = styles[kind]
    const inert = walkthrough.inert
    let restore: (() => void) | undefined
    phase = 'covering'
    try {
      stopOpening()
      if (reducedMotion && !prepare) {
        screen.hidden = true
        measure?.('instant')
        const pending = arrive()
        if (!pending) return
        phase = 'arriving'
        walkthrough.inert = true
        await pending
        return
      }
      walkthrough.inert = true
      if (theme !== undefined) restore = applyTheme?.(theme)
      status.textContent = message
      screen.classList.toggle('fade-only', !!style.fadeWhenReady && !prepare)
      screen.hidden = false
      if (!reducedMotion) {
        // Only custom keyframes opt into the synchronized camera clock.
        cameraDuration = style.frames ? style.cover : 0
        animation = screen.animate(style.frames ?? { opacity: [0, 1] }, style.cover)
        await animation.finished
        animation = undefined
      }
      measure?.('covered')
      if (prepare) {
        phase = 'covered'
        await nextPaint()
        await prepare()
      }
      measure?.('built')
      phase = 'arriving'
      await arrive()
      phase = 'covered'
      // Keep the destination covered until the renderer has drawn its first frame.
      await nextPaint()
      measure?.('reveal')
      if (!reducedMotion) {
        phase = 'revealing'
        screen.classList.add('revealing')
        await screen.animate({ opacity: [1, 0] }, style.reveal).finished
      }
    } finally {
      progress(undefined)
      screen.hidden = true
      animation = undefined
      phase = 'idle'
      screen.classList.remove('fade-only')
      screen.classList.remove('revealing')
      walkthrough.inert = inert
      restore?.()
    }
  }

  return {
    ready,
    transition,
    progress,
    get phase() {
      return phase
    },
    get blending() {
      return !!opening
    },
    get coverProgress() {
      return animation && cameraDuration ? Number(animation.currentTime ?? 0) / cameraDuration : 0
    },
  }
}

export function showLoadingError(
  screen: HTMLElement,
  template: string,
  walkthrough: HTMLElement | null,
  poster?: HTMLElement | null
) {
  poster?.remove()
  if (walkthrough) walkthrough.inert = true
  screen.hidden = false
  const error = screen.querySelector<HTMLTemplateElement>('#' + template)!
  screen.replaceChildren(error.content.cloneNode(true))
}
