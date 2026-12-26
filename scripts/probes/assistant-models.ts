import type { Probe } from '../probe'

/*
 * The model picker of the composer (`panels/ModelPicker.tsx`), after Claude's: the providers set up
 * down the left (here the test model and Claude with a key), a + to set up another, the models of
 * the one shown scrolling in a height of their own; the thinking effort greyed for Claude; then a search over every provider's models.
 * Needs a dev server (`--url`).
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' }, anthropic: { ...s.ai.anthropic, apiKey: 'probe-key' } } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  await page.locator('.assistant-model').click()
  await page.waitForTimeout(400)
  await shot('test-models', '.assistant-model-card')
  await page.locator('.model-rail button').first().click()
  await page.waitForTimeout(200)
  await shot('claude', '.assistant-model-card')
  // Chosen, Claude is the provider in use: it takes no thinking effort, whose row is greyed, not hidden.
  await page.locator('.model-group button', { hasText: 'Claude Opus 5.5' }).click()
  await page.waitForTimeout(200)
  await shot('claude-chosen', '.assistant-model-card')
  await page.locator('.model-search input').fill('o')
  await page.waitForTimeout(200)
  await shot('search', '.assistant-model-card')
  return { rail: await page.locator('.model-rail button').count() }
}
