import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BoxGeometry,
  DepthTexture,
  type Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Texture,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { firstViewSteps, meshUploads, prepareMeshes, stagedView } from '@/three'

test('each traversal scans shared materials once and still uploads every mesh', () => {
  const map = new Texture()
  map.image = {}
  map.needsUpdate = true
  let reads = 0
  let current = map
  const shared = new ShaderMaterial()
  shared.uniforms = {
    picture: {
      get value() {
        reads++
        return current
      },
    },
  }
  const a = new Mesh(new BoxGeometry(), shared)
  const b = new Mesh(a.geometry, [shared, new MeshBasicMaterial({ map })])
  assert.deepEqual([...meshUploads([a, b])], [a, map, b])
  assert.equal(reads, 1)
  current = map.clone()
  current.needsUpdate = true
  assert.deepEqual([...meshUploads([a, b])], [a, current, b, map])
  assert.equal(reads, 2)
})

test('a gallery prepares shader batches, resident maps and new programs in order', () => {
  const map = new Texture({} as HTMLImageElement)
  map.needsUpdate = true
  const material = new MeshBasicMaterial({ alphaMap: map })
  const panels = Array.from({ length: 13 }, () => new Mesh(new BoxGeometry(), material))
  const calls: string[] = []
  const programs: { getUniforms(): void }[] = [{ getUniforms: () => assert.fail('old program') }]
  const renderer = {
    info: { programs },
    compile(group: Group) {
      calls.push('batch ' + group.children.length)
      programs.push({
        getUniforms() {
          calls.push('query')
        },
      })
    },
    initTexture() {
      calls.push('texture')
    },
  }
  function run(opening = false) {
    return [
      ...prepareMeshes(
        renderer as unknown as WebGLRenderer,
        new Scene(),
        new PerspectiveCamera(),
        panels,
        { opening }
      ),
    ]
  }
  assert.deepEqual(run(), [undefined, undefined, map, undefined, undefined])
  assert.deepEqual(calls, ['batch 12', 'batch 1', 'texture', 'query', 'query'])
  // An unrecognized renderer record is no reason to skip an upload.
  const properties = { get: () => ({ version: map.version }) }
  Object.assign(renderer, { properties })
  assert.deepEqual(run(true), [undefined, undefined, map])
  Object.assign(properties, { get: () => assert.fail('the renderer owns its residency check') })
  Object.assign(renderer, {
    textureReady: () => true,
    initGeometry(mesh: Mesh) {
      assert.ok(panels.includes(mesh as (typeof panels)[number]))
    },
  })
  assert.deepEqual(run(true), [undefined, undefined, ...panels])
  Object.assign(renderer, { textureReady: () => false })
  assert.deepEqual(run(true), [undefined, undefined, panels[0], map, ...panels.slice(1)])
})

test('incomplete images, depth and pass targets stay out of texture uploads', () => {
  const target = new WebGLRenderTarget()
  for (const map of [
    new Texture({ complete: false } as HTMLImageElement),
    new DepthTexture(2, 2),
    target.texture,
    new Texture(),
  ]) {
    map.needsUpdate = true
    const panel = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map }))
    assert.deepEqual([...meshUploads([panel])], [panel])
  }
})

test('optional projection restores the camera, target face and mip before each yield or failure', () => {
  const scene = new Scene()
  const panel = new Mesh(new BoxGeometry())
  panel.position.z = -4
  scene.add(panel)
  const eye = new PerspectiveCamera()
  const viewer = new PerspectiveCamera()
  const prior = new WebGLRenderTarget()
  const target = new WebGLRenderTarget()
  let active = prior
  let fail = false
  const surface = {
    camera: eye,
    getRenderTarget: () => target,
    project() {
      eye.position.x = 1
      return true
    },
  }
  const renderer = {
    info: { programs: [] },
    getRenderTarget: () => active,
    getActiveCubeFace: () => 3,
    getActiveMipmapLevel: () => 2,
    setRenderTarget(next: WebGLRenderTarget, face: number, level: number) {
      if (next === prior) assert.deepEqual([face, level], [3, 2])
      active = next
    },
    compile(group: Group, camera: PerspectiveCamera) {
      assert.equal(active, camera === eye ? target : prior)
      assert.deepEqual(group.children, [panel])
      if (fail) throw Error('compile failed')
    },
  } as unknown as WebGLRenderer
  const start = () => firstViewSteps(renderer, scene, viewer, { reflection: () => ({ surface }) })
  const steps = start()
  assert.equal(steps.next().done, false)
  assert.equal(active, prior)
  assert.equal(eye.position.x, 0)
  assert.deepEqual([...steps], [undefined])
  fail = true
  assert.throws(() => start().next(), /compile failed/)
  assert.equal(active, prior)
  assert.equal(eye.position.x, 0)
})

test('staged preparation resumes with temporary shadows and retries after failure', async () => {
  const renderer = { shadowMap: { enabled: false } } as WebGLRenderer
  const view = stagedView(renderer, true)
  let starts = 0
  function* start() {
    starts++
    assert.equal(renderer.shadowMap.enabled, true)
    yield new Texture()
    assert.equal(renderer.shadowMap.enabled, true)
    yield new Texture()
  }
  assert.ok(view.advance('gallery', start))
  assert.equal(renderer.shadowMap.enabled, false)
  assert.ok(!view.ready('gallery'))
  await view.finish('gallery', start)
  assert.ok(view.ready('gallery'))
  assert.equal(starts, 1)
  assert.throws(() =>
    view.advance('plaza', () => {
      throw Error('failed')
    })
  )
  assert.equal(renderer.shadowMap.enabled, false)
  assert.ok(!view.ready('plaza'))
  await view.finish('plaza', start)
  assert.equal(starts, 2)
  view.clear()
  assert.ok(!view.ready('plaza'))
})

test('a waiting preview cannot restart after release or replace a newer camera', async () => {
  const renderer = { shadowMap: { enabled: false } } as WebGLRenderer
  const view = stagedView(renderer, true)
  let starts = 0
  function* preview() {
    starts++
    yield new Texture()
  }
  const released = view.finish('door', preview)
  view.clear()
  await released
  assert.equal(starts, 1)
  assert.ok(!view.ready('door'))

  const old = view.finish('door', preview)
  assert.ok(view.advance('stairs', preview))
  await old
  await view.finish('stairs', preview)
  assert.equal(starts, 3)
  assert.ok(view.ready('stairs'))
  assert.ok(!view.ready('door'))
  assert.equal(renderer.shadowMap.enabled, false)
})
