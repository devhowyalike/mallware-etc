import { coversYear, scopeYears, type YearScope } from '@/core/place.js'

// Policies describe when a consumer needs an asset. Renderer adapters
// handle visibility, binding and GPU preparation.
export type AssetPolicy<Name extends string, Year extends string> = {
  name: Name
  year?: YearScope<Year>
  idle: 'none' | 'download' | 'warm'
  arrival: 'await' | 'progressive'
  switch: 'await' | 'visible' | 'progressive'
}

export function assetPlan<
  Id extends string,
  Floor extends string,
  Name extends string,
  Year extends string,
>(
  locations: Record<Id, { floor: Floor; assets?: readonly AssetPolicy<Name, Year>[] }>,
  floors: Record<Floor, readonly AssetPolicy<Name, Year>[]>,
  localYear: (id: Id, year: Year) => Year
) {
  type Asset = AssetPolicy<Name, Year>
  const background = new Map<Name, Year | undefined>()
  const byLocation = new Map<Id, Asset[]>()
  // Location jobs precede shared floor jobs. Offer each owner once, with the
  // first year of a list.
  function offer(assets: readonly Asset[]) {
    for (const { name, idle, year } of assets) {
      const first = scopeYears(year)?.[0]
      if (idle !== 'none' && !background.has(name)) background.set(name, first)
    }
  }
  for (const id of Object.keys(locations) as Id[]) {
    const { floor, assets = [] } = locations[id]
    offer(assets)
    byLocation.set(id, [...assets, ...floors[floor]])
  }
  for (const floor of Object.keys(floors) as Floor[]) offer(floors[floor])

  function at(id: Id, selected: Year) {
    const year = localYear(id, selected)
    return byLocation.get(id)!.filter((asset) => coversYear(asset.year, year))
  }

  function required(
    id: Id,
    selected: Year,
    phase: 'arrival' | 'switch',
    visible?: (name: Name) => boolean
  ) {
    return at(id, selected).filter((asset) => {
      const policy = asset[phase]
      return policy === 'await' || (policy === 'visible' && visible?.(asset.name))
    })
  }

  // A floor can warm resources belonging to its rooms as well as shared
  // assets. Only the target location can turn one into a visit dependency.
  function area(floor: Floor, year: Year) {
    const assets = [...floors[floor]]
    for (const location of Object.values<{ floor: Floor; assets?: readonly Asset[] }>(locations)) {
      if (location.floor === floor && location.assets) assets.push(...location.assets)
    }
    return areaAssets(assets, year)
  }

  return { at, required, background, area }
}

// A scene may prepare a different year's resources without applying that
// layout. Keep GPU work in the caller's frame scheduler.
export function areaAssets<Name extends string, Year extends string>(
  assets: readonly AssetPolicy<Name, Year>[],
  year: Year
) {
  const active = new Set<Name>()
  const idle = new Set<Name>()
  for (const asset of assets) {
    if (coversYear(asset.year, year)) active.add(asset.name)
    else if (asset.idle === 'warm') idle.add(asset.name)
  }
  // A name can be declared more than once. Visible work takes priority.
  return { active: [...active], idle: [...idle].filter((name) => !active.has(name)) }
}

// Visible demand and speculation can overlap. A failed optional asset stays
// on its fallback until a later visit. Keep successful and pending work.
export function visitAsset(load: () => Promise<void>, onFailure: (error: unknown) => void) {
  let request: Promise<void> | undefined
  let state: 'pending' | 'ready' | 'failed' = 'pending'
  function preload() {
    request ??= load().then(
      () => {
        state = 'ready'
      },
      (error) => {
        state = 'failed'
        onFailure(error)
      }
    )
    return request
  }
  return {
    preload,
    ready: () => state === 'ready',
    beginVisit() {
      if (state !== 'failed') return
      state = 'pending'
      request = undefined
    },
  }
}
