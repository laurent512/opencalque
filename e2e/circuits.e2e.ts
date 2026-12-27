import { expect, test } from '@playwright/test'
import { choose, drawing, drawingOnScreen, failOnErrors, openEditor, pickIn, recordSaves, startWith } from './support'

/*
 * Circuits (#141): two sockets selected are put on a new circuit from Properties, which stays in
 * front while the Circuits panel opens with it there; its number is then written beside them on the plan.
 */

failOnErrors()

const socket = (id: string, x: number) => ({ id, type: 'parametric', kind: 'elec.socket', parent: 'page_1', layer: 'layer_1', order: `a${x / 1000}`, x, y: 1000, props: {} })

test('sockets selected go on a new circuit from Properties, listed in the Circuits panel', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({ s1: socket('s1', 1000), s2: socket('s2', 3000), s3: socket('s3', 5000) }))
  const at = await drawingOnScreen(page)
  await page.mouse.click(...at(1000, 1000))
  await page.keyboard.down('Shift')
  await page.mouse.click(...at(3000, 1000))
  await page.keyboard.up('Shift')
  const field = page.locator('[data-panel="properties"] .field', { hasText: /^Circuit/ }).locator('.select').first()
  await field.scrollIntoViewIfNeeded()
  await pickIn(page, field, 'New circuit')
  // Properties stays in front, where it was chosen, the Circuits panel opened behind it when they share a group.
  await expect(field).toContainText('C1 · Sockets')
  await page.getByRole('radiogroup', { name: 'Circuit on plan' }).getByRole('radio', { name: 'Yes' }).click()
  const tab = page.getByRole('tab', { name: 'Circuits' })
  if (await tab.count()) await tab.click()
  // A circuit of sockets (20 A, so 12 points at most), the two on it, the third on none.
  const panel = page.locator('[data-panel="circuits"]')
  await expect(panel.locator('.circuit-row', { hasText: 'C1' })).toContainText('Sockets')
  await expect(panel.locator('.circuit-row', { hasText: 'C1' })).toContainText('2/12')
  await expect(panel).toContainText('One object is on no circuit')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  const circuits = Object.values(saved.networks) as any[]
  expect(circuits).toHaveLength(1)
  expect(circuits[0]).toMatchObject({ domain: 'electrical', use: 'sockets' })
  expect(saved.nodes.s1).toMatchObject({ networks: [circuits[0].id], showCircuit: true })
  expect(saved.nodes.s2).toMatchObject({ networks: [circuits[0].id], showCircuit: true })
  expect(saved.nodes.s3.networks).toBeUndefined()
})
