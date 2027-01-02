import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { after, before, type TestContext, test } from 'node:test'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { createServer, type ViteDevServer } from 'vite'
import { sourceAlias } from '@/tools/aliases.ts'
import { openPage } from './browser.ts'

let server: ViteDevServer
before(async () => {
  server = await createServer({
    configFile: false,
    plugins: [svelte({ configFile: false })],
    resolve: { alias: sourceAlias },
    cacheDir: resolve('.cache/controls-test'),
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true },
  })
  await server.listen()
})
after(() => server?.close())

async function controls(t: TestContext, clock = false) {
  const page = await openPage(t, { hasTouch: true })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'warning' && message.text().includes('svelte.dev'))
      errors.push(message.text())
  })
  t.after(() => assert.deepEqual(errors, []))
  if (clock) {
    await page.clock.install({ time: new Date(0) })
    await page.clock.pauseAt(new Date(10_000))
  }
  await page.goto(new URL('test/controls.html', server.resolvedUrls!.local[0]).href)
  await page.locator('#walkthrough-stats').waitFor()
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  return { page, click }
}

test('banners wait for dwell and switch delays, then retire until restored', async (t) => {
  const { page, click } = await controls(t, true)
  const banner = page.locator('#banner')
  const reach = page.locator('#reach')
  await click('Print')
  await page.clock.runFor(99)
  assert.equal(await banner.count(), 0)
  await page.clock.runFor(1)
  assert.equal(await banner.innerText(), 'Dismiss print')
  await click('Vase')
  assert.equal(await reach.innerText(), 'vase')
  await page.clock.runFor(49)
  assert.equal(await banner.innerText(), 'Dismiss print')
  await page.clock.runFor(1)
  assert.equal(await banner.innerText(), 'Dismiss vase')
  await page.clock.runFor(500)
  assert.equal(await banner.count(), 0)
  await click('Leave')
  await click('Vase')
  await page.clock.runFor(1000)
  assert.equal(await banner.count(), 0)
  await click('Options')
  await click('Restore')
  await click('Close')
  assert.equal(await banner.innerText(), 'Dismiss vase')
  await click('Exit')
  await page.clock.runFor(20)
  assert.equal(await banner.innerText(), 'Dismiss exit')
})

test('looking away ends unfinished dwell and grace without canceling a notification', async (t) => {
  const { page, click } = await controls(t, true)
  const reach = page.locator('#reach')
  await click('Print')
  await click('Look away')
  await page.clock.runFor(200)
  assert.equal(await page.locator('#banner').count(), 0)
  assert.equal(await reach.innerText(), 'print')
  await click('Look away')
  await page.clock.runFor(50)
  assert.equal(await reach.innerText(), '')
  await click('Print')
  await page.clock.runFor(100)
  await click('Look away')
  assert.equal(await page.locator('#banner').count(), 1)
  await click('Leave')
  assert.equal(await reach.innerText(), '')
  await page.clock.runFor(499)
  assert.equal(await page.locator('#banner').count(), 1)
  await page.clock.runFor(1)
  assert.equal(await page.locator('#banner').count(), 0)
})

