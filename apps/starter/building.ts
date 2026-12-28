import { download, fileSource, sharedLoad } from '@/core'
import { buildHall } from '@/starter/hall.ts'
import mural from '@/starter/mural.json?url&no-inline'
import {
  getBusy,
  mainFloor,
  type Room,
  roomAt,
  routes,
  spatial,
  walkable,
  type Year,
} from '@/starter/place.ts'
import type { WalkthroughPlace } from '@/three'

export const building = {
  ...getBusy,
  spatial,
  routes,
  walkable,
  eyeY: mainFloor.eyeY,
  locate: roomAt,
  build({ network, invalidate, signal }) {
    const hall = buildHall()
    let layout: Year | undefined
    const open = fileSource(network)
    const artwork = sharedLoad(async () => {
      const colors = await open(
        mural,
        async (_, bytes) => JSON.parse(await bytes!.text()) as number[]
      )
      if (signal.aborted) return
      hall.paint(colors)
      invalidate()
    })
    return {
      scene: hall.scene,
      sections: {
        hall: {
          jobs: () => [],
          detailJobs: (id) =>
            id === 'gallery' && !artwork.request ? [{ key: mural, run: download(mural) }] : [],
          ready: (year) => layout === year,
          async prepare(year) {
            hall.apply(year)
            layout = year
          },
        },
      },
      enter({ destination }) {
        // A blank panel remains usable after a failure. A return visit retries it.
        if (destination === 'gallery') void artwork.load().catch(() => {})
      },
      dispose: hall.dispose,
    }
  },
} satisfies WalkthroughPlace<Room, Year, 'hall'>
