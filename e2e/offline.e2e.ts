import { expect, test } from '@playwright/test'
import { canvas, failOnErrors, openEditor, startWith } from './support'

/** Opened once, the web app opens again with no network, from the copy it keeps; it can be installed as an app. */

failOnErrors()

test('the web app opens again with no network once it has been opened', async ({ page, context }) => {
  await startWith(page)
  await openEditor(page)
  // It offers itself to be installed, with its name and its icon.
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href)).json())
  expect(manifest).toMatchObject({ name: 'OpenCalque', display: 'standalone' })
  // Its worker has kept the editor.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).filter((key) => key.startsWith('opencalque-')).length)).toBe(1)
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#splash:not(.leaving)')).toHaveCount(0)
  await expect(canvas(page)).toBeVisible()
  await context.setOffline(false)
})
