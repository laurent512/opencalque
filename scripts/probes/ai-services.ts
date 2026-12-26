import type { Probe } from '../probe'

/*
 * Preferences › AI: the services, each switched on or off with what it needs (the owner's choice:
 * services are switched on here, the model chosen in the composer's picker); Ollama opened to its
 * settings; then the picker, offering the models of every service on.
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', on: ['ollama', 'anthropic'], test: { model: 'quick' } } })))
  await app((oc) => oc.windows.setState({ preferencesOpen: true, preferencesPage: 'ai' }))
  await page.getByText('Services', { exact: true }).waitFor()
  await shot('services')
  await page.locator('.team-name', { hasText: 'Ollama' }).click()
  await shot('ollama opened')
  await page.keyboard.press('Escape')
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  await page.locator('.assistant-model').click()
  await shot('picker')
  return app((oc) => ({ provider: oc.prefs.getState().ai.provider, on: oc.prefs.getState().ai.on }))
}
