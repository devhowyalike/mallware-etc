import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { type TestContext, test } from 'node:test'
import { gzipSync } from 'node:zlib'
import type { Page } from 'playwright-core'
import { build, createServer } from 'vite'
import { openPage } from './browser.ts'

async function dragView(page: Page, from: number, to: number, y = 320) {
  await page.mouse.move(from, 320)
  await page.mouse.down()
  await page.mouse.move(to, y)
  await page.mouse.up()
}

async function buildStarter() {
  const result = await build({
    configFile: 'apps/starter/vite.config.ts',
    logLevel: 'error',
    build: { write: false },
  })
  if (!('output' in result)) throw new Error('Expected one starter build')
  const chunks = result.output.filter((file) => file.type === 'chunk')
  const modules = chunks.flatMap((chunk) => chunk.moduleIds)
  for (const name of ['three.core.js', 'three.module.js']) {
    assert.equal(
      modules.filter((id) => id.endsWith('/node_modules/three/build/' + name)).length,
      1,
      name
    )
  }
  const notice = result.output.find((file) => file.fileName === 'third-party-licenses.txt')
  assert.ok(notice?.type === 'asset')
  assert.equal(notice.source, readFileSync('node_modules/three/LICENSE', 'utf8'))
  assert.ok(
    !modules.some((id) => id.includes('/node_modules/svelte/')),
    'Static starter controls should not ship the Svelte runtime'
  )
  const bytes = chunks.reduce((sum, chunk) => sum + gzipSync(chunk.code).length, 0)
  assert.ok(bytes < 145_000, `GET BUSY JavaScript totals ${bytes} bytes gzip`)
  return result.output
}
let buildOnce: ReturnType<typeof buildStarter> | undefined
async function openStarter(
  t: TestContext,
  { javaScriptEnabled = true, hasTouch = true, saveData = false, failFirst = false } = {}
) {
  buildOnce ??= buildStarter()
  const output = await buildOnce
  const page = await openPage(t, { hasTouch, javaScriptEnabled })
  if (saveData)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', { value: { saveData: true } })
    })
  // Count submitted instances even when the driver's normal culling sphere
  // overlaps a room behind the camera.
  await page.addInitScript(() => {
    // Assigning either dimension clears the drawing buffer, even if it didn't change.
    new MutationObserver((records) => {
      for (const { target } of records) {
        if (target instanceof HTMLCanvasElement) {
          target.dataset.sizes = String(Number(target.dataset.sizes ?? 0) + 1)
        }
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['width', 'height'] })
    const gl = WebGL2RenderingContext.prototype
    const draw = gl.drawElementsInstanced
    gl.drawElementsInstanced = function (mode, count, type, offset, instances) {
      const canvas = this.canvas as HTMLCanvasElement
      canvas.dataset.draws = `${canvas.dataset.draws ?? ''},${instances}`
      draw.call(this, mode, count, type, offset, instances)
    }
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  let murals = 0
  await page.route('http://localhost/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice(1) || 'index.html'
    const file = output.find((item) => item.fileName === path)
    if (!file) return route.abort()
    if (path.endsWith('.json')) {
      murals++
      if (failFirst && murals === 1) return route.fulfill({ status: 503 })
    }
    return route.fulfill({
      body: file.type === 'chunk' ? file.code : Buffer.from(file.source),
      contentType: path.endsWith('.js')
        ? 'text/javascript'
        : path.endsWith('.css')
          ? 'text/css'
          : path.endsWith('.json')
            ? 'application/json'
            : 'text/html',
    })
  })
  if (javaScriptEnabled) await page.clock.install()
  await page.goto('http://localhost/')
  assert.equal(await page.title(), 'GET BUSY · Walkthrough')
  await page.getByText('Atrium · 1975').waitFor()
  return {
    page,
    errors,
    get murals() {
      return murals
    },
  }
}

test('GET BUSY renders its location controls and initial history before JavaScript runs', async (t) => {
  const { page, errors } = await openStarter(t, { javaScriptEnabled: false })
  const session = await page.context().newCDPSession(page)
  const { nodes } = await session.send('Accessibility.getFullAXTree')
  await session.detach()
  const scene = nodes.find((node) => node.role?.value === 'Canvas')
  assert.equal(scene?.name?.value, 'GET BUSY')
  assert.match(scene?.description?.value, /on-screen arrows.*Swipe.*WASD.*Drag/)
  assert.ok(await page.locator('#touchHelp').isVisible())
  assert.ok(await page.locator('#keyboardHelp').isHidden())
  const buttons = page.getByRole('navigation', { name: 'Visit' }).getByRole('button')
  assert.deepEqual(await buttons.allTextContents(), ['Atrium', 'Gallery'])
  assert.equal(await buttons.first().getAttribute('aria-current'), 'location')
  assert.equal(await buttons.last().getAttribute('aria-current'), null)
  assert.equal(await buttons.first().getAttribute('aria-keyshortcuts'), '1')
  assert.equal(await buttons.last().getAttribute('aria-keyshortcuts'), '2')
  const picker = page.getByRole('combobox', { name: 'Preferred year' })
  assert.deepEqual(await picker.locator('option').allTextContents(), ['1975', '1999'])
  const arrow = page.locator('.preferences svg')
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    const field = (await picker.boundingBox())!
    const icon = (await arrow.boundingBox())!
    assert.equal(icon.y + icon.height / 2, field.y + field.height / 2)
    assert.ok(field.x + field.width - (icon.x + icon.width) >= 8)
    assert.ok(
      await picker.evaluate(
        (select, { x, y, width, height }) =>
          document.elementFromPoint(x + width / 2, y + height / 2) === select,
        icon
      )
    )
  }
  await page.emulateMedia({ forcedColors: 'active' })
  assert.ok(await arrow.isHidden())
  assert.equal(await picker.evaluate((select) => getComputedStyle(select).appearance), 'auto')
  const movement = page.getByRole('group', { name: 'Movement' })
  assert.equal(await movement.locator('button[aria-label][data-code]').count(), 4)
  assert.equal(await page.locator('dialog h2').textContent(), 'Atrium')
  for (const button of await page.locator('#history, #shops button').all()) {
    assert.equal(await button.getAttribute('aria-haspopup'), 'dialog')
    assert.equal(await button.getAttribute('aria-controls'), 'story')
  }
  assert.equal(await page.locator('#shops button:visible').count(), 0)
  assert.deepEqual(errors, [])
})

