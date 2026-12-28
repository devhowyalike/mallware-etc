import { createCalendar, definePlace, type Routes, type Section } from '@/core'

// The reading rooms share one scene. The other three sections can be loaded independently.
const calendar = createCalendar(['1920', '1950', '1980'])
const library = { section: 'library', years: ['1920', '1980'] } as const
export const museum = definePlace({
  calendar,
  start: 'lobby',
  locations: {
    lobby: { label: 'Lobby', section: 'foyer', years: calendar.years },
    maps: { ...library, label: 'Maps' },
    books: { ...library, label: 'Books' },
    dome: { label: 'Dome', section: 'tower', years: ['1950', '1980'] },
    garden: { label: 'Garden', section: 'grounds', years: ['1920'] },
  },
})

export type Room = keyof typeof museum.locations
export type Year = (typeof calendar.years)[number]
export type MuseumSection = Section<Room, Year>

export const routes = {
  welcome: ['lobby', 'maps', 'books', 'dome'],
  lobby: ['maps', 'books', 'garden', 'dome'],
  maps: ['books', 'lobby'],
  books: ['maps'],
  dome: ['books', 'lobby'],
  garden: ['lobby', 'dome'],
} as const satisfies Routes<Room>

function emptySection(): MuseumSection {
  return { jobs: () => [], ready: () => false, prepare: async () => {} }
}

export function museumSections() {
  return {
    foyer: emptySection(),
    library: emptySection(),
    grounds: emptySection(),
    tower: emptySection(),
  }
}
