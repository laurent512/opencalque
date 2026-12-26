import type { Probe } from '../probe'

/*
 * A proposal of the Assistant: the dev server's test model, asked with the word "draw", draws a
 * room of four walls, which become a card to preview, approve or decline (`ai/proposals.ts`). Needs
 * a dev server (`--url`), which serves the test model.
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' } } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  const box = page.locator('.assistant-composer textarea')
  await box.fill('draw a room')
  await box.press('Enter')
  await page.locator('.proposal-card').waitFor()
  await page.waitForTimeout(300)
  const before = await app((oc) => oc.summary())
  await shot('proposed', '[data-panel="assistant"]')
  await page.locator('.proposal-card .pill.active').click()
  await page.locator('.proposal-line.applied').waitFor()
  await shot('applied', '[data-panel="assistant"]')
  const after = await app((oc) => ({ summary: oc.summary(), origins: Object.values(oc.state().doc.nodes).filter((n: any) => n.origin).map((n: any) => n.origin.added?.by) }))
  await page.locator('.proposal-undo').click()
  await page.locator('.proposal-line.undone').waitFor()
  await shot('undone', '[data-panel="assistant"]')
  return { before, after, undone: await app((oc) => oc.summary()) }
}