test('GET BUSY writes the drawing buffer once per viewport change', async (t) => {
  const { page, errors } = await openStarter(t, { hasTouch: false })
  const canvas = page.locator('canvas')
  await page.waitForFunction(() => document.querySelector('canvas')?.dataset.draws)
  let writes = 0
  for (const size of [undefined, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    if (size) {
      await page.setViewportSize(size)
      // The test clock can advance requestAnimationFrame before Chrome delivers
      // ResizeObserver. Wait for the actual buffer, then count every write.
      await page.waitForFunction(({ width, height }) => {
        const canvas = document.querySelector('canvas')!
        return canvas.width === width && canvas.height === height
      }, size)
    }
    assert.ok(await page.locator('#keyboardHelp').isVisible())
    assert.ok(await page.locator('#touchHelp').isHidden())
    const count = await canvas.evaluate(async (node) => {
      // Let the first observation run, even when it repeats the initial dimensions.
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      return Number(node.dataset.sizes)
    })
    writes += 2
    assert.equal(count, writes)
  }
  assert.deepEqual(errors, [])
})

test('GET BUSY shares the mural download and keeps the same year on both sides of the steps', async (t) => {
  const starter = await openStarter(t)
  const { page, errors } = starter
  await page.locator('#gallery').tap()
  await page.getByText('Gallery · 1975').waitFor()
  assert.equal(await page.locator('nav [aria-current="location"]').textContent(), 'Gallery')
  await page.locator('#history').click()
  await page.getByRole('dialog', { name: 'Gallery' }).waitFor()
  assert.match((await page.locator('dialog p').textContent()) ?? '', /three steps/)
  await page.keyboard.press('Escape')
  await page.keyboard.down('s')
  await page.getByText('Atrium · 1975').waitFor()
  await page.keyboard.up('s')
  assert.equal(await page.locator('nav [aria-current="location"]').textContent(), 'Atrium')
  await page.locator('select').click()
  await page.selectOption('select', '1999')
  await page.getByText('Atrium · 1999').waitFor()
  assert.ok(await page.locator('canvas:focus').count())
  await page.locator('canvas').evaluate((canvas) => canvas.removeAttribute('data-draws'))
  await page.locator('#gallery').click()
  await page.getByText('Gallery · 1999').waitFor()
  await page.waitForFunction(() => document.querySelector('canvas')?.dataset.draws?.includes('45'))
  const draws = await page.locator('canvas').getAttribute('data-draws')
  assert.deepEqual(
    draws
      ?.split(',')
      .slice(-2)
      .map(Number)
      .sort((a, b) => a - b),
    [13, 45]
  )
  // Back up to the atrium wall. Holding the key at the wall should leave the
  // last frame on screen. Turning in place should start drawing again.
  await page.locator('#atrium').click()
  await page.getByText('Atrium · 1999').waitFor()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  const canvas = page.locator('canvas')
  await canvas.evaluate((node) => node.removeAttribute('data-draws'))
  await page.keyboard.down('s')
  await page.clock.runFor(900)
  const stopped = await canvas.getAttribute('data-draws')
  assert.ok(stopped)
  await page.clock.runFor(260)
  assert.equal(await canvas.getAttribute('data-draws'), stopped)
  await page.keyboard.up('s')
  await page.keyboard.down('a')
  await page.clock.runFor(64)
  await page.keyboard.up('a')
  assert.notEqual(await canvas.getAttribute('data-draws'), stopped)

  // One drag turns away from both shops. The same instance buffer must
  // restore all the storefronts when the camera turns back.
  await page.keyboard.press('1')
  await page.clock.runFor(48)
  async function turn(from: number, to: number) {
    await canvas.evaluate((node) => node.removeAttribute('data-draws'))
    await dragView(page, from, to)
    await page.clock.runFor(48)
    return (await canvas.getAttribute('data-draws'))!
      .split(',')
      .slice(1)
      .map(Number)
      .sort((a, b) => a - b)
  }
  assert.deepEqual(await turn(1000, 173), [2])
  assert.deepEqual(await turn(173, 1000), [13, 45, 291])
  assert.equal(starter.murals, 1)
  assert.deepEqual(errors, [])
})

test('GET BUSY switches years inside the gallery and pauses the color description for history', async (t) => {
  const { page, errors } = await openStarter(t, { saveData: true })
  await page.setViewportSize({ width: 320, height: 640 })
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  const notice = page.locator('#yearNotice')
  await page.keyboard.press('2')
  await page.clock.runFor(64)
  assert.equal(await page.locator('h1').innerText(), 'Gallery · 1975')
  assert.equal(await notice.isVisible(), false)
  await page.keyboard.press('y')
  await page.clock.runFor(1500)
  assert.equal(await page.locator('h1').innerText(), 'Gallery · 1999')
  assert.equal(await notice.isVisible(), true)
  assert.match(await notice.innerText(), /blue gallery/)
  const message = (await notice.boundingBox())!
  const pad = (await page.locator('#pad').boundingBox())!
  assert.ok(message.y + message.height < pad.y)
  await page.keyboard.press('i')
  await page.clock.runFor(6000)
  assert.equal(await notice.isVisible(), false)
  await page.keyboard.press('i')
  // Native dialog close events run on the browser clock.
  await notice.waitFor()
  await page.clock.runFor(3000)
  assert.equal(await notice.isVisible(), true)
  await page.clock.runFor(650)
  assert.equal(await notice.isVisible(), false)
  await page.keyboard.press('1')
  await page.clock.runFor(64)
  assert.equal(await page.locator('h1').innerText(), 'Atrium · 1999')
  await page.keyboard.press('2')
  await page.clock.runFor(64)
  assert.equal(await notice.isVisible(), false)
  await page.keyboard.press('y')
  await page.clock.runFor(64)
  assert.equal(await page.locator('h1').innerText(), 'Gallery · 1975')
  assert.match(await notice.innerText(), /olive green gallery/)
  await page.keyboard.press('y')
  await page.clock.runFor(64)
  await page.clock.resume()
  await page.reload()
  await page.getByText('Atrium · 1999').waitFor()
  assert.equal(await page.locator('select').inputValue(), '1999')
  await page.evaluate(() => localStorage.setItem('get-busy.year', 'unknown'))
  await page.reload()
  await page.waitForFunction(() => document.querySelector('canvas')?.dataset.draws)
  assert.equal(await page.locator('h1').innerText(), 'Atrium · 1975')
  assert.equal(await page.locator('select').inputValue(), '1975')
  assert.deepEqual(errors, [])
})

test('GET BUSY actions guard menus and support keyboard, drag, touch and controller input', async (t) => {
  const { page, errors } = await openStarter(t)
  const canvas = page.locator('canvas')
  const picker = page.locator('select')
  const dialog = page.locator('dialog')
  await picker.focus()
  await page.keyboard.press('y')
  assert.equal(await picker.inputValue(), '1975')
  await picker.selectOption('1999')
  await page.getByText('Atrium · 1999').waitFor()
  await page.keyboard.press('ArrowUp')
  assert.ok(await page.locator('select:focus').count())
  await picker.selectOption('1975')
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('canvas:focus').count())
  await page.keyboard.press('2')
  await page.getByText('Gallery · 1975').waitFor()
  assert.equal(await picker.inputValue(), '1975')
  await page.keyboard.press('i')
  await dialog.waitFor()
  await page.keyboard.press('1')
  await page.keyboard.press('y')
  assert.equal(await picker.inputValue(), '1975')
  assert.equal(await page.locator('h1').textContent(), 'Gallery · 1975')
  await page.keyboard.press('Escape')
  await page.keyboard.press('1')
  await page.getByText('Atrium · 1975').waitFor()
  await page.keyboard.press('y')
  await page.getByText('Atrium · 1999').waitFor()
  const records = page.getByRole('button', { name: 'Record shop' })
  const shoes = page.getByRole('button', { name: 'Shoe shop' })
  await dragView(page, 400, 270)
  assert.equal(await records.isVisible(), true)
  assert.equal(await shoes.isVisible(), false)
  await page.keyboard.press('e')
  await page.getByRole('dialog', { name: 'Record shop' }).waitFor()
  for (const key of ['Tab', 'Shift+Tab']) {
    await page.keyboard.press(key)
    assert.ok(await dialog.locator('button:focus').count())
  }
  await page.touchscreen.tap(12, 12)
  assert.equal(await dialog.isVisible(), false)
  await dragView(page, 270, 530)
  assert.equal(await records.isVisible(), false)
  await shoes.tap()
  await page.getByRole('dialog', { name: 'Shoe shop' }).waitFor()
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('#shoes:focus').count())
  await page.keyboard.press('1')
  assert.equal(await shoes.isVisible(), false)
  assert.ok(await page.locator('canvas:focus').count())
  await page.keyboard.press('e')
  assert.equal(await dialog.isVisible(), false)
  const draws = () => canvas.getAttribute('data-draws')
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  await page.clock.runFor(100)
  for (const [code, action] of [
    ['KeyW', 'Enter'],
    ['KeyS', 'Space'],
    ['KeyA', 'Enter'],
    ['KeyD', 'Space'],
  ]) {
    const previous = await draws()
    await page.locator(`[data-code="${code}"]`).press(action)
    await page.clock.runFor(48)
    assert.notEqual(await draws(), previous)
  }
  const before = await draws()
  await dragView(page, 400, 490, 350)
  await page.clock.runFor(48)
  const mouse = await draws()
  assert.notEqual(mouse, before)

  const session = await page.context().newCDPSession(page)
  const touch = async (
    type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
    x?: number,
    y?: number
  ) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined || y === undefined ? [] : [{ x, y }],
    })
  await touch('touchStart', 400, 300)
  await touch('touchMove', 340, 245)
  await touch('touchEnd')
  await page.clock.runFor(48)
  const swiped = await draws()
  assert.notEqual(swiped, mouse)
  const button = (await page.locator('[data-code="KeyD"]').boundingBox())!
  await touch('touchStart', button.x + 20, button.y + 20)
  await page.clock.runFor(64)
  const turning = await draws()
  assert.notEqual(turning, swiped)
  await touch('touchCancel')
  await page.clock.runFor(80)
  assert.equal(await draws(), turning)
  await session.detach()

  const pad = await page.evaluateHandle(() => {
    const pad = {
      index: 1,
      id: 'Starter controller',
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
    }
    Object.defineProperty(navigator, 'getGamepads', {
      value() {
        return [null, pad]
      },
    })
    return pad
  })
  async function press(index: number) {
    await pad.evaluate((p, i) => {
      p.buttons[i].pressed = true
    }, index)
    await page.clock.runFor(96)
    await pad.evaluate((p, i) => {
      p.buttons[i].pressed = false
    }, index)
    await page.clock.runFor(32)
  }
  await press(4)
  assert.equal(await picker.inputValue(), '1975')
  await press(15)
  assert.ok(await page.locator('#atrium.gamepad-focus:focus').count())
  await press(15)
  assert.ok(await page.locator('#gallery.gamepad-focus:focus').count())
  await press(0)
  assert.equal(await page.locator('h1').textContent(), 'Gallery · 1975')
  await press(14)
  assert.ok(await page.locator('#history.gamepad-focus:focus').count())
  await press(0)
  await press(13)
  assert.ok(await dialog.locator('button.gamepad-focus:focus').count())
  await press(0)
  assert.equal(await dialog.isVisible(), false)
  await press(5)
  assert.equal(await page.locator('h1').textContent(), 'Atrium · 1975')
  await dragView(page, 400, 270)
  await press(15)
  assert.ok(await page.locator('#records.gamepad-focus:focus').count())
  await press(0)
  assert.equal(await dialog.locator('h2').innerText(), 'Record shop')
  await press(1)
  assert.ok(await page.locator('canvas:focus').count())
  await press(5)
  assert.equal(await page.locator('h1').textContent(), 'Gallery · 1975')
  await press(0)
  assert.equal(await dialog.isVisible(), true)
  await press(1)
  assert.equal(await dialog.isVisible(), false)
  await pad.evaluate((p) => {
    p.axes[1] = 1
  })
  await page.clock.runFor(1000)
  assert.equal(await page.locator('h1').textContent(), 'Atrium · 1975')
  assert.deepEqual(errors, [])
})

