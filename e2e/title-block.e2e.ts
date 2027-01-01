import { applyOps, createDocument, Registry, serializeDocument, toDXF, type NodeInput, type Op } from '@opencalque/core'
import { expect, test, type Page } from '@playwright/test'
import { choose, drawing, failOnErrors, objectRows, openEditor, pickIn, recordSaves, startWith } from './support'

/** The title block of the drawing's own: started, changed, put aside, and taken from a file, as a person does. */

failOnErrors()

const plan = drawing({
  sheet: { id: 'sheet', type: 'paper', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Floor plan', x: 0, y: 0, width: 42000, height: 29700, scale: 100, titleBlock: { number: 'A-101' } },
})

const settings = async (page: Page) => {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Type a command…').fill('Drawing settings')
  await page.keyboard.press('Enter')
  return page.getByRole('dialog', { name: 'Drawing settings' })
}
const last = async (page: Page): Promise<any> => {
  const before = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+Shift+S')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBeGreaterThan(before)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
}
const nodes = (doc: any, type: string): any[] => Object.values(doc.nodes).filter((node: any) => node.type === type)

test.beforeEach(async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
})

test("draws a title block of the drawing's own on its sheets, edited from the settings and from a sheet, and puts it aside", async ({ page }) => {
  const dialog = await settings(page)
  const layout = dialog.locator('.pref-field', { hasText: 'Title block' }).locator('.select')
  await pickIn(page, layout, 'One of your own')
  await expect(dialog.getByText('180 × 60 mm')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  const doc = await last(page)
  expect(nodes(doc, 'component')).toMatchObject([{ titleBlock: true }])
  expect(nodes(doc, 'text').map((node) => node.text)).toEqual(expect.arrayContaining(['{project}', '{number}', 'Sheet no.']))

  // A sheet types its revisions, and has nothing to tick: the block shows what it was drawn with.
  await objectRows(page).filter({ hasText: 'Floor plan' }).click()
  await expect(page.locator('.title-entry .yes-no')).toHaveCount(0)
  await expect(page.locator('.title-entry', { hasText: 'Revisions' })).toHaveCount(1)
  await page.locator('[data-panel="properties"]').getByRole('button', { name: 'Edit the title block' }).click()
  await expect(page.locator('.breadcrumb')).toContainText('Title block')
  await expect(objectRows(page).filter({ hasText: '{number}' })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('.breadcrumb')).toHaveCount(0)

  // From the command palette too.
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Type a command…').fill('Edit the title block')
  await page.keyboard.press('Enter')
  // The page leads the way there, and a click on it goes back, the sheet selected as it was.
  await expect(page.locator('.breadcrumb .crumb')).toHaveText(['Page 1', 'Title block'])
  await page.locator('.breadcrumb button.crumb', { hasText: 'Page 1' }).click()
  await expect(page.locator('.breadcrumb')).toHaveCount(0)
  await expect(page.locator('[data-panel="properties"]').getByRole('button', { name: 'Edit the title block' })).toBeVisible()

  // So it does from what is on every sheet.
  await page.locator('[data-panel="properties"]').getByRole('button', { name: 'Draw something for every sheet' }).click()
  await expect(page.locator('.breadcrumb .crumb')).toHaveText(['Page 1', 'On every sheet'])
  await page.locator('.breadcrumb button.crumb', { hasText: 'Page 1' }).click()
  await expect(page.locator('.breadcrumb')).toHaveCount(0)
  await page.keyboard.press('Control+z')

  // Back in the corner, it is kept aside, and found again as it was.
  const again = await settings(page)
  await pickIn(page, again.locator('.pref-field', { hasText: 'Title block' }).locator('.select'), 'In the bottom right corner')
  await expect(again.getByRole('button', { name: 'Edit the title block' })).toHaveCount(0)
  await again.getByRole('button', { name: 'Done' }).click()
  expect(nodes(await last(page), 'component')).toMatchObject([{ titleBlock: false }])
})

test('takes the title block of a file, a drawing or a DXF, in place of the one there', async ({ page }) => {
  const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: node as NodeInput })
  const box = (parent: string, width: number, says: string) => [add({ parent, type: 'rect', x: 0, y: 0, width, height: 40, style: { fill: 'none' } }), add({ parent, type: 'text', x: 3, y: 10, text: says, size: 4 })]
  const office = applyOps(createDocument('Office'), [add({ type: 'component', id: 'ours', name: 'Ours', titleBlock: true }), ...box('ours', 170, 'Office {sheet}')])
  const dxf = toDXF(applyOps(createDocument('Block'), box('page_1', 150, 'DXF {number}')), 'page_1', new Registry())

  const dialog = await settings(page)
  await pickIn(page, dialog.locator('.pref-field', { hasText: 'Title block' }).locator('.select'), 'One of your own')
  const take = () => dialog.getByRole('button', { name: 'Take one from a file…' }).click()
  await choose(page, take, 'plain.opencalque', plan)
  await expect(page.getByText('plain.opencalque has no title block of its own.')).toBeVisible()
  await choose(page, take, 'office.opencalque', serializeDocument(office))
  await expect(dialog.getByText('170 × 40 mm')).toBeVisible()
  await choose(page, take, 'block.dxf', dxf)
  await expect(dialog.getByText('150 × 40 mm')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  const doc = await last(page)
  expect(nodes(doc, 'component')).toMatchObject([{ titleBlock: true }])
  expect(nodes(doc, 'text').map((node) => node.text)).toEqual(['DXF {number}'])
  // One step to undo each.
  await page.keyboard.press('Control+z')
  expect(nodes(await last(page), 'text').map((node) => node.text)).toEqual(['Office {sheet}'])
})
