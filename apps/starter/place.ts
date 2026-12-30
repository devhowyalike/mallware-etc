import {
  type Arrival,
  type Bounds,
  blocked,
  bounds,
  collectActions,
  contextActions,
  createCalendar,
  createSpatial,
  defineFloor,
  definePlace,
  floorLocator,
  type Point,
  radius,
  stairFlight,
  within,
} from '@/core'

export const flight = stairFlight({ steps: 3, tread: 0.35, rise: 0.15 })
export const mainFloor = defineFloor({ eyeHeight: 1.6, height: (_, z) => flight.stepped(-z) })

const hall = bounds(0, 0, 10, 16)
export const shopCenters = [-3.25, 3.25]
export const walls = shopCenters.map((x) => bounds(x, 0, 3.5, 0.3))
// Keep visitors in front of the bins and shelves beside the opening.
export const displays = shopCenters.map((x) => bounds(x, 0.36, 2.9, 0.42))
const obstacles = [...walls, ...displays]

// Aim at the same span that blocks walking. The displays face the atrium.
function shop([left, , right, front]: Bounds, label: string, history: string) {
  return {
    label,
    action: { kind: 'dialog', id: 'story', label, history },
    when: ({ player }: { player: Arrival }) => player.z > front,
    target: { kind: 'facade', axis: 'z', at: front, span: [left, right], maxPitch: 0.6 },
  } as const
}

function room(z: number) {
  const position = { x: 0, y: mainFloor.height(0, z), z }
  return () => ({
    map: 'hall' as const,
    position,
    arrival: { x: 0, y: mainFloor.eyeY(0, z), z, yaw: 0, pitch: 0 },
  })
}

const calendar = createCalendar(['1975', '1999'])
export type Year = (typeof calendar.years)[number]
export type Finish = 'wall' | 'galleryWall' | 'trim' | 'floor' | 'awning'
export const palettes = {
  '1975': {
    description: 'Cream atrium, olive green gallery and orange awnings.',
    colors: {
      wall: 0xf7e7ca,
      galleryWall: 0xa7b882,
      trim: 0x543427,
      floor: 0xd6b48c,
      awning: 0xe54c16,
    },
  },
  '1999': {
    description: 'Off-white atrium, blue gallery and teal awnings.',
    colors: {
      wall: 0xe6f1fa,
      galleryWall: 0x85b8c7,
      trim: 0x42576b,
      floor: 0xc4d0db,
      awning: 0x0088a0,
    },
  },
} satisfies Record<Year, { description: string; colors: Record<Finish, number> }>

export const getBusy = definePlace({
  calendar,
  start: 'atrium',
  locations: {
    atrium: {
      section: 'hall',
      label: 'Atrium',
      years: calendar.years,
      floor: 'main',
      inside: 'default',
      site: room(6),
      history:
        'The atrium opened in 1975 with cream walls, dark brown trim and orange awnings. The 1999 renovation brought pale walls, slate trim, teal awnings and a lighter tile floor.',
      actions: {
        records: shop(
          displays[0],
          'Record shop',
          'The record shop displays ten albums on the wall. You can spot the same five sleeve colors in the wooden bins below.'
        ),
        shoes: shop(
          displays[1],
          'Shoe shop',
          'Follow the colors across the three shelves. The shopkeeper shifts each color one place to the left on the shelf above.'
        ),
      },
    },
    gallery: {
      section: 'hall',
      label: 'Gallery',
      years: calendar.years,
      floor: 'main',
      inside: ({ z }: Point) => z < 0,
      site: room(-2),
      history:
        'The gallery sits three steps above the atrium. In 1999 the walls changed from olive green to blue. The original tile mural stayed in place.',
    },
  },
})
export type Room = keyof typeof getBusy.locations
const shops = collectActions(getBusy.locations)
export type Shop = keyof typeof shops
export const shopIds = Object.keys(shops) as Shop[]
export const shopActions = contextActions(shops)
export const rooms = (Object.keys(getBusy.locations) as Room[]).map((id, index) => ({
  id,
  label: getBusy.locations[id].label,
  shortcut: index + 1,
}))
export function roomTitle({ name, year }: { name: string; year: Year }) {
  return `${name} · ${year}`
}
export const routes = { welcome: ['atrium'], atrium: ['gallery'], gallery: ['atrium'] } as const

export function walkable(x: number, z: number) {
  return within(x, z, radius, hall) && !blocked(x, z, radius, obstacles)
}

export const spatial = createSpatial(getBusy, { hall: { years: calendar.years } })
export const roomAt = floorLocator(getBusy.locations, 'main')
