<script lang="ts">
  import { getBusy, rooms, roomTitle, shopActions, shopIds } from '@/starter/place.ts'
  import { ContextPrompt, Destinations, HistoryDialog } from '@/svelte'

  const first = getBusy.locations[getBusy.start]
  const arrival = getBusy.arrival(getBusy.start, getBusy.calendar.years[0])
  const name = 'GET BUSY'
  const movement = [
    { code: 'KeyA', label: 'Turn left', icon: '↶' },
    { code: 'KeyW', label: 'Walk forward', icon: '↑' },
    { code: 'KeyS', label: 'Walk back', icon: '↓' },
    { code: 'KeyD', label: 'Turn right', icon: '↷' },
  ]
</script>

<canvas aria-label={name} aria-describedby="touchHelp keyboardHelp" tabindex="0"></canvas>
<header>
  <div><small>{name}</small><h1 aria-live="polite">{roomTitle(arrival)}</h1></div>
  <nav aria-label="Visit">
    <Destinations destinations={rooms} current={getBusy.start} />
  </nav>
  <div class="preferences">
    <label>Preferred year
      <select aria-keyshortcuts="Y">
        {#each getBusy.calendar.years as year (year)}
          <option value={year}>{year}</option>
        {/each}
      </select>
      <svg aria-hidden="true" width="12" height="8" viewBox="0 0 12 8">
        <path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor"
          stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </label>
    <ContextPrompt id="history" aria-keyshortcuts="I" prompt={{ label: 'History', dialog: 'story' }} />
  </div>
</header>
<HistoryDialog title={first.label} caption={name} paragraphs={[first.history]} />
<footer>
  <output><span id="yearNotice" hidden></span></output>
  <div id="shops" aria-live="polite">
    {#each shopIds as id (id)}
      <ContextPrompt {id} hidden aria-keyshortcuts="E" prompt={shopActions.prompt(id, undefined)}>
        <kbd aria-hidden="true">E</kbd>
      </ContextPrompt>
    {/each}
  </div>
  <div class="movement">
    <span id="touchHelp">Hold the on-screen arrows to move. Swipe to look.</span>
    <span id="keyboardHelp">Walk and turn with WASD or the arrow keys. Drag to look.</span>
    <div id="pad" role="group" aria-label="Movement">
      {#each movement as { code, label, icon } (code)}
        <button data-code={code} aria-label={label}>{icon}</button>
      {/each}
    </div>
  </div>
</footer>
