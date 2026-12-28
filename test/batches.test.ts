import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Vector3,
} from 'three'
import { instanceBatch, materialBatches, shaderPair, withShadowMap } from '@/three'

test('reflections preserve the pending viewer selection and distance hysteresis', () => {
  const parent = new Group()
  const full = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2)
  full.setColorAt(0, new Color('red'))
  full.setColorAt(1, new Color('blue'))
  const low = new InstancedMesh(full.geometry, full.material, 2)
  const { direct, reflected } = instanceBatch({
    parent,
    locations: [[0, 0, 0], new Matrix4().makeTranslation(10, 0, 0)],
    meshes: [full],
    layer: 1,
    reflectionLayer: 2,
    detail: { distant: [low], near: 2, far: 4 },
  })
  const mirror = parent.children[2] as InstancedMesh
  direct.add(1)
  direct.add(0, new Vector3(6, 0, 0))
  direct.finish()
  reflected!.add(0)
  reflected!.finish()
  assert.equal(mirror.geometry, full.geometry)
  assert.equal(mirror.instanceMatrix.getX(0), 1)
  assert.equal(mirror.instanceMatrix.array[12], 0)
  assert.equal(full.instanceMatrix.array[12], 10)
  assert.equal(full.instanceColor!.getZ(0), 1)
  assert.equal(mirror.instanceColor!.getX(0), 1)
  assert.equal(low.count, 1)
  direct.add(0, new Vector3(3, 0, 0))
  direct.finish()
  assert.equal(low.count, 1)
  assert.equal(full.visible, false)
  direct.add(0, new Vector3(1, 0, 0))
  direct.finish()
  assert.equal(full.visible, true)
  assert.equal(low.visible, false)
})

test('material groups retain section order and share uniforms', () => {
  const a = new BoxGeometry(),
    b = new BoxGeometry()
  const groups = materialBatches(['front', 'back'] as const, (pieces) => {
    assert.deepEqual(pieces, [a, b])
    return a
  })
  groups.add('metal', 'back', b)
  groups.add('metal', 'front', a)
  assert.deepEqual(groups.build()[0].ranges, { front: 36, back: 36 })
  const pair = shaderPair({ uniforms: {} }, true)
  assert.notEqual(pair.regular, pair.instanced)
  assert.equal(pair.regular.uniforms, pair.instanced.uniforms)
})

test('shadow state is restored on failed draws', () => {
  const renderer = { shadowMap: { enabled: true } } as Parameters<typeof withShadowMap>[0]
  assert.throws(
    () =>
      withShadowMap(renderer, false, () => {
        assert.equal(renderer.shadowMap.enabled, false)
        throw Error('draw')
      }),
    /draw/
  )
  assert.equal(renderer.shadowMap.enabled, true)
})
