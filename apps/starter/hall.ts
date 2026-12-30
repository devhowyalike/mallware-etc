import {
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Scene,
} from 'three'
import { flight, shopCenters, walls, type Year } from '@/starter/place.ts'
import { hallMaterial } from '@/starter/shading.ts'
import { storefronts } from '@/starter/storefronts.ts'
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
    function box(x: number, y: number, z: number, w: number, h: number, d: number, tint: number) {
      const index = boxes.count++
      boxes.setMatrixAt(index, matrix.makeScale(w, h, d).setPosition(x, y, z))
      boxes.setColorAt(index, color.setHex(tint))
      return index
    }
    return { boxes, box }
  }
  const cream = 0xf7e7ca,
    ink = 0x243d42,
    sage = 0x7fa39a
  const atrium = batch(291)
  const gallery = batch(10 + flight.steps)
  for (const { box } of [atrium, gallery]) {
    const side = box === atrium.box ? 1 : -1
    // A second wall color shows where the gallery starts beyond the doorway.
    const wall = side === 1 ? cream : sage
    box(0, 4.1, 4 * side, 10, 0.2, 8, cream)
    box(0, 2, 8.1 * side, 10, 4, 0.2, side === 1 ? ink : sage)
    for (const x of [-5.1, 5.1]) box(x, 2, side * 4, 0.2, 4, 8, wall)
    for (let i = 0; i < 5; i++) {
      box(0, 3.9, side * (i * 1.55 + 0.7), 10, 0.2, 0.22, ink)
    }
  }
  atrium.box(0, -0.1, 4, 10, 0.2, 8, 0xd6b48c)
  for (const [left, , right] of walls) {
    const x = (left + right) / 2
    atrium.box(x, 2, 0, right - left, 4, 0.3, cream)
  }
  atrium.box(0, 3.55, 0, 3, 0.9, 0.3, ink)
  const accents = storefronts(atrium.box, shopCenters)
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
    0xb8cebf
  )
  for (let i = 1; i < flight.steps; i++) {
    const h = i * flight.rise
    gallery.box(0, h / 2, -(i - 0.5) * flight.tread, 10, h, flight.tread, cream)
  }
  gallery.box(0, 2, -7.95, 5, 2.7, 0.1, cream)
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
  function apply(year: Year) {
    for (const index of accents)
      atrium.boxes.setColorAt(index, color.setHex(year === '1975' ? 0xe54c16 : 0x0088a0))
    if (atrium.boxes.instanceColor) atrium.boxes.instanceColor.needsUpdate = true
  }
  function dispose() {
    for (const batch of [atrium, gallery, mural]) batch.boxes.dispose()
    cube.dispose()
    material.dispose()
  }
  return { scene, apply, paint, dispose }
}
