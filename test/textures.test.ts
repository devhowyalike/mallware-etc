import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Texture,
  type WebGLRenderer,
} from 'three'
import { direct } from '@/core'
import { areaPreparation, prepareMeshes, shadersPending, textureAssets } from '@/three'

test('mesh demand uses the target camera, retains its fallback and shares decoding', async (t) => {
  const camera = new PerspectiveCamera()
  const mesh = new Mesh(new PlaneGeometry(), new MeshBasicMaterial())
  mesh.position.z = -5
  mesh.visible = false
  const before = t.mock.fn()
  mesh.onBeforeRender = before
  const pending = Promise.withResolvers<Texture>()
  const decode = t.mock.fn(() => pending.promise)
  const redraw = t.mock.fn()
  const textures = textureAssets(
    { sign: 'sign.ktx2' },
    { sign: { mesh } },
    { camera, renderer: { initTexture() {} }, open: direct, decode, redraw }
  )
  const { sign } = textures.owners
  assert.ok(sign.visible())
  camera.rotation.y = Math.PI
  mesh.visible = true
  assert.equal(sign.visible(), false)
  Reflect.apply(mesh.onBeforeRender, mesh, [])
  assert.equal(mesh.onBeforeRender, before)
  assert.equal(before.mock.callCount(), 1)
  assert.equal(mesh.material.map, null)
  assert.equal(mesh.material.transparent, false)
  const ready = sign.preload()
  const map = new Texture()
  pending.resolve(map)
  await ready
  assert.equal(mesh.material.map, map)
  assert.equal(mesh.material.version, 1)
  assert.equal(decode.mock.callCount(), 1)
  assert.equal(redraw.mock.callCount(), 1)
})

test('a shared fixture warms once and keeps its material across a layout change', async (t) => {
  const map = new Texture()
  const material = t.mock.fn(() => new MeshBasicMaterial())
  const initTexture = t.mock.fn()
  const textures = textureAssets(
    { fixture: 'art.ktx2' },
    { fixture: { material } },
    {
      camera: new PerspectiveCamera(),
      open: direct,
      decode: async () => map,
      redraw: () => assert.fail(),
      renderer: { initTexture, textureReady: () => !!initTexture.mock.callCount() },
    }
  )
  const area = areaPreparation((year: string) =>
    textures.area(
      { arrival: [] },
      year === 'old' ? { active: ['fixture'], idle: [] } : { active: [], idle: ['fixture'] }
    )
  )
  area.configure('new', 1)
  await area.prepare(true)
  area.idle(false)
  assert.equal(material.mock.callCount(), 0)
  area.idle(true)
  await textures.owners.fixture.preload()
  await Promise.resolve()
  assert.ok(area.idle(true))
  assert.equal(initTexture.mock.calls[0].arguments[0], map)
  area.configure('old', 1)
  await area.prepare(false)
  assert.equal(material.mock.callCount(), 1)
  assert.equal(material.mock.calls[0].result?.map, map)
  assert.equal(initTexture.mock.callCount(), 1)
})

test('a mesh texture forwards pending links from its submit callback', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const camera = new PerspectiveCamera()
  const mesh = new Mesh(new PlaneGeometry(), new MeshBasicMaterial())
  let ready = false
  let queries = 0
  const programs: object[] = []
  const renderer = {
    info: { programs },
    initTexture() {},
    compile() {
      programs.push({ isReady: () => ready, getUniforms: () => queries++ })
    },
  }
  const { owners } = textureAssets(
    { sign: 'sign.ktx2' },
    { sign: { mesh } },
    {
      camera,
      renderer,
      open: direct,
      decode: async () => new Texture(),
      redraw() {},
      submit: (meshes) =>
        prepareMeshes(renderer as unknown as WebGLRenderer, new Scene(), camera, meshes),
    }
  )
  await owners.sign.preload()
  const steps = owners.sign.resource.prepare()
  steps.next()
  assert.equal(steps.next().value, shadersPending)
  assert.equal(queries, 0)
  ready = true
  now += 4
  assert.deepEqual([...steps], [undefined])
  assert.equal(queries, 1)
})
