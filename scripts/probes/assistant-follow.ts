import type { Probe } from '../probe'

/*
 * The Assistant working off the screen: a marker at the edge of the canvas points to its cursor,
 * and a click on it makes the view follow the cursor (`followWork` in `canvas/AssistantLayer.tsx`).
 * Needs a dev server (`--url`).
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' } } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  // The room the test model draws, from the origin, well off to the right of the view.
  await app((oc) => oc.store.useStore.setState({ view: { x: -2000, y: 250, zoom: 0.06 } }))
  const box = page.locator('.assistant-composer textarea')
  await box.fill('draw a room')
  await box.press('Enter')
  const marker = page.locator('.assistant-marker')
  await marker.waitFor()
  await shot('marker')
  await marker.click()
  await page.waitForTimeout(500)
  await shot('following')
  return { view: await app((oc) => oc.state().view), marker: await marker.isVisible() }
}
