<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import type { ActionPrompt } from '@/core/context-actions.js'

  let { prompt, children, disabled, ...button }: Omit<HTMLButtonAttributes, 'aria-haspopup' | 'aria-controls'> & {
    prompt?: ActionPrompt
    children?: Snippet
  } = $props()

  // Keep the last label during an application's exit transition.
  let lastLabel = $state<string>()
  $effect(() => {
    if (prompt) lastLabel = prompt.label
  })
</script>

<button type="button" {...button} disabled={!prompt || disabled}
  aria-haspopup={prompt?.dialog ? 'dialog' : undefined} aria-controls={prompt?.dialog}>
  {@render children?.()}{prompt?.label ?? lastLabel}
</button>
