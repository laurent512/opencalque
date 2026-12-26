import type { Probe } from '../probe'

/*
 * The shield of the composer (`panels/ApplyModeButton.tsx`): its list of modes, each with what it
 * does under its name; then "Approve the safe changes", in which the room the test model draws (no problem,
 * nothing removed) is applied as it comes, its card saying it was approved for the person.
 * Needs a dev server (`--url`).
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', team: false, test: { model: 'quick' } } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  await page.locator('.apply-mode').click()
  await page.locator('.apply-mode-row', { hasText: 'Approve the safe changes' }).hover()
  await page.waitForTimeout(150)
  await shot('modes')
  await page.locator('.apply-mode-row', { hasText: 'Approve the safe changes' }).click()
  const box = page.locator('.assistant-composer textarea')
  await box.fill('draw a room')
  await box.press('Enter')
  await page.locator('.proposal-line.applied').waitFor()
  await page.waitForTimeout(1500)
  await shot('approved-for-me', '[data-panel="assistant"]')
  return {
    state: await page.locator('.proposal-line.applied .proposal-line-state').textContent(),
    walls: await app((oc) => Object.values(oc.state().doc.nodes).filter((n: any) => n.type === 'wall').length),
  }
}
