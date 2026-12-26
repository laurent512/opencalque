import type { Probe } from '../probe'

/*
 * A proposal of the Assistant previewed on the plan: the test model of the dev server draws a room
 * ("draw"), beside a wall already there, and its card's Preview shows it over the plan faded, with
 * the banner to approve or decline it there. Needs a dev server (`--url`).
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', team: false, test: { model: 'quick' } } })))
  await app((oc) => oc.store.apply([{ op: 'add_node', node: { id: 'w0', type: 'wall', parent: 'page_1', a: { x: -3000, y: -2000 }, b: { x: 8000, y: -2000 }, thickness: 200 } }]))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  const box = page.locator('.assistant-composer textarea')
  await box.fill('draw a room')
  await box.press('Enter')
  await page.locator('.proposal-card').waitFor()
  // The preview opens by itself when the card comes.
  await page.locator('.assistant-banner').waitFor()
  await page.waitForTimeout(300)
  await shot('previewed')
  await app((oc) => oc.store.useStore.setState({ view: { x: 250, y: 150, zoom: 0.12 } }))
  await page.waitForTimeout(200)
  await shot('previewed-close')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  const closed = await page.locator('.assistant-banner').count()
  await page.locator('.proposal-card').hover()
  await page.waitForTimeout(200)
  await shot('hovered')
  return { closed }
}
