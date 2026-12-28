<script lang="ts" generics="Destination extends { id: string; label: string; shortcut: number }">
  import type { Snippet } from 'svelte'
  import type { HTMLButtonAttributes } from 'svelte/elements'

  type Id = Destination['id']
  let {
    destinations, current, prefix = '', showShortcuts = false, events, extra,
  }: {
    destinations: readonly Destination[]
    current?: Id
    prefix?: string
    showShortcuts?: boolean
    events?: (id: Id) => HTMLButtonAttributes
    extra?: Snippet<[Destination]>
  } = $props()
</script>

{#each destinations as destination (destination.id)}
  <button id={prefix + destination.id} aria-current={current === destination.id ? 'location' : undefined}
    {...events?.(destination.id)} aria-keyshortcuts={String(destination.shortcut)}>
    {#if showShortcuts}<kbd aria-hidden="true">{destination.shortcut}</kbd><span>{destination.label}</span>{:else}{destination.label}{/if}
  </button>{@render extra?.(destination)}
{/each}
