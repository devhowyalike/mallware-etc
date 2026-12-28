<script lang="ts" generics="Year extends string">
  let {
    paragraphs, next, choose, hint, switchLabel = 'Switch to',
  }: {
    paragraphs: readonly string[]
    next?: Year
    choose?: (year: Year) => void
    switchLabel?: string
    hint?: string
  } = $props()
</script>

{#each paragraphs as paragraph}
  <p>{paragraph}</p>
{/each}
{#if next && choose}
  <p>
    <button data-year={next} onclick={() => next && choose?.(next)}>{switchLabel} {next} <span aria-hidden="true">→</span></button>
    {hint ?? ''}
  </p>
{/if}