test('hover and focus pause reading time and restored banners wait for the dialog to close', async (t) => {
  const { page, click } = await controls(t, true)
  await click('Print')
  await page.clock.runFor(200)
  const button = page.locator('#banner button')
  // Opening a dialog mid-read preserves the remaining 400 ms.
  await page.locator('#options').evaluate((dialog: HTMLDialogElement) => dialog.showModal())
  await page.clock.fastForward(700)
  assert.equal(await button.count(), 1)
  await click('Close')
  await page.locator('#options').waitFor({ state: 'hidden' })
  await button.hover()
  await page.clock.runFor(600)
  assert.ok(await button.isVisible())
  await button.focus()
  await page.mouse.move(0, 0)
  await page.clock.runFor(600)
  assert.ok(await button.isVisible())
  await page.locator('main canvas').focus()
  await page.clock.runFor(399)
  assert.ok(await button.isVisible())
  await page.clock.runFor(1)
  assert.equal(await button.count(), 0)

  await click('Vase')
  await page.clock.runFor(100)
  await click('Dismiss vase')
  await click('Leave')
  await click('Vase')
  await page.clock.runFor(200)
  assert.equal(await button.count(), 0)
  await click('Options')
  await click('Restore')
  await page.clock.runFor(600)
  assert.equal(await button.count(), 0)
  // Chrome delivers close in a separate task. Start the clock at that event.
  await page.locator('#options').evaluate(
    (dialog: HTMLDialogElement) =>
      new Promise<void>((resolve) => {
        dialog.addEventListener('close', () => resolve(), { once: true })
        dialog.close()
      })
  )
  assert.equal(await button.innerText(), 'Dismiss vase')
  await page.clock.runFor(499)
  assert.ok(await button.isVisible())
  await page.clock.runFor(1)
  assert.equal(await button.count(), 0)
})

test('declarative modal opens pause until the last dialog closes, canceled opens do not pause', async (t) => {
  const { page, click } = await controls(t, true)
  const banner = page.locator('#banner')
  await click('Print')
  await page.clock.runFor(200)
  await click('Command')
  await page.locator('#options[open]').waitFor()
  await page.clock.runFor(700)
  assert.equal(await banner.count(), 1)
  await page.evaluate(() => {
    const second = document.createElement('dialog')
    second.id = 'nested'
    document.body.append(second)
    second.showModal()
    document.querySelector<HTMLDialogElement>('#options')!.close()
  })
  await page.clock.runFor(700)
  assert.equal(await banner.count(), 1)
  await page.evaluate(() => {
    document.querySelector<HTMLDialogElement>('#nested')!.remove()
    document
      .querySelector('#options')!
      .addEventListener('beforetoggle', (e) => e.preventDefault(), { once: true })
  })
  await click('Command')
  assert.equal(await page.locator('#options[open]').count(), 0)
  await page.clock.runFor(399)
  assert.equal(await banner.count(), 1)
  await page.clock.runFor(1)
  assert.equal(await banner.count(), 0)
})

test('touch capture transfers from the nested button to the banner for the whole swipe', async (t) => {
  const { page, click } = await controls(t, true)
  const client = await page.context().newCDPSession(page)
  await click('Print')
  await page.clock.runFor(100)
  const row = page.locator('#banner')
  const button = await row.locator('button').boundingBox()
  const box = await row.boundingBox()
  assert.ok(button && box)
  const x = button.x + button.width / 2
  const y = button.y + button.height / 2
  for (const distance of [0.25, 0.6]) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (let i = 1; i <= 5; i++) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x + (box.width * distance * i) / 5, y }],
      })
    }
    await page.clock.runFor(700)
    await page.waitForFunction(
      (expected) => {
        const moved = document.querySelector('#banner')?.getBoundingClientRect()
        return moved && Math.abs(moved.x - expected) < 2
      },
      box.x + box.width * distance,
      { timeout: 1000 }
    )
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    if (distance < 0.45) {
      await row.evaluate((el) =>
        Promise.all(el.getAnimations().map((a) => a.finished)).then(() => {})
      )
      assert.equal((await row.boundingBox())?.x, box.x)
    }
  }
  await row.waitFor({ state: 'detached', timeout: 1000 })
})

