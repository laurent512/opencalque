import type { Probe } from '../probe'

/*
 * The Assistant panel answering in Markdown: the dev server's test model, asked with the word
 * "markdown", writes bold, a list, a table and a quote (`apps/web/devModel.ts`). Needs a dev server
 * (`--url`), which serves the test model.
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' } } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  await shot('panel open')
  const box = page.locator('.assistant-composer textarea')
  await box.fill('markdown please')
  await box.press('Enter')
  await page.locator('.assistant-entry.assistant table').waitFor()
  await page.waitForTimeout(500)
  await shot('assistant', '[data-panel="assistant"]')
  return page.locator('.assistant-entry.assistant').innerHTML()
}
