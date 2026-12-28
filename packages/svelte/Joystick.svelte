<script lang="ts">
  import type { Snippet } from 'svelte'
  import { readStick } from '@/core/input/gamepad.js'

  let { stick = $bindable(), id, label, radius = 34, hint }: {
    stick: { x: number; y: number; pointer: number | null }
    id?: string
    label: string
    radius?: number
    hint?: Snippet<[boolean]>
  } = $props()
  let dismissing = $state(false)

  function resetStick() {
    stick.pointer = null
    stick.x = stick.y = 0
  }

  function start(event: PointerEvent & { currentTarget: HTMLDivElement }) {
    if (stick.pointer !== null) return
    stick.pointer = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    move(event)
  }

  function move(event: PointerEvent & { currentTarget: HTMLDivElement }) {
    if (stick.pointer !== event.pointerId) return
    const r = event.currentTarget.getBoundingClientRect()
    const dx = event.clientX - r.left - r.width / 2
    const dy = event.clientY - r.top - r.height / 2
    if (!dismissing && (dx || dy)) dismissing = true
    readStick(stick, dx / radius, -dy / radius, 0)
  }
</script>

<div {id} role="group" aria-roledescription="joystick" aria-label={label} onpointerdown={start} onpointermove={move}
  onlostpointercapture={event => { if (event.pointerId === stick.pointer) resetStick() }}>
  {@render hint?.(dismissing)}
  <span style:transform={stick.pointer === null ? undefined : `translate(${stick.x * radius}px,${-stick.y * radius}px)`}></span>
</div>