test('a swipe dismisses only its row and clearing a saved choice moves focus', async (t) => {
  const { page, click } = await controls(t)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await click('Print')
  const banner = page.locator('#banner')
  await banner.waitFor()
  await banner.hover()
  const swipe = async (selector: string, distance: number) => {
    const box = await page.locator(selector).boundingBox()
    assert.ok(box)
    const x = box.x + box.width * 0.1
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + box.width * distance, y, { steps: 4 })
    await page.mouse.up()
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
  }
  await swipe('#banner', 0.25)
  assert.ok(await banner.isVisible())
  await swipe('#banner', 0.6)
  await banner.waitFor({ state: 'detached', timeout: 1000 })
  await click('Vase')
  await banner.waitFor()
  await click('Saved')
  const rows = page.locator('dialog[open] [data-dismiss]')
  assert.deepEqual(await rows.allTextContents(), ['Remove vase', 'Remove print'])
  await swipe('dialog[open] div:first-of-type', 0.65)
  await page.locator('dialog[open] [data-dismiss]:focus').waitFor({ timeout: 1000 })
  assert.deepEqual(await rows.allTextContents(), ['Remove print'])
  await click('Remove print')
  assert.ok(await page.locator('.close:focus').count())
  await click('Done')
  assert.equal(await banner.count(), 0)
})

test('a bound joystick tracks touch outside its radius and resets on release or cancellation', async (t) => {
  const { page } = await controls(t)
  const client = await page.context().newCDPSession(page)
  const rect = await page.getByRole('group', { name: 'Walk' }).boundingBox()
  assert.ok(rect)
  const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  const movement = page.locator('#movement')
  for (const type of ['touchEnd', 'touchCancel'] as const) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] })
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ ...center, x: center.x + 80 }],
    })
    await page.locator('#movement[data-active=true]', { hasText: '1,0' }).waitFor()
    await client.send('Input.dispatchTouchEvent', { type, touchPoints: [] })
    await page.locator('#movement[data-active=false]').waitFor()
    assert.equal(await movement.innerText(), '0,0')
  }
})

test('years can share a picture and changing rooms replaces the cards whose picture differs', async (t) => {
  const { page, click } = await controls(t)
  const cards = page.locator('.year-picker [data-year]')
  const years = () => cards.evaluateAll((all) => all.map((card) => card.getAttribute('data-year')))
  assert.deepEqual(await years(), ['1980', '1990', '2000'])
  await page.locator('[data-year="2000"]').click()
  assert.equal(await page.locator('.year-description').innerText(), 'blue in 2000')
  assert.deepEqual(
    await cards.evaluateAll((all) => all.map((card) => card.getAttribute('aria-pressed'))),
    ['false', 'false', 'true']
  )
  const before = await cards.elementHandles()
  await click('Arcade')
  assert.deepEqual(await years(), ['1980', '2000'])
  // A reused image element would keep showing the old room until the new picture decodes.
  const connected = (index: number) => before[index].evaluate((card) => card.isConnected)
  assert.equal(await connected(0), false)
  assert.equal(await connected(2), true)
})

test('stats follow the active dialog, restore focus and persist layout choices', async (t) => {
  const { page, click } = await controls(t)
  const picker = page.locator('#stats-light')
  await picker.press('ArrowDown')
  assert.equal(await page.locator(':focus').innerText(), 'Day')
  await page.keyboard.press('ArrowUp')
  assert.equal(await page.locator(':focus').innerText(), 'Night')
  await page.keyboard.press('Enter')
  assert.ok(await page.locator('main canvas:focus').count())
  assert.equal(await picker.getAttribute('aria-label'), 'Light, Night')
  await click('Options')
  await page.locator('dialog > #walkthrough-stats').waitFor()
  await picker.press('ArrowDown')
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('dialog[open] #stats-light:focus').count())
  assert.equal(await picker.getAttribute('aria-expanded'), 'false')
  await click('Close')
  const grip = page.getByRole('button', { name: 'Move stats' })
  await click('Collapse stats')
  await grip.press('ArrowRight')
  const position = await grip.boundingBox()
  assert.ok(position && position.x > 0)
  await page.reload()
  await page.getByRole('button', { name: 'Expand stats' }).waitFor()
  assert.ok(await page.locator('#stats-details').isHidden())
  assert.deepEqual(await grip.boundingBox(), position)
  await grip.press('Enter')
  assert.equal((await grip.boundingBox())?.x, 0)
  await click('Expand stats')
  assert.ok(await page.locator('#stats-details').isVisible())
})

