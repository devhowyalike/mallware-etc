<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity'
  import { createHint, Joystick, promptGrace, StatsPanel } from '@/svelte'

  let canvas = $state<HTMLCanvasElement>()
  let options: HTMLDialogElement
  let choice = $state('day')
  let stick = $state({ x: 0, y: 0, pointer: null as number | null })
  const activeDialog = () => options?.open ? options : undefined
  const dismissed = new SvelteSet<string>()
  const hint = createHint<'print' | 'vase' | 'exit'>({
    preference: { checked: true },
    duration: 500,
    timing: { dwell: 100, approach: 20, switch: 50, leave: 150, cooldown: 1000 },
    quick: (id) => id === 'exit',
    dismissed,
    activeDialog,
  })
  const reach = promptGrace(hint, (id) => id === 'print' ? 0.25 : undefined)

  function restore() {
    hint.restore()
    dismissed.clear()
  }
</script>

<main>
  <canvas bind:this={canvas} aria-label="Gallery" tabindex="-1"></canvas>
  <button onclick={() => reach.update('print')}>Print</button>
  <button onclick={() => reach.update('vase')}>Vase</button>
  <button onclick={() => reach.update('exit')}>Exit</button>
  <button onclick={() => reach.update(undefined, true)}>Look away</button>
  <button onclick={() => reach.update()}>Leave</button>
  <button onclick={() => options.showModal()}>Options</button>
  <output id="reach" data-pending={hint.pending}>{reach.target ?? ''}</output>
  {#if hint.visible}
    <div id="hint" {@attach hint.timer}>
      <button onclick={() => hint.dismiss()}>Dismiss {hint.visible}</button>
    </div>
  {/if}
  <Joystick id="stick" label="Walk" radius={40} bind:stick />
  <output id="movement" data-active={stick.pointer !== null}>{stick.x},{stick.y}</output>
</main>
<dialog bind:this={options}>
  <button onclick={restore}>Restore</button>
  <button onclick={() => options.close()}>Close</button>
</dialog>
{#if canvas}
  <StatsPanel {canvas} {activeDialog}>
    {#snippet children(picker)}
      {@render picker('Light', [['day', 'Day'], ['night', 'Night']], choice, value => choice = value)}
    {/snippet}
  </StatsPanel>
{/if}
