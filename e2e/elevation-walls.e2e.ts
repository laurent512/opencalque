import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/** A wall's height and its end, changed in an elevation by the top and the side of its face. */

failOnErrors()

/*
 * Inside a view, the Structure list is of what the view holds (its dimensions, its notes): what it
 * shows of the plan, picked there, is told by Properties.
 */
const thickness = (page: Page) => page.locator('[data-panel="properties"] .field', { has: page.locator('span:text-is("Thickness")') })
const wallPicked = (page: Page) => expect(thickness(page)).toHaveCount(1)
const radiatorPicked = async (page: Page) => {
  await expect(page.locator('[data-panel="properties"] h3', { hasText: 'Radiator' })).toHaveCount(1)
  await expect(thickness(page)).toHaveCount(0)
}

test('the top of a wall dragged in an elevation sets its height, a side moves its end and the wall joined there', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing(
    {
      n: { id: 'n', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
      east: { id: 'east', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a2', a: { x: 6000, y: 0 }, b: { x: 6000, y: 3000 }, thickness: 200 },
      view: { id: 'view', type: 'elevation', parent: 'page_1', layer: 'layer_1', order: 'a3', name: 'North wall', a: { x: 0, y: 1000 }, b: { x: 6000, y: 1000 }, depth: 1500, x: 0, y: 7000 },
    },
    { version: 6 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await objectRows(page).filter({ hasText: 'North wall' }).click()
  const at = await drawingOnScreen(page)
  // The face is drawn from the floor, at y = 7000, up to 2500 above it.
  const drag = async (from: [number, number], to: [number, number]) => {
    const [x, y] = at(...from)
    const [tx, ty] = at(...to)
    await page.mouse.move(x, y, { steps: 2 })
    await page.mouse.down()
    await page.mouse.move((x + tx) / 2, (y + ty) / 2, { steps: 4 })
    await page.mouse.move(tx, ty, { steps: 4 })
    await page.mouse.up()
  }
  // Gone into by a double-click (outside, a click takes the view), a click inside the face selects
  // the wall, which the view outlines.
  const [fx, fy] = at(3000, 6000)
  await page.mouse.dblclick(fx, fy)
  await expect(page.locator('.breadcrumb')).toContainText('North wall')
  await page.mouse.click(fx, fy)
  await wallPicked(page)
  await canvas(page).screenshot({ path: test.info().outputPath('wall-selected.png') })
  await drag([3000, 4500], [3000, 4200])
  await canvas(page).screenshot({ path: test.info().outputPath('elevation-wall.png') })
  // The wall is selected now: its right side, its east end, dragged 1 m to the left.
  await drag([5900, 6000], [4900, 6000])
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes
  expect(Math.abs(nodes.n.height - 2800)).toBeLessThanOrEqual(20)
  expect(Math.abs(nodes.n.b.x - 5000)).toBeLessThan(40)
  // The wall joined at that corner came along, its other end where it was.
  expect(nodes.east.a).toEqual(nodes.n.b)
  expect(nodes.east.b).toEqual({ x: 6000, y: 3000 })
})

test('in an elevation, a click on a radiator picks it even with the wall behind it selected, and the wall again beside it', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await openEditor(page)
  const plan = drawing(
    {
      n: { id: 'n', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
      rad: { id: 'rad', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a2', kind: 'arch.radiator', props: { length: 1200 }, x: 2000, y: 100, rotation: 0 },
      view: { id: 'view', type: 'elevation', parent: 'page_1', layer: 'layer_1', order: 'a3', name: 'North wall', a: { x: 0, y: 1000 }, b: { x: 6000, y: 1000 }, depth: 1500, x: 0, y: 7000 },
    },
    { version: 6 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await objectRows(page).filter({ hasText: 'North wall' }).click()
  const at = await drawingOnScreen(page)
  // Gone into, the wall first, by its face away from the radiator.
  await page.mouse.dblclick(...at(4500, 6000))
  await page.mouse.click(...at(4500, 6000))
  await wallPicked(page)
  // Then the radiator, clicked between its lines, where nothing is drawn: it, not the wall behind.
  await page.mouse.click(...at(2600, 6600))
  await radiatorPicked(page)
  // And the wall again, beside it.
  await page.mouse.click(...at(4500, 6000))
  await wallPicked(page)
})

test('a click in an elevation already selected goes into it, what was clicked picked there; one not selected is only selected', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await openEditor(page)
  const plan = drawing(
    {
      n: { id: 'n', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
      rad: { id: 'rad', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a2', kind: 'arch.radiator', props: { length: 1200 }, x: 2000, y: 100, rotation: 0 },
      view: { id: 'view', type: 'elevation', parent: 'page_1', layer: 'layer_1', order: 'a3', name: 'North wall', a: { x: 0, y: 1000 }, b: { x: 6000, y: 1000 }, depth: 1500, x: 0, y: 7000 },
    },
    { version: 6 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  // Not selected, a click selects the view, and stays outside.
  await page.mouse.click(...at(2600, 6600))
  await expect(page.locator('.breadcrumb', { hasText: 'North wall' })).toHaveCount(0)
  await expect(page.locator('[data-panel="properties"] h3', { hasText: 'Radiator' })).toHaveCount(0)
  // Selected, a click goes into it and picks the radiator there.
  await page.mouse.click(...at(2600, 6600))
  await expect(page.locator('.breadcrumb')).toContainText('North wall')
  await radiatorPicked(page)
  // A double-click from outside does the same, and no more: the radiator picked, inside the view.
  // (Out of it, the view selected; then nothing.)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/North wall/)
  await page.mouse.click(...at(3000, 3000))
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveCount(0)
  await page.mouse.dblclick(...at(2600, 6600))
  await expect(page.locator('.breadcrumb')).toContainText('North wall')
  await radiatorPicked(page)
})

test('in an elevation, the arrow keys move what is picked as the view shows it: up and down raise and lower it, left and right slide it along', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing(
    {
      n: { id: 'n', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
      rad: { id: 'rad', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a2', kind: 'arch.radiator', props: { length: 1200 }, x: 2000, y: 100, rotation: 0 },
      view: { id: 'view', type: 'elevation', parent: 'page_1', layer: 'layer_1', order: 'a3', name: 'North wall', a: { x: 0, y: 1000 }, b: { x: 6000, y: 1000 }, depth: 1500, x: 0, y: 7000 },
    },
    { version: 6 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await objectRows(page).filter({ hasText: 'North wall' }).click()
  const at = await drawingOnScreen(page)
  await page.mouse.dblclick(...at(4500, 6000))
  await page.mouse.click(...at(2600, 6600))
  await radiatorPicked(page)
  const saved = async () => {
    await page.keyboard.press('Control+s')
    return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1))).nodes.rad
  }
  const was = await saved()
  // Up: higher on the wall, where it stands on the plan.
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  let rad = await saved()
  expect(rad.z ?? 0).toBeGreaterThan(was.z ?? 0)
  expect([rad.x, rad.y]).toEqual([was.x, was.y])
  // Down, past the floor: on it, no lower.
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown')
  rad = await saved()
  expect(rad.z ?? 0).toBe(0)
  expect([rad.x, rad.y]).toEqual([was.x, was.y])
  // Right: along the wall, as the view runs, not across it.
  await page.keyboard.press('ArrowRight')
  rad = await saved()
  expect(rad.x).toBeGreaterThan(was.x)
  expect(rad.y).toBe(was.y)
})
