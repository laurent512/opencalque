import { expect, test, type Page } from '@playwright/test'
import { building } from './build'
import { choose, drawing, failOnErrors, openEditor, recordSaves, startWith } from './support'

/*
 * The wheel zooms the plan while something is dragged on it, wherever the pointer is: over what is
 * dragged (a plan view by its name, which takes the wheel for itself) and over the Pages panel, where
 * it waits to be carried to another page. And, in the panels of pages and layers: a page just added
 * has its name ready to type (a level too), and the layers are searched and shown or hidden all at once.
 */
failOnErrors()

const d = building()
d.page('Sheet')
d.wall([0, 0], [4000, 0])
d.planView('Kitchen', { x: -500, y: -500, width: 3000, height: 1500 }, { at: [0, 5000] })
const plan = d.json()
const row = (page: Page, name: string) => page.locator('[data-panel="pages"] .row.page-row', { hasText: name })
/** How large the plan is drawn: the width on the screen of the plan view's frame. */
const frameWidth = async (page: Page) => (await page.locator('.view-label', { hasText: 'Kitchen' }).boundingBox())!.width

async function open(page: Page) {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await page.locator('.rail-tab[title="Pages"]').click()
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
}

test('a plan view dragged by its name: the wheel zooms the plan, over its name and over the Pages panel', async ({ page }) => {
  await open(page)
  const name = page.locator('.view-label .view-frame-name', { hasText: 'Kitchen' })
  const from = (await name.boundingBox())!
  const before = await frameWidth(page)
  await page.mouse.move(from.x + 10, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 40, from.y + 40, { steps: 4 })
  // Over its own name, which goes with the pointer.
  await page.mouse.wheel(0, 300)
  await expect.poll(() => frameWidth(page)).toBeLessThan(before * 0.9)
  const smaller = await frameWidth(page)
  // Over the Pages panel.
  const sheet = (await row(page, 'Sheet').boundingBox())!
  await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2, { steps: 6 })
  await page.mouse.wheel(0, 300)
  await expect.poll(() => frameWidth(page)).toBeLessThan(smaller * 0.9)
  await page.mouse.up()
  await expect(row(page, 'Sheet')).toHaveClass(/selected/)
})

test('zoomed out during a drag, what is dragged keeps up with the pointer', async ({ page }) => {
  await open(page)
  const name = page.locator('.view-label .view-frame-name', { hasText: 'Kitchen' })
  const from = (await name.boundingBox())!
  // Held 10 px into its name: wherever the pointer goes, the name starts 10 px to its left.
  await page.mouse.move(from.x + 10, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 40, from.y + 40, { steps: 4 })
  const before = await frameWidth(page)
  await page.mouse.wheel(0, 300)
  await expect.poll(() => frameWidth(page)).toBeLessThan(before * 0.9)
  await page.mouse.move(from.x + 240, from.y + 140, { steps: 8 })
  await expect.poll(async () => (await name.boundingBox())!.x).toBeCloseTo(from.x + 230, -1)
  await page.mouse.up()
})

test('with nothing dragged, the wheel over the Pages panel leaves the plan as it is', async ({ page }) => {
  await open(page)
  const before = await frameWidth(page)
  const sheet = (await row(page, 'Sheet').boundingBox())!
  await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(200)
  expect(await frameWidth(page)).toBeCloseTo(before, 0)
})

test('a page just added has its name ready to type', async ({ page }) => {
  await open(page)
  await page.locator('[data-panel="pages"]').getByRole('button', { name: 'Add page' }).click()
  const input = page.locator('[data-panel="pages"] .inline-input')
  await expect(input).toBeFocused()
  await page.keyboard.type('Ground floor plan')
  await page.keyboard.press('Enter')
  await expect(row(page, 'Ground floor plan')).toHaveClass(/selected/)
})

test('a level just added has its name ready to type, as a page has', async ({ page }) => {
  await open(page)
  await page.locator('[data-panel="pages"]').getByRole('button', { name: /^Add levels to / }).click()
  const input = page.locator('[data-panel="pages"] .inline-input')
  await expect(input).toBeFocused()
  await page.keyboard.type('First floor')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-panel="pages"] .row.page-level', { hasText: 'First floor' })).toHaveClass(/selected/)
})

test('the layers are searched by name, and shown or hidden all at once from the "···" menu', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const layers = { layer_1: { id: 'layer_1', name: 'Walls', order: 'a0' }, l2: { id: 'l2', name: 'Plumbing', order: 'a1' }, l3: { id: 'l3', name: 'Électricité', order: 'a2', visible: false } }
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({}, { layers }))
  const panel = page.locator('[data-panel="layers"]')
  if (!(await panel.isVisible())) await page.locator('.rail-tab[title="Layers"]').click()
  const names = panel.locator('.row .editable')
  await expect(names).toHaveText(['Walls', 'Plumbing', 'Électricité'])
  await panel.getByRole('button', { name: 'Search the layers…' }).click()
  // Without its accents, and in any case.
  await page.keyboard.type('electr')
  await expect(names).toHaveText(['Électricité'])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(names).toHaveCount(3)
  await panel.getByRole('button', { name: 'Layer actions' }).click()
  await page.getByRole('menuitem', { name: 'Show all layers' }).click()
  let doc = JSON.parse(await (async () => {
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
    return page.evaluate(() => (window as any).saves.at(-1))
  })())
  expect(Object.values(doc.layers).every((layer: any) => layer.visible !== false)).toBe(true)
  await panel.getByRole('button', { name: 'Layer actions' }).click()
  await page.getByRole('menuitem', { name: 'Hide all layers' }).click()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(2)
  doc = JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
  expect(Object.values(doc.layers).every((layer: any) => layer.visible === false)).toBe(true)
})