test('native dialog actions share dismissal, tab boundaries and controller selection', async (t) => {
  const { page } = await controls(t)
  const result = await page.evaluate(async () => {
    const ui = '/packages/svelte/dialogs.ts'
    const core = '/packages/core/input/focus.ts'
    const { createDialogs }: typeof import('@/svelte') = await import(ui)
    const { createControllerFocus, wrapTab }: typeof import('@/core') = await import(core)
    const dialogs = createDialogs<string>({ base: 'lobby', scrollbar: {} })
    const [top, base] = ['lift', 'lobby'].map((id) => {
      const el = document.createElement('dialog')
      el.id = id
      el.innerHTML =
        '<button>Close</button><button disabled>Hidden</button><select><option>A</option><option>B</option></select>'
      document.body.append(el)
      const binding = dialogs.modal(el, { id })
      return { el, binding }
    })
    dialogs.showModal('lobby')
    dialogs.showModal('lift')
    const entry = dialogs.activeModal()!
    const focus = createControllerFocus({ first: 'select' })
    entry.dialog.focus()
    for (const key of ['down', 'right'])
      focus.controlDialog(
        entry,
        {
          look: { y: 0 },
          pressed(name) {
            return name === key
          },
        },
        0
      )
    const selected = (document.activeElement as HTMLSelectElement).value
    wrapTab(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }), entry.dialog)
    const wrapped = document.activeElement?.tagName
    let dismissed = 0
    top.binding.update({
      id: 'lift',
      dismiss() {
        dismissed++
      },
    })
    for (const repeat of [false, true])
      top.el.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', repeat, cancelable: true })
      )
    top.el.close()
    const active = dialogs.activeDialog()?.id
    dialogs.closeDialogs()
    for (const { binding, el } of [top, base]) {
      binding.destroy()
      el.remove()
    }
    const root = document.createElement('section')
    root.innerHTML =
      '<canvas tabindex="0"></canvas><button>Next</button><button class="priority">Choose</button>'
    document.body.append(root)
    const canvas = root.querySelector('canvas')!
    const { controlWalkthrough } = createControllerFocus({
      toolbar: { scope: 'section', priority: '.priority', groups: ['button:not(.priority)'] },
    })
    const order = []
    for (const key of ['down', 'down', 'back']) {
      controlWalkthrough(
        canvas,
        {
          move: { x: 0, y: 0 },
          look: { x: 0, y: 0 },
          pressed(name) {
            return name === key
          },
        },
        () => {},
        () => {
          order.push(`Back on ${document.activeElement?.textContent}`)
        }
      )
      order.push(document.activeElement?.textContent)
    }
    root.remove()
    return { selected, wrapped, dismissed, active, order }
  })
  assert.deepEqual(result, {
    selected: 'B',
    wrapped: 'BUTTON',
    dismissed: 1,
    active: 'lobby',
    order: ['Choose', 'Next', 'Back on Next', ''],
  })
})

test('cleanup and Back from a replaced dialog leave its new registration intact', async (t) => {
  const { page } = await controls(t)
  const result = await page.evaluate(async () => {
    const ui = '/packages/svelte/dialogs.ts'
    const { createDialogs }: typeof import('@/svelte') = await import(ui)
    const dialogs = createDialogs()
    const old = document.createElement('dialog')
    old.id = 'ticket'
    document.body.append(old)
    const binding = dialogs.modal(old, { id: old.id })
    const current = old.cloneNode() as HTMLDialogElement
    old.replaceWith(current)
    const replacement = dialogs.modal(current, { id: current.id })
    dialogs.showModal(current.id)
    dialogs.dismissDialog(old)
    binding.destroy()
    const active = dialogs.activeDialog() === current
    dialogs.dismissDialog(current)
    replacement.destroy()
    current.remove()
    return { active, closed: !current.open }
  })
  assert.deepEqual(result, { active: true, closed: true })
})
