import { coversYear, type createCalendar, type YearScope, type Years } from '@/core/place.js'
import type {
  Arrival,
  Bearing,
  Facade,
  Pin,
  Point,
  SpatialPoint,
  Volume,
} from '@/core/spatial/coordinates.js'

export type Landmark<MapId> = { map: MapId; position: Point; arrival: Arrival }
type Shape<MapId> = {
  map: MapId
  position?: Point
} & (Bearing | Facade | { kind: 'bounds'; volumes: readonly Volume[] })
export type Feature<MapId, Year> = Shape<MapId> & { year?: YearScope<Year> }

type MapDefinition<Year extends string> = {
  years: Years<Year>
  project?(point: Point): Pin
}

type Location<MapId, Year> = {
  floor: string
  site(year: Year, portrait: boolean): Landmark<MapId>
}

// A map owns a coordinate system. A destination in that map can have fewer
// reconstructions than the map as a whole.
export function createSpatial<
  Year extends string,
  MapId extends string,
  Locations extends Record<string, Location<NoInfer<MapId>, NoInfer<Year>>>,
  FeatureId extends string = never,
>(
  place: {
    calendar: ReturnType<typeof createCalendar<Year>>
    locations: Locations
    locationYear(id: keyof Locations & string, selected: Year): Year
  },
  maps: Record<MapId, MapDefinition<NoInfer<Year>>>,
  featureAt?: (id: FeatureId) => Feature<NoInfer<MapId>, NoInfer<Year>> | undefined
) {
  type Id = keyof Locations & string
  const { locations, calendar } = place

  function mapYear(map: MapId, selected: Year) {
    return calendar.yearAt(maps[map].years, selected)
  }

  function point(map: MapId, selected: Year, { x, y, z }: Point): SpatialPoint<MapId, Year> {
    return { map, year: mapYear(map, selected), x, y, z }
  }

  function project(position: Point & { map: MapId }) {
    return maps[position.map].project?.(position) ?? { x: position.x, top: position.z }
  }

  function isDestination(id: Id | FeatureId): id is Id {
    return Object.hasOwn(locations, id)
  }

  // Keep the destination-specific fields (such as a camera target) when
  // resolving a known ID. A feature can be absent in the selected era.
  function resolve<K extends Id>(
    id: K,
    selected: Year,
    portrait?: boolean
  ): ReturnType<Locations[K]['site']> & { year: Year; floor: Locations[K]['floor'] }
  function resolve(id: FeatureId, selected: Year): (Shape<MapId> & { year: Year }) | undefined
  function resolve(id: Id | FeatureId, selected: Year, portrait = false) {
    if (isDestination(id)) {
      const year = place.locationYear(id, selected)
      const location = locations[id]
      return { ...location.site(year, portrait), year, floor: location.floor }
    }
    const feature = featureAt?.(id)
    if (!feature) return
    const year = mapYear(feature.map, selected)
    if (!coversYear(feature.year, year)) return
    return { ...feature, year }
  }

  return { resolve, point, project, mapYear }
}

// Compile in declaration order once. The walking loop checks only the
// chosen floor, even where two levels occupy the same X and Z.
export function floorLocator<Id extends string, Floor extends string, Position>(
  locations: Record<Id, { floor: Floor; inside: 'default' | ((position: Position) => boolean) }>,
  floor: NoInfer<Floor>
) {
  const zones: { id: Id; inside(position: Position): boolean }[] = []
  let fallback: Id | undefined
  for (const id in locations) {
    const location = locations[id]
    if (location.floor !== floor) continue
    if (location.inside !== 'default') zones.push({ id, inside: location.inside })
    else if (fallback === undefined) fallback = id
    else throw new Error(`Multiple default destinations on ${floor}`)
  }
  if (fallback === undefined) throw new Error(`Missing default destination on ${floor}`)
  const defaultId = fallback
  return (position: Position) => {
    for (const zone of zones) if (zone.inside(position)) return zone.id
    return defaultId
  }
}
