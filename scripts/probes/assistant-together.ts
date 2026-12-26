import type { Probe } from '../probe'

/*
 * Experts side by side (phase 4 of the spec): the dev server's test model, asked "kitchen together",
 * has the Assistant consult the kitchen designer and the heating engineer in one step: two cursors
 * at once, and a radiator where a unit goes, two cards in conflict (apps/web/devModel.ts). Then See
 * both, the filter on one expert, its file, the 3D with both previewed, and Approve anyway. Needs a
 * dev server (`--url`).
 */
export default async function ({ app, shot, page, open, building }: Probe) {
  // A room the kitchen goes in (the units stand along its top wall, from x 600 at y 400), so the 3D has walls to show, low enough to see over.
  const d = building()
  d.box(300, 200, 2600, 2400, { thickness: 200, height: 1000 })
  await open(d)
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', test: { model: 'quick' }, team: true, apply: 'approve' } })))
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  await app((oc) => oc.store.useStore.setState({ view: { x: 200, y: 200, zoom: 0.18 } }))
  const box = page.locator('.assistant-composer textarea')
  await box.fill('lay out the kitchen together, slow')
  await box.press('Enter')
  // Both at work: two cursors.
  await page.waitForTimeout(1800)
  const working = await app((oc) => Object.keys(oc.assistant.work.getState().cursors))
  await shot('two at work')
  await page.locator('.assistant-turn').last().scrollIntoViewIfNeeded()
  await shot('the team at work', '[data-panel="assistant"]')
  await page.locator('.proposal-conflict').first().waitFor({ timeout: 40_000 })
  await page.waitForTimeout(800)
  await shot('in conflict', '[data-panel="assistant"]')
  await page.locator('.proposal-conflict .text-button', { hasText: 'See both' }).first().click()
  await page.waitForTimeout(500)
  await shot('both on the plan')
  // The same two cards over the 3D.
  await app((oc) => oc.run('view.toggle3d'))
  await page.waitForTimeout(4000)
  await shot('both in 3D')
  await app((oc) => oc.run('view.toggle3d'))
  // Only the heating engineer, then its file.
  await page.locator('.filter-pill', { hasText: 'Heating' }).click()
  await page.waitForTimeout(300)
  await shot('filtered', '[data-panel="assistant"]')
  await page.locator('.filter-pill', { hasText: 'Heating' }).click({ button: 'right' })
  await page.locator('.expert-dossier').waitFor()
  await shot('file')
  await page.keyboard.press('Escape')
  await page.locator('.filter-pill', { hasText: 'Heating' }).click()
  // Approve the kitchen anyway: the radiator goes out of date, and Approve all has nothing left.
  await app((oc) => {
    const card = Object.values(oc.assistant.review.getState().proposals).find((p: any) => p.title === 'Kitchen units') as any
    oc.assistant.approve(card.id)
  })
  await page.waitForTimeout(400)
  const statuses = await app((oc) => Object.values(oc.assistant.review.getState().proposals).map((p: any) => `${p.speaker ?? 'assistant'}: ${p.status}`))
  await page.locator('.proposal-card.is-stale, .proposal-card').filter({ hasText: 'Kitchen radiator' }).last().scrollIntoViewIfNeeded()
  await shot('after approve anyway', '[data-panel="assistant"]')
  return { working, statuses }
}
