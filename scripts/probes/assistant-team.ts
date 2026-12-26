import type { Probe } from '../probe'

/*
 * The experts at work: the dev server's test model, asked with the word "kitchen", plays the team
 * (apps/web/devModel.ts): the Assistant consults the kitchen designer, who plans its route, adds
 * three base units on the Kitchen layer, pins a note and passes a need to the electrician, whom
 * the Assistant brings in at once. In full access (the default) all of it is applied, one line of
 * changes at the foot of the turn; Undo there, then Ctrl+Z, then ↺ beside the message. Needs a dev
 * server (`--url`).
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' }, team: true, apply: 'now' } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  await app((oc) => oc.store.useStore.setState({ view: { x: 200, y: 200, zoom: 0.18 } }))
  const box = page.locator('.assistant-composer textarea')
  await box.fill('lay out the kitchen')
  await box.press('Enter')
  await page.locator('.turn-changes').waitFor({ timeout: 20_000 })
  await page.waitForFunction(() => !(window as any).opencalque.assistant.chat.getState().busy, null, { timeout: 20_000 })
  await page.waitForTimeout(1500)
  await shot('consulted', '[data-panel="assistant"]')
  await shot('plan')
  const consulted = await app((oc) => ({
    summary: oc.summary(),
    layers: Object.values(oc.state().doc.layers ?? {}).map((l: any) => l.name),
    history: oc.state().past.length,
  }))
  await page.locator('.turn-ask-row').first().hover()
  await shot('rewind shown', '[data-panel="assistant"]')
  await page.locator('.turn-changes').getByRole('button', { name: 'Undo' }).click()
  await page.waitForTimeout(300)
  await shot('undone', '[data-panel="assistant"]')
  const undone = await app((oc) => oc.summary())
  // The conversation from its start, a screen at a time.
  const log = page.locator('.assistant-panel .panel-scroll')
  for (let at = 0; at < 4; at++) {
    await log.evaluate((el, at) => (el.scrollTop = at * el.clientHeight), at)
    await shot(`conversation ${at + 1}`, '[data-panel="assistant"]')
  }
  // The picker of experts.
  await page.locator('.to-chip-who').click()
  await page.locator('.expert-picker').waitFor()
  await page.locator('.expert-row', { hasText: 'Electrician' }).hover()
  await page.waitForTimeout(150)
  await shot('picker')
  return { consulted, undone }
}
