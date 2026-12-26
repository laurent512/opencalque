import type { Probe } from '../probe'

/*
 * What an empty conversation of the Assistant shows (its welcome and its team), the New conversation button beside the conversations, and the experts offered after `@`
 * with their icons. Needs a dev server (`--url`) for the test model.
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' }, team: true, apply: 'approve' } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  await page.locator('.assistant-welcome').waitFor()
  await shot('welcome', '[data-panel="assistant"]')
  await page.locator('.assistant-composer textarea').fill('@')
  await page.locator('.assistant-suggest').waitFor()
  await shot('at', '[data-panel="assistant"]')
}
