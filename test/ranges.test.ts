import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Box3,
  BoxGeometry,
  CompressedTexture,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Vector3,
} from 'three'
import { compressedTextureQuality, trimDrawRange, trimInstanceTail } from '@/three'

function draw(mesh: Mesh, camera: PerspectiveCamera, check: () => void) {
  const args = [null, null, camera, mesh.geometry, mesh.material, null] as unknown as Parameters<
    Mesh['onBeforeRender']
  >
  mesh.onBeforeRender(...args)
  check()
  mesh.onAfterRender(...args)
}

test('section bounds preserve gaps, empty views and the original range across cameras', () => {
  const mesh = new Mesh(new BoxGeometry())
  mesh.geometry.setDrawRange(3, 27)
  const front = new PerspectiveCamera()
  const back = front.clone()
  back.rotation.y = Math.PI
  back.updateMatrixWorld()
  trimDrawRange(
    mesh,
    [10, 0, 10, 0, 10].map((x, i) => ({
      box: new Box3().setFromCenterAndSize(new Vector3(x, 0, -5), new Vector3(1, 1, 1)),
      end: (i + 1) * 6,
    }))
  )
  for (const eye of [front, back, front]) {
    draw(mesh, eye, () =>
      assert.deepEqual(mesh.geometry.drawRange, {
        start: eye === front ? 6 : 30,
        count: eye === front ? 18 : 0,
      })
    )
    assert.deepEqual(mesh.geometry.drawRange, { start: 3, count: 27 })
  }
  trimDrawRange(mesh, [])
  draw(mesh, front, () => assert.equal(mesh.geometry.drawRange.count, 0))
})
test('static tails use world placement or explicit groups without uploading a new matrix', () => {
  const batch = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 4)
  batch.position.z = -5
  for (let i = 0; i < 4; i++) batch.setMatrixAt(i, new Matrix4().makeTranslation(i * 2, 0, 0))
  const camera = new PerspectiveCamera()
  trimInstanceTail(batch)
  draw(batch, camera, () => assert.equal(batch.count, 2))
  assert.equal(batch.count, 4)
  trimInstanceTail(batch, {
    stride: 2,
    boxes: [-5, 5].map((z) =>
      new Box3().setFromCenterAndSize(new Vector3(0, 0, z), new Vector3(1, 1, 1))
    ),
  })
  draw(batch, camera, () => assert.equal(batch.count, 2))
  assert.equal(batch.count, 4)
  assert.equal(batch.instanceMatrix.version, 0)
})
test('mip limits round down once, clamp to the smallest level and restore', () => {
  const levels = [128, 64, 32].map((width) => ({
    width,
    height: width / 2,
    data: new Uint8Array(),
  }))
  const map = new CompressedTexture(levels, 128, 64)
  const apply = compressedTextureQuality(map)
  let releases = 0
  map.addEventListener('dispose', () => releases++)
  for (const maxWidth of [90, 80]) apply({ maxWidth, anisotropy: 2 })
  assert.equal(releases, 1)
  assert.equal(map.anisotropy, 2)
  assert.deepEqual(map.mipmaps, levels.slice(1))
  apply({ maxWidth: 1, anisotropy: 4 })
  assert.equal(map.image.height, 16)
  apply({ maxWidth: 128, anisotropy: 4 })
  assert.equal(map.mipmaps, levels)
  assert.equal(releases, 3)
})
