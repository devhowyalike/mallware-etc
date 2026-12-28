<script lang="ts">
  import type { Snippet } from 'svelte'

  type Failure = { id?: string; title: string; message: string }
  let { id = 'loading', initial, messages, startup, graphics, children }: {
    id?: string
    initial: string
    messages: readonly string[]
    startup: Failure
    graphics: Failure
    children: Snippet
  } = $props()
</script>

<div {id} role="status" hidden>
  <template id={startup.id ?? 'startupError'}>
    <h2>{startup.title}</h2>
    <p>{startup.message}</p>
  </template>
  <template id={graphics.id ?? 'graphicsError'}>
    <h2>{graphics.title}</h2>
    <p>{graphics.message}</p>
  </template>
  <div class="spinner" aria-hidden="true"></div>
  <div class="loading-progress" aria-hidden="true" hidden></div>
  <h2>{@render children()}</h2>
  <div class="loading-phrases" style:--count={messages.length + 1}>
    <span>{initial}</span>
    {#each messages as message, index}
      <span aria-hidden="true" style:--slot={index + 1}>{message}</span>
    {/each}
  </div>
  <script>
    // Shuffle the follow-up messages before the walkthrough downloads.
    {
      const phrases = document.currentScript.parentElement.querySelectorAll('.loading-phrases span[aria-hidden="true"]')
      for (let i = phrases.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const text = phrases[i].textContent
        phrases[i].textContent = phrases[j].textContent
        phrases[j].textContent = text
      }
    }
  </script>
</div>
