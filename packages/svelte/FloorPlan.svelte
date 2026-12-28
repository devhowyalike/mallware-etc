<script lang="ts" generics="Id extends string">
  import type { Snippet } from 'svelte'
  import type { SVGAttributes } from 'svelte/elements'

  type Pin = { id: Id; label: string; shortcut: number; x: number; top: number }
  type Marker = { x: number; top: number; angle: number; labelX: number; labelY: number }
  let {
    viewBox, pins, marker, markerText = 'You are here', prefix = '', events, artwork,
  }: {
    viewBox: string
    pins: readonly Pin[]
    marker?: Marker
    markerText?: string
    prefix?: string
    events?: (id: Id) => SVGAttributes<SVGGElement>
    artwork?: Snippet<[Snippet<[number, string]>]>
  } = $props()
</script>

<svg id="{prefix}floorplan" {viewBox}>
  {#snippet pin(shortcut: number, label: string)}
    <title>{label}</title>
    <use href="#{prefix}pinShape"/>
    <text y=".39" text-anchor="middle" font-size="1.1" font-weight="700">{shortcut}</text>
  {/snippet}

  <defs>
    <g id="{prefix}pinShape">
      <circle r="2.5" fill="transparent"/>
      <circle r=".94" fill="var(--yellow)" stroke="var(--ink)" stroke-width=".09"/>
    </g>
  </defs>
  {@render artwork?.(pin)}
  {#if marker}
    <g id="{prefix}marker" transform={`translate(${marker.x} ${marker.top})`} pointer-events="none" aria-hidden="true">
      <g id="{prefix}markerLabel" transform={`translate(${marker.labelX} ${marker.labelY})`}>
        <rect x="-9" y="-2.2" width="18" height="4.4" rx="2.2" fill="var(--yellow)"/>
        <text y=".84" text-anchor="middle" font-size="2.45" font-weight="700" fill="var(--ink)">{markerText}</text>
      </g>
      <circle r="2.35" fill="#e89f32" opacity=".32"/>
      <circle r="1.35" fill="#edae43" stroke="#fffaf0" stroke-width=".3"/>
      <path id="{prefix}headingArrow" transform={`rotate(${marker.angle})`} d="M0-3.6 1.2-1.45 0-1.86-1.2-1.45Z" fill="#995314" stroke="#fffaf0" stroke-width=".22"/>
    </g>
  {/if}
  <g id="{prefix}pins" aria-hidden="true">
    {#each pins as { id, shortcut, label, x, top } (id)}
      <g id="{prefix}pin-{id}" transform="translate({x} {top})" {...events?.(id)}>
        {@render pin(shortcut, label)}
      </g>
    {/each}
  </g>
</svg>
