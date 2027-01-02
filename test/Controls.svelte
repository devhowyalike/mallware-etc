<script lang="ts">
  import { createNotifications, Joystick, promptGrace, StatsPanel, YearPicker } from '@/svelte'

  let canvas = $state<HTMLCanvasElement>()
  let options: HTMLDialogElement
  let choice = $state('day')
  let stick = $state({ x: 0, y: 0, pointer: null as number | null })
  const activeDialog = () => options?.open ? options : undefined
  type Notice = { kind: 'art'; key: string }
  const notices = createNotifications<Notice>({ duration: 500, priority: ['art'] })
  const art = notices.source<'art', 'print' | 'vase' | 'exit'>('art', {
    dwell: 100, approach: 20, switch: 50,
    quick: (id) => id === 'exit',
    describe: key => ({ key, kind: 'art' })
  })
  const reach = promptGrace(art, (id) => id === 'print' ? 0.25 : undefined)
  let panel: HTMLDialogElement
  const picture = (fill: string) =>
    `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"><rect fill="${fill}"/></svg>`
  const preview = (year: string, fill: string) => ({
    year, image: picture(fill), caption: fill, description: `${fill} in ${year}`
  })
  const rooms = {
    atrium: [preview('1980', 'red'), preview('1990', 'blue'), preview('2000', 'blue')],
    arcade: [preview('1980', 'green'), preview('2000', 'blue')],
  }
  let room = $state<keyof typeof rooms>('atrium')
  let year = $state('1980')
  const view = $derived({
    choices: rooms[room],
    current: rooms[room].find((choice) => choice.year === year)!,
  })
</script>

<main {@attach notices.observe}>
  <canvas bind:this={canvas} aria-label="Gallery" tabindex="-1"></canvas>
  <button onclick={() => reach.update('print')}>Print</button>
  <button onclick={() => reach.update('vase')}>Vase</button>
  <button onclick={() => reach.update('exit')}>Exit</button>
  <button onclick={() => reach.update(undefined, true)}>Look away</button>
  <button onclick={() => reach.update()}>Leave</button>
  <button onclick={() => options.showModal()}>Options</button>
  <output id="reach">{reach.target ?? ''}</output>
  <button commandfor="options" command="show-modal">Command</button>
  <button onclick={() => { notices.open = true; panel.showModal() }}>Saved</button>
  {#if notices.active}
    {#key notices.active.key}
      <aside id="banner" aria-label="Art" tabindex="-1" style="touch-action:pan-y" {@attach notices.banner}>
        <button data-dismiss onclick={notices.dismiss}>Dismiss {notices.active.key}</button>
      </aside>
    {/key}
  {/if}
  <Joystick id="stick" label="Walk" radius={40} bind:stick />
  <output id="movement" data-active={stick.pointer !== null}>{stick.x},{stick.y}</output>
  <button onclick={() => room = 'arcade'}>Arcade</button>
  <YearPicker dialog="rooms" {view} choose={(choice) => year = choice} />
</main>
<dialog bind:this={panel} onclose={() => notices.open = false}>
  <button class="close" onclick={() => panel.close()}>Done</button>
  {#each notices.entries as entry (entry.key)}
    <div style="touch-action:pan-y" {@attach notices.row}>
      <button data-dismiss onclick={() => notices.clearAndFocus(panel, entry)}>Remove {entry.key}</button>
    </div>
  {/each}
</dialog>
<dialog id="options" bind:this={options}>
  <button onclick={notices.restore}>Restore</button>
  <button onclick={() => options.close()}>Close</button>
</dialog>
{#if canvas}
  <StatsPanel {canvas} {activeDialog}>
    {#snippet children(picker)}
      {@render picker('Light', [['day', 'Day'], ['night', 'Night']], choice, value => choice = value)}
    {/snippet}
  </StatsPanel>
{/if}
