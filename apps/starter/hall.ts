import {
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Scene,
} from 'three'
import { sceneLayout } from '@/core'
import { type Finish, flight, palettes, shopCenters, walls, type Year } from '@/starter/place.ts'
import { hallMaterial } from '@/starter/shading.ts'
import { type Box, storefronts } from '@/starter/storefronts.ts'
import { cachedFrustum, trimInstanceTail } from '@/three'

export function buildHall() {
  const scene = new Scene()
  // Light each side of a box differently so walls, risers and beams stay distinct.
  const sun = new DirectionalLight(0xfff1dc, 1.6)
  sun.position.set(-2, 3, 4)
  scene.add(new HemisphereLight(0xfffaf0, 0xc9a98a, 2.1), sun)
  const cube = new BoxGeometry()
  const material = hallMaterial()
  const matrix = new Matrix4()
  const color = new Color()
  // One batch per room so the room behind the visitor can be culled.
  function batch(capacity: number) {
    const boxes = new InstancedMesh(cube, material, capacity)
    boxes.count = 0
    scene.add(boxes)
    const finishes = new Map<Finish, number[]>()
    const box: Box = (x, y, z, w, h, d, tint) => {
      const index = boxes.count++
      boxes.setMatrixAt(index, matrix.makeScale(w, h, d).setPosition(x, y, z))
      if (typeof tint === 'number') boxes.setColorAt(index, color.setHex(tint))
      else {
        const indices = finishes.get(tint)
        if (indices) indices.push(index)
        else finishes.set(tint, [index])
      }
    }
    function recolor(colors: Record<Finish, number>) {
      for (const [finish, indices] of finishes) {
        color.setHex(colors[finish])
        for (const index of indices) boxes.setColorAt(index, color)
      }
      if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true
    }
    return { boxes, box, recolor }
  }
  const atrium = batch(291)
  const gallery = batch(10 + flight.steps)
  const layout = sceneLayout<Year, typeof palettes>(() => palettes)
  function configure(year: Year, profile: typeof palettes) {
    const { colors } = profile[year]
    atrium.recolor(colors)
    gallery.recolor(colors)
  }
  for (const { box, side, wall } of [
    { box: atrium.box, side: 1, wall: 'wall' },
    { box: gallery.box, side: -1, wall: 'galleryWall' },
  ] as const) {
    box(0, 4.1, 4 * side, 10, 0.2, 8, 'wall')
    box(0, 2, 8.1 * side, 10, 4, 0.2, wall)
    for (const x of [-5.1, 5.1]) box(x, 2, side * 4, 0.2, 4, 8, wall)
    for (let i = 0; i < 5; i++) {
      box(0, 3.9, side * (i * 1.55 + 0.7), 10, 0.2, 0.22, 'trim')
    }
  }
  atrium.box(0, -0.1, 4, 10, 0.2, 8, 'floor')
  for (const [left, , right] of walls) {
    const x = (left + right) / 2
    atrium.box(x, 2, 0, right - left, 4, 0.3, 'wall')
  }
  atrium.box(0, 3.55, 0, 3, 0.9, 0.3, 'trim')
  storefronts(atrium.box, shopCenters)
  // The landing is the final tread. Share rise and run with the walking surface.
  const landing = (flight.steps - 1) * flight.tread
  const bottom = -0.2
  gallery.box(
    0,
    (flight.height + bottom) / 2,
    -(8 + landing) / 2,
    10,
    flight.height - bottom,
    8 - landing,
    'floor'
  )
  for (let i = 1; i < flight.steps; i++) {
    const h = i * flight.rise
    gallery.box(0, h / 2, -(i - 0.5) * flight.tread, 10, h, flight.tread, 'wall')
  }
  gallery.box(0, 2, -7.95, 5, 2.7, 0.1, 'wall')
  const mural = batch(45)
  // Room spheres overlap at the doorway. Test the tighter boxes first, then
  // skip trailing storefront instances when the visitor looks away.
  atrium.boxes.computeBoundingBox()
  gallery.boxes.computeBoundingBox()
  trimInstanceTail(atrium.boxes)
  scene.onBeforeRender = (_, __, camera) => {
    const frustum = cachedFrustum(camera)
    atrium.boxes.visible = frustum.intersectsBox(atrium.boxes.boundingBox!)
    gallery.boxes.visible = frustum.intersectsBox(gallery.boxes.boundingBox!)
    mural.boxes.visible =
      !!mural.boxes.boundingBox && frustum.intersectsBox(mural.boxes.boundingBox)
  }
  function paint(palette: number[]) {
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 5; j++) {
        mural.box(
          (i - 4) * 0.5,
          2 + (j - 2) * 0.48,
          -7.87,
          0.47,
          0.45,
          0.05,
          palette[(j + Math.abs(i - 4)) % palette.length]
        )
      }
    mural.boxes.computeBoundingBox()
    mural.boxes.computeBoundingSphere()
    mural.boxes.instanceMatrix.needsUpdate = true
    if (mural.boxes.instanceColor) mural.boxes.instanceColor.needsUpdate = true
  }
  function dispose() {
    for (const batch of [atrium, gallery, mural]) batch.boxes.dispose()
    cube.dispose()
    material.dispose()
  }
  return {
    scene,
    ready: layout.ready,
    apply: (year: Year) => layout.apply(configure, year),
    paint,
    dispose,
  }
}
