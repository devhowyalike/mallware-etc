import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { createServer } from 'vite'

// An external app should work without access to our checkout, aliases or build tools.
test('the npm package supports core-only, Three.js and server-rendered Svelte consumers', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'mallware-etc-consumer-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const result = execFileSync('npm', [
    'pack',
    '--ignore-scripts',
    '--json',
    '--pack-destination',
    cwd,
  ])
  // npm 11 returns an array and npm 12 keys the result by package name.
  const [pkg] = Object.values<{ filename: string; files: { path: string }[] }>(
    JSON.parse(result.toString())
  )
  const tag = process.env.RELEASE_TAG
  if (tag) assert.equal(pkg.filename, `mallware-etc-${tag}.tgz`, 'Release tag and archive disagree')
  const documents = [
    'package.json',
    'README.md',
    'docs/mallware-etc.svg',
    'CHANGELOG.md',
    'LICENSE',
    'NOTICE',
  ]
  assert.deepEqual(
    pkg.files
      .map(({ path }) => path)
      .filter((path) => !path.startsWith('dist/'))
      .sort(),
    documents.sort()
  )
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module' }))
  execFileSync(
    'npm',
    ['install', '--ignore-scripts', '--offline', '--no-audit', '--no-fund', `./${pkg.filename}`],
    { cwd }
  )

  const installed = join(cwd, 'node_modules/mallware-etc')
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
  assert.equal(manifest.name, 'mallware-etc')
  assert.ok(!manifest.private)
  assert.equal(manifest.publishConfig.access, 'public')
  assert.equal(manifest.publishConfig.registry, 'https://registry.npmjs.org/')
  assert.equal(manifest.version, JSON.parse(readFileSync('package.json', 'utf8')).version)
  assert.equal(
    readFileSync(join(installed, 'CHANGELOG.md'), 'utf8'),
    readFileSync('CHANGELOG.md', 'utf8')
  )
  for (const peer of ['three', '@types/three', 'svelte', 'typescript']) {
    assert.ok(manifest.peerDependencies[peer])
    assert.equal(manifest.peerDependenciesMeta[peer].optional, true)
    assert.equal(manifest.dependencies?.[peer], undefined)
  }

  const run = (code: string) =>
    execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd })
  run(`
    import assert from 'node:assert/strict'
    import {
      areaAssets, assetPlan, createAnnouncementTimer, createAudioOutput, createCalendar,
      createControllerFocus, createNotifications, createTravelCover, visitAsset, wrapTab
    } from 'mallware-etc/core'
    assert.equal(createAudioOutput({ level: 0.3, fade: 0.1 }).enabled, false)
    assert.equal(typeof createControllerFocus().controlDialog, 'function')
    assert.equal(typeof createTravelCover, 'function')
    assert.equal(typeof wrapTab, 'function')
    const panel = createNotifications({duration: 500, priority: []})
    assert.equal(typeof createAnnouncementTimer, 'function')
    panel.overlayOpen = true
    assert.equal(panel.covered, true)
    assert.equal(panel.unread, false)
    assert.deepEqual(areaAssets([], '2000'), {active: [], idle: []})
    assert.equal(typeof assetPlan, 'function')
    assert.equal(typeof visitAsset, 'function')
    import { GraphicsStartupError } from 'mallware-etc/three/graphics-error'
    assert.equal(createCalendar(['1975', '1999']).yearAt(['1999'], '1975'), '1999')
    assert.ok(new GraphicsStartupError() instanceof Error)
    for (const peer of ['three', 'svelte']) assert.throws(() => import.meta.resolve(peer))
    assert.throws(() => import.meta.resolve('mallware-etc/dist/core/place.js'))
  `)

  // Supply just the locked peers. No registry or sibling project is needed.
  mkdirSync(join(cwd, 'node_modules/@types'))
  for (const name of ['three', '@types/three', 'svelte', 'typescript'])
    symlinkSync(resolve('node_modules', name), join(cwd, 'node_modules', name), 'junction')
  run(`
    import assert from 'node:assert/strict'
    import { shaders } from 'mallware-etc/build'
    assert.equal(await shaders.transform('const s = \`void main() {// test\\n}\`','/src/widget.ts'),'const s = \`void main() {\\n}\`')
    import { PerspectiveCamera, Frustum } from 'three'
    import {
      GraphicsStartupError, areaPreparation, cachedFrustum, compressedTextureQuality,
      createPageViewport, firstViewSteps, meshUploads, prepareFirstView, prepareMeshes,
      prepareOtherYears, resizeDrawingBuffer, stagedSection, stagedView, textureAssets, trimDrawRange,
      trimInstanceTail, viewFrustum
    } from 'mallware-etc/three'
    import { GraphicsStartupError as StartupError } from 'mallware-etc/three/graphics-error'
    assert.equal(GraphicsStartupError, StartupError)
    for (const operation of [
      areaPreparation, compressedTextureQuality, createPageViewport, firstViewSteps,
      meshUploads, prepareFirstView, prepareMeshes, prepareOtherYears, resizeDrawingBuffer,
      stagedSection, stagedView, textureAssets, trimDrawRange, trimInstanceTail
    ]) assert.equal(typeof operation, 'function')
    assert.ok(cachedFrustum(new PerspectiveCamera()) instanceof Frustum)
    assert.ok(viewFrustum(new PerspectiveCamera()) instanceof Frustum)
  `)
  writeFileSync(
    join(cwd, 'app.ts'),
    `
    import { collectActions, createCalendar, definePlace } from 'mallware-etc/core'
    type Room = { actions?: { catalog: { label: string } } }
    const room: Room = { actions: { catalog: { label: 'Browse' } } }
    const entries = collectActions({ room })
    const catalog: string | undefined = entries.catalog?.label
    // @ts-expect-error An optional record can be absent at runtime.
    entries.catalog.label
    // @ts-expect-error Optional action records retain their literal keys.
    entries.unknown
    import { createWalkthrough, firstViewSteps, prepareMeshes, prepareOtherYears, stagedSection, type OtherYears } from 'mallware-etc/three'
    import { Mesh, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
    import { HistoryDialog, StatsPanel, Joystick, createNotifications, promptGrace, timeAnnouncement } from 'mallware-etc/svelte'
    import { createWalkthroughSession, createNetwork, createAudioLoop, storedPreference, pointerControls, FrameLog, sceneLayout, lazySection, type Section, sceneConstruction, sceneJobs, constructionBudget } from 'mallware-etc/core'
    import { instanceBatch, materialBatches, shaderPair, withShadowMap, rendererStats, ktx2Batch, setupFocus, setupCloserLook, pickCloserLook, type CloserLook, DestinationSelector, mirrorPasses, solidFaces, traceRender } from 'mallware-etc/three'
    const notices = createNotifications<{kind:'tour' | 'art', key:string}>({
      priority: ['art','tour'], duration: 500, resumeOnClose: true, maxBanners: 3
    })
    const stack: (node: HTMLElement) => () => void = notices.stack
    const stackRow: (node: HTMLElement) => () => void = notices.stackRow
    notices.visibleLimit = 2
    if (notices.front) notices.acceptBanner(notices.front)
    for (const item of notices.banners) notices.dismissBanner(item)
    timeAnnouncement(1000, () => notices.covered, () => {})
    const art = notices.source<'art','print'>('art', {dwell: 100, describe: key => ({kind:'art',key})})
    const reach = promptGrace(art, () => 1)
    reach.update('print')
    // @ts-expect-error Only declared targets are in reach.
    reach.update('unknown')
    const tour = notices.context<'tour',string,'evening'>('tour', {cooldown: 200, describe: key => ({kind:'tour',key})})
    tour.visit('room', {variant:'evening', delay:100})
    // @ts-expect-error A source cannot describe a different kind.
    notices.source('art', {dwell: 100, describe: key => ({kind:'tour',key})})
    // @ts-expect-error Context variants are restricted to the configured union.
    tour.visit('room', {variant:'morning', delay:100})
    tour.visit()
    notices.reset()
    const viewer = new PerspectiveCamera()
    const closer = setupCloserLook(
      setupFocus({x: 0, y: 0, z: 0, yaw: 0, pitch: 0}, viewer),
      (pointer): 'door' | CloserLook | undefined => pickCloserLook(viewer, pointer, [], 4) ?? 'door'
    )
    const opened: boolean = closer.activate('door')
    const closed: boolean = closer.dismiss()
    // @ts-expect-error Only declared targets can be activated.
    closer.activate('window')
    declare const controls: ReturnType<typeof pointerControls>
    controls.clearHover()
    const held: boolean = controls.dragging
    const released: number = controls.releasedAt
    const place = definePlace({
      calendar: createCalendar(['1975', '1999']),
      start: 'hall',
      locations: { hall: { years: ['1975'], label: 'Hall', section: 'main' } }
    })
    const network = createNetwork()
    const renderer = new WebGLRenderer()
    const hall = stagedSection({
      network, renderer,
      job: {key: 'gallery', run: async () => ({ label: 'Gallery' })},
      key: (year: '1975' | '1999') => year,
      async build({ label }) {
        const scene = new Scene()
        scene.name = label
        return scene
      },
      preview: scene => firstViewSteps(renderer, scene, new PerspectiveCamera())
    })
    hall.prepareView('1975')
    // @ts-expect-error The preview only accepts the gallery's layouts.
    hall.prepareView('2000')
    const years: OtherYears<Scene> = {
      renderer, shadows: true, key: () => 'high',
      *steps(scene) {
        const sign = new Mesh()
        yield
        yield* prepareMeshes(renderer, scene, new PerspectiveCamera(), [sign])
      }
    }
    prepareOtherYears(hall, years)
    const cellar = lazySection<'hall', '1975' | '1999', { stairs: Scene }>(() => [], async () => ({ stairs: new Scene() }))
    prepareOtherYears(cellar, { renderer, steps: ({ stairs }) => firstViewSteps(renderer, stairs, new PerspectiveCamera()) })
    // @ts-expect-error The steps receive the section's own scene.
    prepareOtherYears(cellar, years)
    const hook: Section<'hall', '1975'>['prepareYears'] = () => false
    const session = createWalkthroughSession({
      place, network,
      sections: {main: hall.section},
      hold: () => false,
      idle: { prepare: (download, revealing) => download && !revealing },
      approaching: () => ['hall'] as const,
      update(seconds) { seconds.toFixed() },
      frame(now, seconds, elapsedMs) { [now, seconds, elapsedMs].map(value => value.toFixed()) },
      resize() {},
      redraw() {}
    })
    session.resize()
    session.idle('1975', 'hall')
    session.approach('1975', true)
    // @ts-expect-error Only registered locations can originate idle work.
    session.idle('1975', 'cellar')
    session.travel.plan('hall', '1999')
    session.dispose()
    place.arrival('hall', '1999')
    // @ts-expect-error Destinations remain literal after declaration generation.
    place.arrival('unknown', '1975')
    // @ts-expect-error Years remain literal after declaration generation.
    place.arrival('hall', '2000')
  `
  )
  // Check the examples as copied into an app with only public entry points.
  const readme = readFileSync(join(installed, 'README.md'), 'utf8')
  assert.equal(readme, readFileSync('README.md', 'utf8'))
  const repository = 'https://github.com/devhowyalike/mallware-etc/blob/main/'
  for (const [, href] of readme.matchAll(/\]\(([^)]+)\)/g)) {
    const [path] = href.split('#')
    if (path.startsWith(repository)) {
      assert.ok(existsSync(path.slice(repository.length)), `Missing repository file: ${href}`)
    } else if (path && !path.startsWith('https://')) {
      assert.ok(
        pkg.files.some((file) => file.path === path),
        `Missing package file: ${href}`
      )
    }
  }

  const guides = [readme, readFileSync('docs/contextual-actions.md', 'utf8')].join('\n')
  const examples = Array.from(guides.matchAll(/```ts\n([\s\S]*?)\n```/g), ([, source], i) => {
    const file = `example-${i}.ts`
    writeFileSync(join(cwd, file), source)
    return file
  })
  assert.ok(examples.length > 0)
  execFileSync(
    process.execPath,
    [
      resolve('node_modules/typescript/bin/tsc'),
      '--noEmit',
      '--strict',
      '--module',
      'esnext',
      '--moduleResolution',
      'bundler',
      '--target',
      'es2022',
      '--lib',
      'es2024,dom,dom.iterable',
      'app.ts',
      ...examples,
    ],
    { cwd, stdio: 'inherit' }
  )

  writeFileSync(
    join(cwd, 'entry.js'),
    `
    import { render } from 'svelte/server'
    import { ContextPrompt, HistoryDialog, Joystick, createDialogs } from 'mallware-etc/svelte'
    import { contextActions } from 'mallware-etc/core'
    export const active = createDialogs().activeDialog()
    const actions = contextActions({ book: { label: 'Read', action: { kind: 'dialog', id: 'catalog' }, target: () => true } })
    export const button = render(ContextPrompt, { props: { prompt: actions.prompt('book') } }).body
    export const busy = render(ContextPrompt, { props: { prompt: actions.prompt('book'), disabled: true } }).body
    export const hidden = render(ContextPrompt, { props: {} }).body
    export const joystick = render(Joystick, {
      props: { label: 'Move through gallery', stick: { x: 0, y: 0, pointer: null } }
    }).body
    export const html = render(HistoryDialog, { props: { title: 'Hall', paragraphs: ['Welcome'] } }).body
  `
  )
  const server = await createServer({
    root: cwd,
    configFile: false,
    plugins: [svelte({ configFile: false })],
    server: { middlewareMode: true, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
    ssr: { noExternal: ['mallware-etc'] },
  })
  try {
    const { html, joystick, button, busy, hidden, active } = await server.ssrLoadModule('/entry.js')
    assert.equal(active, undefined)
    assert.match(button, /aria-haspopup="dialog"/)
    assert.match(button, /aria-controls="catalog"/)
    assert.match(button, /Read/)
    assert.doesNotMatch(button, /disabled/)
    assert.match(busy, /disabled/)
    assert.match(hidden, /disabled/)
    assert.doesNotMatch(hidden, /aria-haspopup|aria-controls/)
    assert.match(joystick, /aria-label="Move through gallery"/)
    assert.match(html, /<h2[^>]*>Hall<\/h2>/)
    assert.match(html, /<p>Welcome<\/p>/)
  } finally {
    await server.close()
  }

  // The publish job receives exactly the archive installed by this test.
  if (tag) copyFileSync(join(cwd, pkg.filename), 'release.tgz')
})
