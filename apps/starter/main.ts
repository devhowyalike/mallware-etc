import { building } from '@/starter/building.ts'
import { starterControls } from '@/starter/controls.ts'
import {
  getBusy,
  rooms,
  roomTitle,
  routes,
  type Shop,
  shopActions,
  shopIds,
} from '@/starter/place.ts'
import { createDialogs } from '@/svelte'
import { createWalkthrough } from '@/three'

const canvas = document.querySelector('canvas')!
const heading = document.querySelector('h1')!
const picker = document.querySelector('select')!
const dialog = document.querySelector('dialog')!
const dialogs = createDialogs<'story'>()
dialogs.modal(dialog, { id: 'story' })

function setText(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text
}

let shop: Shop | undefined
const tour = createWalkthrough({
  canvas,
  place: building,
  update(seconds) {
    controls.update(seconds)
  },
  onArrival(arrival, previous) {
    updateShop()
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
function story({ label, history }: { label: string; history: string }) {
  setText(dialog.querySelector('h2')!, label)
  setText(dialog.querySelector('p')!, history)
  controls.reset()
  dialogs.showModal('story')
}
function history() {
  story(getBusy.locations[tour.state.current])
}
document.getElementById('history')?.addEventListener('click', history)

// The shell renders each prompt once. Only a change of target updates the DOM.
function updateShop() {
  const next = shopActions.select(tour)
  if (next === shop) return
  if (shop) {
    const prior = document.getElementById(shop)!
    if (prior === document.activeElement) canvas.focus()
    prior.hidden = true
  }
  if (next) document.getElementById(next)!.hidden = false
  shop = next
}
function inspect() {
  shopActions.activate(shop, story)
  return shop !== undefined
}
for (const id of shopIds) document.getElementById(id)!.addEventListener('click', inspect)

const controls = starterControls(canvas, {
  advance(forward, turn, tilt) {
    tour.advance(forward, turn, tilt)
    updateShop()
  },
  activeModal: dialogs.activeModal,
  history,
  inspect,
  visit: tour.visit,
  cycle() {
    canvas.focus()
    picker.selectedIndex = (picker.selectedIndex + 1) % picker.length
    void changeYear()
  },
  nextRoom: () => tour.visit(routes[tour.state.current][0]),
  loading: () => tour.state.loading,
})
