<script lang="ts">
  import { getBusy, rooms, roomTitle } from '@/starter/place.ts'
  import { Destinations, HistoryDialog } from '@/svelte'

  const first = getBusy.locations[getBusy.start]
  const arrival = getBusy.arrival(getBusy.start, getBusy.calendar.years[0])
  const name = 'GET BUSY'
</script>

<header>
  <div><small>{name}</small><h1 aria-live="polite">{roomTitle(arrival)}</h1></div>
  <nav aria-label="Visit">
    <Destinations destinations={rooms} current={getBusy.start} />
  </nav>
  <div>
    <label>Preferred year
      <select aria-keyshortcuts="Y">
        {#each getBusy.calendar.years as year}
          <option value={year}>{year}</option>
        {/each}
      </select>
    </label>
    <button id="history" aria-keyshortcuts="I">History</button>
  </div>
</header>
<HistoryDialog title={first.label} caption={name} paragraphs={[first.history]} />