async function developmentStarter(t: TestContext) {
  const server = await createServer({
    configFile: 'apps/starter/vite.config.ts',
    logLevel: 'error',
    cacheDir: resolve('.cache/starter-test'),
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => server.close())
  await server.listen()
  const url = server.resolvedUrls!.local[0]
  const page = await openPage(t, { hasTouch: true })
  await page.goto(url)
  await page.waitForFunction(() => document.querySelector('canvas')!.width === innerWidth)
  return page
}

test('the starter development page uses the same rendered controls without rewriting a repeated visit', async (t) => {
  const page = await developmentStarter(t)
  await page.locator('#gallery').tap()
  await page.getByText('Gallery · 1975').waitFor()
  const repeated = await page.locator('#gallery').evaluate(async (button) => {
    const writes: MutationRecord[] = []
    const observer = new MutationObserver((records) => writes.push(...records))
    observer.observe(document.querySelector('header')!, {
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-current'],
      childList: true,
      characterData: true,
    })
    if (!(button instanceof HTMLButtonElement)) throw new Error('Missing room button')
    button.click()
    await new Promise(requestAnimationFrame)
    observer.disconnect()
    return writes.length
  })
  assert.equal(repeated, 0)
  await page.locator('canvas').focus()
  await page.keyboard.press('1')
  await page.getByText('Atrium · 1975').waitFor()
})

const browserFixture = `/@fs/${resolve('test/starter-browser.ts')}`

test('stock Three.js spends upload slices only on new, changed or disposed textures', async (t) => {
  const page = await developmentStarter(t)
  const slices = await page.evaluate(async (path) => {
    const example = (await import(path)) as typeof import('./starter-browser.ts')
    return example.textureSlices()
  }, browserFixture)
  assert.deepEqual(slices, { cold: 1, warm: 0, changed: 1, disposed: 1, reused: 0 })
})

test('a prepared year change links nothing in Chrome, including after a lost context', async (t) => {
  const page = await developmentStarter(t)
  const [cold, prepared] = await page.evaluate(async (path) => {
    const example = (await import(path)) as typeof import('./starter-browser.ts')
    return Promise.all([example.otherYears(false), example.otherYears(true)])
  }, browserFixture)
  const visit = (idle: number, change: number) => ({
    arrival: { links: 1, triangles: 2 },
    idle,
    change: { links: change, triangles: 2 },
  })
  assert.deepEqual(cold, { first: visit(0, 1), during: 0, second: visit(0, 1) })
  assert.deepEqual(prepared, { first: visit(1, 0), during: 0, second: visit(1, 0) })
})

test('one place can run on separate canvases, recover a failed year and retire during a visit', {
  timeout: 30000,
}, async (t) => {
  const page = await developmentStarter(t)
  const result = await page.evaluate(async (path) => {
    const example = (await import(path)) as typeof import('./starter-browser.ts')
    return example.overlappingVisits()
  }, browserFixture)
  assert.deepEqual(result.afterFailure, [false, '1975', 'atrium', 1])
  assert.deepEqual(result.blocked, [6, 'atrium', 'gallery', 0])
  assert.deepEqual(result.active, [true, '1975', 'gallery', '1999', 'atrium', null])
  assert.equal(result.crossing[0], 'gallery')
  assert.ok(Math.abs(Number(result.crossing[1]) + 2) < 1e-8)
  assert.equal(result.crossing[2], 6)
  assert.deepEqual(result.superseded, [true, false, 'gallery', '1999'])
  assert.deepEqual(result.retired, [true, false, false, 1, 0, false])
})

test('a prebuilt walkthrough draws on demand and stops drawing after disposal', {
  timeout: 30000,
}, async (t) => {
  const page = await developmentStarter(t)
  const result = await page.evaluate(async (path) => {
    const example = (await import(path)) as typeof import('./starter-browser.ts')
    return example.scheduledDraws()
  }, browserFixture)
  assert.deepEqual(result, {
    aborted: true,
    ready: true,
    firstArrival: true,
    initial: 1,
    idle: 1,
    moved: 2,
    resized: 3,
    done: 3,
  })
})

test('GET BUSY honors Data Saver and retries missing artwork only on a later visit', async (t) => {
  const starter = await openStarter(t, { saveData: true, failFirst: true })
  const { page, errors } = starter
  await page.waitForFunction(() => document.querySelector('canvas')?.dataset.draws)
  assert.equal(starter.murals, 0)

  const failure = page.waitForResponse((r) => r.url().endsWith('.json'))
  await page.locator('#gallery').click()
  assert.equal((await failure).status(), 503)
  await page.getByText('Gallery · 1975').waitFor()
  await page.clock.runFor(750)
  assert.equal(starter.murals, 1)
  await page.locator('#history').click()
  await page.getByRole('dialog', { name: 'Gallery' }).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#atrium').click()
  await page.getByText('Atrium · 1975').waitFor()
  await page.clock.runFor(250)
  assert.equal(starter.murals, 1)

  await page.locator('canvas').evaluate((el) => el.removeAttribute('data-draws'))
  await page.locator('#gallery').click()
  await page.waitForFunction(() => document.querySelector('canvas')?.dataset.draws?.includes('45'))
  assert.equal(starter.murals, 2)
  assert.deepEqual(errors, [])
})
