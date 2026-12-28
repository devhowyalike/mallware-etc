<script lang="ts">
  import History from '@/svelte/History.svelte'

  let {
    id = 'story', title, caption, paragraphs, closeLabel = 'Close', dialog = $bindable(),
  }: {
    id?: string
    title: string
    caption?: string
    paragraphs: readonly string[]
    closeLabel?: string
    dialog?: HTMLDialogElement
  } = $props()
  const titleId = $derived(id + 'Title')
</script>

<dialog {id} bind:this={dialog} aria-labelledby={titleId}>
  {#if caption}<small>{caption}</small>{/if}
  <h2 id={titleId}>{title}</h2>
  <History {paragraphs} />
  <form method="dialog"><button>{closeLabel}</button></form>
</dialog>
