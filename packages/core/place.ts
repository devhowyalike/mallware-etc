export type Years<Y> = readonly [Y, ...Y[]]

// Artwork and landmarks can outlast one layout. Name a year, list several
// or leave the field out to cover every year.
export type YearScope<Y> = Y | Years<Y>

export function coversYear<Y extends string>(scope: YearScope<Y> | undefined, year: Y) {
  return !scope || (typeof scope === 'string' ? scope === year : scope.includes(year))
}

export function createCalendar<const Y extends string>(
  years: Years<Y>,
  fallback: Partial<Record<NoInfer<Y>, readonly NoInfer<Y>[]>> = {}
) {
  function yearIndex(available: Years<Y>, selected: Y) {
    const exact = available.indexOf(selected)
    if (exact >= 0) return exact
    for (const alternate of fallback[selected] ?? []) {
      const index = available.indexOf(alternate)
      if (index >= 0) return index
    }
    // Keep declaration order for ties.
    let nearest = 0
    for (let i = 1; i < available.length; i++) {
      if (Math.abs(+available[i] - +selected) < Math.abs(+available[nearest] - +selected))
        nearest = i
    }
    return nearest
  }
  function yearAt<T extends Y>(available: Years<T>, selected: Y): T {
    return available[yearIndex(available, selected)]
  }
  return { years, yearIndex, yearAt }
}

type Site<Y extends string, S extends string> = {
  section: S
  years: Years<Y>
  label: string
  yearLabels?: Partial<Record<Y, string>>
}

export type Place<Id extends string, Y extends string, S extends string> = {
  start: Id
  locations: Record<Id, Site<Y, S>>
  sectionOf(id: Id): S
  locationYear(id: Id, selected: Y): Y
}

export function definePlace<
  const Y extends string,
  const L extends Record<string, Site<NoInfer<Y>, string>>,
>({
  calendar,
  locations,
  start,
}: {
  calendar: ReturnType<typeof createCalendar<Y>>
  locations: L
  start: NoInfer<keyof L & string>
}) {
  type Id = keyof L & string
  const sectionOf = (id: Id): L[Id]['section'] => locations[id].section
  const locationYear = (id: Id, selected: Y) => calendar.yearAt(locations[id].years, selected)
  function locationAt(id: Id, selected: Y) {
    const site: Site<Y, string> = locations[id]
    const year = locationYear(id, selected)
    return { year, name: site.yearLabels?.[year] ?? site.label }
  }
  function arrival(destination: Id, preferred: Y) {
    return { destination, preferred, ...locationAt(destination, preferred) }
  }
  return { calendar, locations, start, sectionOf, locationYear, locationAt, arrival }
}
