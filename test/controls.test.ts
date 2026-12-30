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

test('hints wait for dwell and switch delays, then honor expiry and cooldown', async (t) => {
  const { page, click } = await controls(t, true)
  const hint = page.locator('#hint')
  const reach = page.locator('#reach')
  await click('Print')
  assert.equal(await reach.getAttribute('data-pending'), 'print')
  await page.clock.runFor(99)
  assert.equal(await hint.count(), 0)
  await page.clock.runFor(1)
  assert.equal(await hint.innerText(), 'Dismiss print')
  await click('Vase')
  assert.equal(await reach.innerText(), 'vase')
  await page.clock.runFor(49)
  assert.equal(await hint.innerText(), 'Dismiss print')
  await page.clock.runFor(1)
  assert.equal(await hint.innerText(), 'Dismiss vase')
  await page.clock.runFor(500)
  assert.equal(await hint.count(), 0)
  await click('Leave')
  await click('Vase')
  assert.equal(await reach.getAttribute('data-pending'), null)
  await page.clock.runFor(1000)
  assert.equal(await hint.count(), 0)
  await click('Leave')
  await click('Vase')
  await page.clock.runFor(100)
  assert.equal(await hint.innerText(), 'Dismiss vase')
  await click('Exit')
  await page.clock.runFor(20)
  assert.equal(await hint.innerText(), 'Dismiss exit')
})

test('looking away cancels a pending hint while controller reach has a bounded grace period', async (t) => {
  const { page, click } = await controls(t, true)
  const reach = page.locator('#reach')
  await click('Print')
  await click('Look away')
  await page.clock.runFor(200)
  assert.equal(await page.locator('#hint').count(), 0)
  assert.equal(await reach.innerText(), 'print')
  await click('Look away')
  await page.clock.runFor(50)
  assert.equal(await reach.innerText(), '')
  await click('Print')
  await page.clock.runFor(100)
  await click('Look away')
  assert.equal(await page.locator('#hint').count(), 1)
  await click('Leave')
  assert.equal(await reach.innerText(), '')
  assert.equal(await page.locator('#hint').count(), 0)
})

test('hover and focus pause reading time and restored hints wait for the dialog to close', async (t) => {
  const { page, click } = await controls(t, true)
  await click('Print')
  await page.clock.runFor(200)
  const button = page.locator('#hint button')
  // Opening a dialog mid-read preserves the remaining 400 ms.
  await page.locator('dialog').evaluate((dialog: HTMLDialogElement) => dialog.showModal())
  await page.clock.fastForward(700)
  assert.equal(await button.count(), 1)
  await click('Close')
  await page.locator('dialog').waitFor({ state: 'hidden' })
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
  assert.equal(await button.innerText(), 'Dismiss vase')
  // Chrome delivers close in a separate task. Start the clock at that event.
  await page.locator('dialog').evaluate(
    (dialog: HTMLDialogElement) =>
      new Promise<void>((resolve) => {
        dialog.addEventListener('close', () => resolve(), { once: true })
        dialog.close()
      })
  )
  await page.clock.runFor(499)
  assert.ok(await button.isVisible())
  await page.clock.runFor(1)
  assert.equal(await button.count(), 0)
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
