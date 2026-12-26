import type { Probe } from '../probe'

/*
 * The Assistant's cursor (`ai/work.ts`, painted by `canvas/AssistantLayer.tsx`): the dev server's
 * test model, asked to draw, adds four walls, which appear one by one as the grey cursor reaches
 * them. Screenshots of the canvas while it works and once it is done. Needs a dev server (`--url`).
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' } } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  // Far enough out that the room the test model draws (4 × 3 m from the origin) is on the screen.
  await app((oc) => oc.store.useStore.setState({ view: { x: 250, y: 250, zoom: 0.06 } }))
  const box = page.locator('.assistant-composer textarea')
  await box.fill('draw a room')
  await box.press('Enter')
  for (const step of [1, 2, 3, 4]) {
    await page.waitForTimeout(300)
    await shot(`working-${step}`)
  }
  await page.locator('.proposal-card').waitFor()
  await page.waitForTimeout(1200)
  await shot('done')
  return { label: await page.locator('.proposal-card').count() }
}
