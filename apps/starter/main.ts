import { building } from '@/starter/building.ts'
import { starterControls } from '@/starter/controls.ts'
import { getBusy, rooms, roomTitle, routes } from '@/starter/place.ts'
import { createWalkthrough } from '@/three'

const canvas = document.querySelector('canvas')!
const heading = document.querySelector('h1')!
const picker = document.querySelector('select')!
const dialog = document.querySelector('dialog')!

function setText(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text
}

const tour = createWalkthrough({
  canvas,
  place: building,
  update(seconds) {
    controls.update(seconds)
  },
  onArrival(arrival, previous) {
    setText(heading, roomTitle(arrival))
    const id = arrival.destination
    if (previous === id) return
    document.getElementById(previous)?.removeAttribute('aria-current')
    document.getElementById(id)?.setAttribute('aria-current', 'location')
  },
})
for (const { id } of rooms)
  document.getElementById(id)?.addEventListener('click', () => tour.visit(id))
function changeYear() {
  void tour.setYear(getBusy.calendar.years[picker.selectedIndex])
}
// A native select can show a focus ring after a click as well as after a key.
let pointerPick = false
picker.onpointerdown = () => {
  pointerPick = true
}
picker.onkeydown = picker.onblur = () => {
  pointerPick = false
}
picker.onchange = () => {
  if (pointerPick) canvas.focus()
  void changeYear()
}
function history() {
  const site = getBusy.locations[tour.state.current]
  setText(dialog.querySelector('h2')!, site.label)
  setText(dialog.querySelector('p')!, site.history)
  controls.reset()
  dialog.showModal()
}
document.getElementById('history')?.addEventListener('click', history)
const controls = starterControls(canvas, tour, {
  dialog,
  history,
  visit: tour.visit,
  cycle() {
    canvas.focus()
    picker.selectedIndex = (picker.selectedIndex + 1) % picker.length
    void changeYear()
  },
  nextRoom: () => tour.visit(routes[tour.state.current][0]),
  loading: () => tour.state.loading,
})
