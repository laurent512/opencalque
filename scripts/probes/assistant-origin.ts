import type { Probe } from '../probe'

/*
 * Who added what (`origin`): a proposal of the test model approved, one of its walls selected
 * shows "Added by the Assistant" at the bottom of Properties, its title opening the card; the
 * drawing settings clear it all in one step. Needs a dev server (`--url`).
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' } } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  const box = page.locator('.assistant-composer textarea')
  await box.fill('draw a room')
  await box.press('Enter')
  await page.locator('.proposal-card .pill.active').click()
  await page.locator('.proposal-line.applied').waitFor()
  await app((oc) => oc.store.select([Object.values(oc.state().doc.nodes).find((n: any) => n.type === 'wall')!.id]))
  await page.locator('.provenance').waitFor()
  await shot('properties', '.provenance')
  await page.locator('.origin-title').click()
  await page.waitForTimeout(200)
  const focused = await page.evaluate(() => document.activeElement?.closest('[data-proposal]') !== null)
  await app((oc) => oc.run('file.drawingSettings'))
  await shot('settings', '.drawing-settings')
  await page.locator('.drawing-settings button', { hasText: 'Clear the Assistant' }).click()
  const left = await app((oc) => Object.values(oc.state().doc.nodes).filter((n: any) => n.origin).length)
  await shot('cleared', '.drawing-settings')
  return { focused, left }
}
