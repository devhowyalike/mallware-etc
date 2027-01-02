// Vite loads this fixture in Chrome using the same aliases and modules as
// GET BUSY. Each walkthrough receives its own canvas and runtime state.
import {
  AmbientLight,
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from 'three'
import { createSpatial, definePlace, lazySection } from '@/core'
import { building } from '@/starter/building.ts'
import { createWalkthrough, prepareMeshes, prepareOtherYears } from '@/three'

function createCanvas() {
  const canvas = document.body.appendChild(document.createElement('canvas'))
  canvas.style.cssText = 'width:160px;height:100px'
  return canvas
}

export function textureSlices() {
  const renderer = new WebGLRenderer()
  const camera = new PerspectiveCamera()
  const scene = new Scene()
  const map = new DataTexture(new Uint8Array([32, 64, 128, 255]), 1, 1)
  const panel = new Mesh(undefined, new MeshBasicMaterial({ map }))
  function prepare() {
    return [...prepareMeshes(renderer, scene, camera, [panel])].filter((step) => step === map)
      .length
  }
  try {
    map.needsUpdate = true
    const cold = prepare()
    const warm = prepare()
    map.needsUpdate = true
    const changed = prepare()
    map.dispose()
    const disposed = prepare()
    return { cold, warm, changed, disposed, reused: prepare() }
  } finally {
    map.dispose()
    panel.material.dispose()
    renderer.dispose()
  }
}

// Count what a first switch still links, with and without the preparation,
// then again after a lost context.
export async function otherYears(prepared: boolean) {
  const renderer = new WebGLRenderer()
  const camera = new PerspectiveCamera()
  const map = new DataTexture(new Uint8Array([32, 64, 128, 255]), 1, 1)
  map.needsUpdate = true
  const loader = lazySection(
    () => [],
    async () => {
      const scene = new Scene()
      const now = new Mesh(new PlaneGeometry(), new MeshBasicMaterial())
      const before = new Mesh(new PlaneGeometry(), new MeshLambertMaterial({ map }))
      for (const sign of [now, before]) sign.position.z = -5
      before.visible = false
      scene.add(new AmbientLight(), now, before)
      return { scene, now, before }
    }
  )
  const { scene, now, before } = await loader.load()
  if (prepared)
    prepareOtherYears(loader, {
      renderer,
      steps: () => prepareMeshes(renderer, scene, camera, [before]),
    })
  const gl = renderer.getContext()
  const link = gl.linkProgram.bind(gl)
  let links = 0
  gl.linkProgram = (program) => {
    links++
    link(program)
  }
  async function idle() {
    const start = links
    for (let i = 0; i < 60; i++) {
      loader.section.prepareYears?.()
      await new Promise(requestAnimationFrame)
    }
    return links - start
  }
  function choose(previous: boolean) {
    const start = links
    now.visible = !previous
    before.visible = previous
    renderer.render(scene, camera)
    return { links: links - start, triangles: renderer.info.render.triangles }
  }
  async function visit() {
    return { arrival: choose(false), idle: await idle(), change: choose(true) }
  }
  try {
    const first = await visit()
    const extension = gl.getExtension('WEBGL_lose_context')!
    const event = (name: string) =>
      new Promise((resolve) => renderer.domElement.addEventListener(name, resolve, { once: true }))
    const lost = event('webglcontextlost')
    extension.loseContext()
    await lost
    const during = await idle()
    const restored = event('webglcontextrestored')
    extension.restoreContext()
    await restored
    return { first, during, second: await visit() }
  } finally {
    renderer.dispose()
  }
}

export async function overlappingVisits() {
  const a = createWalkthrough({ canvas: createCanvas(), place: building })
  void (() => {
    // @ts-expect-error This walkthrough owns the GET BUSY rooms.
    void a.visit('fountain')
    // @ts-expect-error The calendar only includes 1975 and 1999.
    void a.setYear('1968')
  })
  let fail = true,
    waiting = false,
    disposed = 0,
    progress = 0,
    errors = 0
  const gate = Promise.withResolvers<void>()
  // Force a layout change on entry to exercise failure and retry at a doorway.
  const singleYearGallery = definePlace({
    calendar: building.calendar,
    start: building.start,
    locations: {
      ...building.locations,
      gallery: { ...building.locations.gallery, years: ['1999'] },
    },
  })
  const b = createWalkthrough({
    canvas: createCanvas(),
    place: {
      ...building,
      ...singleYearGallery,
      spatial: createSpatial(singleYearGallery, { hall: { years: building.calendar.years } }),
      build(ctx) {
        const model = building.build(ctx)
        const hall = model.sections.hall
        return {
          ...model,
          dispose() {
            disposed++
            model.dispose()
          },
          sections: {
            hall: {
              ...hall,
              async prepare(year, current) {
                if (year === '1999' && fail) {
                  fail = false
                  throw new Error('temporary failure')
                }
                if (waiting) await gate.promise
                if (current?.()) await hall.prepare(year)
              },
            },
          },
        }
      },
    },
    onError() {
      errors++
    },
  })
  await Promise.all([a.ready, b.ready])
  b.subscribe(() => progress++)
  const failed = await b.setYear('1999')
  const afterFailure = [failed, b.preferred, b.state.failed, errors]
  fail = true
  const failure = Promise.withResolvers<void>()
  const stop = b.subscribe(({ failed, loading }) => {
    if (failed === 'gallery' && !loading) failure.resolve()
  })
  b.advance(8, 0)
  await failure.promise
  stop()
  const held = progress
  for (let i = 0; i < 12; i++) b.advance(8, 0)
  const blocked = [b.player.z, b.state.current, b.state.failed, progress - held]
  const recovered = await b.setYear('1999')
  await a.visit('gallery')
  const active = [
    recovered,
    a.preferred,
    a.state.current,
    b.preferred,
    b.state.current,
    b.state.failed ?? null,
  ]
  await a.visit('atrium')
  const entered = Promise.withResolvers<void>()
  const unsubscribe = a.subscribe(({ current }) => {
    if (current === 'gallery') entered.resolve()
  })
  a.advance(8, 0)
  await entered.promise
  unsubscribe()
  const crossing = [a.state.current, a.player.z, b.player.z]
  waiting = true
  const stale = b.setYear('1975')
  const newest = await b.visit('gallery')
  // Neither replacing a request nor disposing the tour should wait for
  // the stalled download. The section will finish after gate.resolve().
  const superseded = [newest, await stale, b.state.current, b.preferred]
  await b.visit('atrium')
  const pending = b.setYear('1975')
  const loading = b.state.loading
  b.dispose()
  b.dispose()
  const prior = progress
  const cancelled = await pending
  gate.resolve()
  const later = await b.visit('gallery')
  const retired = [loading, cancelled, later, disposed, progress - prior, b.state.loading]
  a.dispose()
  return { afterFailure, blocked, active, crossing, superseded, retired }
}

export async function scheduledDraws() {
  const canvas = createCanvas()
  // A place can start work before it has finished building the scene.
  // A construction error must retire that work even without a tour handle.
  let aborted = false
  try {
    createWalkthrough({
      canvas,
      place: {
        ...building,
        build({ signal }) {
          signal.addEventListener('abort', () => {
            aborted = true
          })
          throw new Error('missing scene')
        },
      },
    })
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'missing scene') throw error
  }
  let mounted = false
  let firstArrival = false
  const tour = createWalkthrough({
    canvas,
    place: {
      ...building,
      build(context) {
        const model = building.build(context)
        // The initial scene is ready before the framework plans its first visit.
        void model.sections.hall.prepare('1975')
        return model
      },
    },
    onArrival() {
      firstArrival = mounted
    },
  })
  mounted = true
  const ready = await tour.ready
  async function frames() {
    // Allow one observer pass followed by a requested animation frame.
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    return tour.stats.frame
  }
  const initial = await frames()
  const idle = await frames()
  tour.advance(0, 0.1)
  tour.invalidate()
  tour.invalidate()
  const moved = await frames()
  canvas.style.width = '200px'
  const resized = await frames()
  tour.invalidate()
  tour.dispose()
  tour.advance(1, 0)
  const done = await frames()
  return { aborted, ready, firstArrival, initial, idle, moved, resized, done }
}
