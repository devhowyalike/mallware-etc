<script lang="ts">
  import { onMount, tick, type Snippet } from 'svelte'
  import { storedPreference } from '@/core/preferences.js'

  type Picker = Snippet<[string, string[][], string, (value:string)=>void, boolean?]>
  let { canvas, renderer = 'Three.js', temporary = false, visible = $bindable(false),
    activeDialog = () => undefined, children }: {
    canvas: HTMLCanvasElement
    renderer?: string
    temporary?: boolean
    visible?: boolean
    activeDialog?: () => HTMLDialogElement | undefined
    children?: Snippet<[Picker]>
  } = $props()
  const id = 'walkthrough-stats'
  const compactPreference = storedPreference(id + '-compact')
  const placement = storedPreference(id + '-position')
  let savedCompact = $state(compactPreference.read() === '1')
  let compact = $derived(!temporary && savedCompact)
  const toggleLabel = $derived(compact ? 'Expand stats' : 'Collapse stats')
  let panel: HTMLDivElement
  let timing: HTMLDivElement
  let preparation: HTMLDivElement
  let details: HTMLDivElement
  let programs: HTMLDivElement
  let recording: HTMLDivElement
  let graph: HTMLCanvasElement

  // Only descendants of the active modal stay above its backdrop and receive input.
  onMount(() => {
    function sync() {
      const host = activeDialog() ?? document.body
      if (panel.parentElement === host) return
      close()
      host.append(panel)
    }
    const observer = new MutationObserver(sync)
    observer.observe(document.body, { subtree: true, attributeFilter: ['open'] })
    sync()
    return () => {
      observer.disconnect()
      panel?.remove()
    }
  })

  function toggleCompact() {
    close()
    if (temporary) compact = !compact
    else {
      savedCompact = !savedCompact
      compactPreference.write(savedCompact ? '1' : '0')
    }
  }

  // The sampler paints these directly at most four times a second.
  export function readouts() {
    return { panel, timing, details, programs, recording, graph, preparation, close,
      get visible() { return visible },
      set visible(value: boolean) { visible = value }
    }
  }

  function restore() {
    const values = placement.read()?.split(',').map(Number)
    if (values?.length === 2 && values.every(n => n >= 0 && n <= 100))
      return { x: values[0], y: values[1] }
  }

  let position = $state.raw(restore())
  let drag: { pointer: number, x: number, y: number, rect: DOMRect } | undefined

  function save() {
    placement.write(position ? [position.x, position.y].join(',') : '')
  }

  function resetPosition() {
    position = undefined
    save()
  }

  // Match viewport and panel percentages so 100% aligns their far edges.
  function percent(offset: number, room: number) {
    if (offset <= 10 || room <= 0) return 0
    if (offset >= room - 10) return 100
    return offset / room * 100
  }

  function place(left: number, top: number, rect: DOMRect) {
    const x = percent(left, innerWidth - rect.width)
    const y = percent(top, innerHeight - rect.height)
    if (position?.x !== x || position.y !== y) position = { x, y }
  }

  function start(event: PointerEvent & { currentTarget: HTMLButtonElement }) {
    if (drag || event.button !== 0) return
    event.preventDefault() // Keep keyboard movement with the scene after a drag.
    const rect = panel.getBoundingClientRect()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, rect }
  }

  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return
    const { rect, x, y } = drag
    place(rect.x + event.clientX - x, rect.y + event.clientY - y, rect)
  }

  function finish(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return
    drag = undefined
    save()
  }

  function nudge(event: KeyboardEvent) {
    const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
    const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
    if (!dx && !dy) return
    event.preventDefault()
    event.stopPropagation()
    const rect = panel.getBoundingClientRect()
    place(rect.x + dx * 16, rect.y + dy * 16, rect)
    save()
  }

  // Keep menus in the page so an outside press can start a scene drag immediately.
  let open = $state('')
  export function close() {
    open = ''
  }

  async function toggle(id: string) {
    open = open === id ? '' : id
    await tick()
    document.querySelector<HTMLButtonElement>(`#${id}-options [aria-pressed=true]`)?.focus()
  }

  function finishPicker(id: string) {
    close()
    const target = activeDialog() ? document.getElementById(id) : canvas
    target?.focus({ preventScroll: true })
  }

  function navigate(event: KeyboardEvent, id: string) {
    if (event.key === 'Escape' && open === id) {
      event.preventDefault()
      event.stopPropagation()
      finishPicker(id)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      if (open !== id) return toggle(id)
      const items = Array.from(document.querySelectorAll<HTMLButtonElement>(`#${id}-options button`))
      const index = items.findIndex(item => item === document.activeElement)
      items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
    }
  }

  function dismiss(target: EventTarget | null) {
    if (open && target instanceof Node && !document.getElementById(open)?.parentElement?.contains(target)) close()
  }
</script>

<svelte:document onpointerdowncapture={event => dismiss(event.target)} onfocusin={event => dismiss(event.target)} />

{#snippet picker(name: string, options: string[][], choice: string, select: (value: string) => void, disabled = false)}
  {const id = $derived('stats-' + name.toLowerCase())}
  {const label = $derived(options.find(([value]) => value === choice)?.[1])}
  <div class="row">
    {name}
    <div class="stats-picker">
      <button {id} aria-disabled={disabled} aria-label={name + ', ' + label} aria-controls={id + '-options'}
        aria-expanded={open === id} onclick={disabled ? undefined : () => toggle(id)}
        onkeydowncapture={disabled ? undefined : event => navigate(event, id)}>
        <span>{label}</span>▾
      </button>
      {#if open === id}
        <div class="menu" id={id + '-options'}>
          {#each options as [value, text]}
            <button aria-pressed={choice === value} onkeydowncapture={event => navigate(event, id)}
              onclick={() => {
                finishPicker(id)
                select(value)
              }}>{text}</button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
{/snippet}

<div {id} bind:this={panel}
  class={{placed: !!position}}
  style:translate={position && `calc(${position.x}vw - ${position.x}%) calc(${position.y}dvh - ${position.y}%)`}>
  <div class="lines" bind:this={timing}></div>
  <button class="grip" aria-label="Move stats" title="Drag or use arrow keys to move. Double-click or press Enter to reset."
    onpointerdown={start} onpointermove={move} onlostpointercapture={finish}
    onkeydown={nudge} onclick={event => { if (!event.detail || event.detail === 2) resetPosition() }}>
    <span></span>
  </button>
  <button class="collapse" aria-label={toggleLabel} title={toggleLabel}
    aria-controls="stats-details" aria-expanded={!compact}
    onclick={toggleCompact}><span></span></button>
  <canvas bind:this={graph} width="192" height="32"></canvas>
  <div id="stats-details" hidden={compact}>
    <div>Renderer{'    '}{renderer}</div>
    <div class="lines" bind:this={details}></div>
    <div class="lines" bind:this={programs}></div>
    <div class="preparation" bind:this={preparation}>Waiting for first visit…</div>
    {@render children?.(picker)}
    <div bind:this={recording}>Press Shift + R to record</div>
  </div>
  <div class="desktop">F3 to hide</div>
</div>
