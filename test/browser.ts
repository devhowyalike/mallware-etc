import { after, type TestContext } from 'node:test'
import { type Browser, type BrowserContextOptions, chromium } from 'playwright-core'

let shared: Browser | undefined
after(async () => {
  await shared?.close()
})

export async function openPage(t: TestContext, options: BrowserContextOptions) {
  if (!shared?.isConnected()) {
    const args = process.env.CI ? ['--use-angle=swiftshader'] : []
    shared = await chromium.launch({ channel: 'chrome', args })
  }
  const page = await shared.newPage(options)
  t.after(() => page.close())
  return page
}
