<script lang="ts" generics="Year extends string">
  type Preview = { year: Year; image: string; caption: string; description: string }
  let { dialog, view, choose, immediate = false, selected, title }: {
    dialog: string
    immediate?: boolean
    selected?: Year
    view: { choices: readonly Preview[]; current: Preview }
    choose: (year: Year) => void
    title?: string
  } = $props()
  const heading = $derived(dialog + 'Year')
  const { choices, current } = $derived(view)
</script>

<div class={['year-picker', { departure: immediate, leaving: immediate && selected }]}>
  <div class="year-heading">
    <h3 id={heading}>{title ?? (immediate ? 'Choose a Year to Visit' : 'Choose a year')}</h3>
  </div>
  <div class="eras" role="group" aria-labelledby={heading}>
    <!-- Locations share years, and years can share a picture. Key each preview by both. -->
    {#each choices as { year, image, caption } (year + image)}
      <button data-year={year} class={{ chosen: immediate && selected === year }} aria-pressed={immediate ? undefined : current.year === year} onclick={() => choose(year)}>
        <img alt="" width="246" height="110" decoding="async" src={image} />
        <strong>{year}</strong>
        {#if immediate}<span class="year-caption">{caption}</span>{/if}
      </button>
    {/each}
  </div>
  {#if !immediate}
    <p class="year-description" aria-live="polite" aria-atomic="true"><span>{current.description}</span></p>
  {/if}
</div>
