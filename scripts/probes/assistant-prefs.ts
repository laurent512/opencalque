import type { Probe } from '../probe'

/*
 * Preferences › AI with the experts: Call on experts, then the team: a row per speaker with its
 * colour and whether it is in the team; the electrician opened, to what it is told of its trade,
 * what it may change and the rules it goes by.
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' }, team: true, colors: { kitchen: '#f4b6c2' }, expertsOff: ['landscape'] } })))
  await app((oc) => oc.windows.setState({ preferencesOpen: true, preferencesPage: 'ai' }))
  await page.getByText('Call on experts').scrollIntoViewIfNeeded()
  await shot('ai')
  await page.locator('.team-name', { hasText: 'Electrician' }).click()
  await page.locator('.team-detail').scrollIntoViewIfNeeded()
  await shot('electrician')
  return null
}
