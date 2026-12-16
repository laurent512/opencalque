import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

/*
 * Dragged onto a row of the Pages panel (`pageCarry.ts`): held there a moment, that page is shown
 * with what is dragged still under the pointer, to be put down where it is let go; let go on the
 * row, it goes there at the same place. The same objects, moved, in one step of undo.
 */
failOnErrors()

const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2700 })
const plan = drawing({
  sheet: { id: 'sheet', type: 'page', name: 'Sheet', parent: null, order: 'a1' },
  w1: wall('w1', 'a0', [0, 0], [4000, 0]),
  w2: wall('w2', 'a1', [4000, 0], [4000, 3000]),
  pv: { id: 'pv', type: 'planview', parent: 'page_1', layer: 'layer_1', order: 'a2', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 1500 }, x: 0, y: 5000 },
})

const saved = async (page: Page) => {
  const count: number = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(count + 1)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
}
const row = (page: Page, name: string) => page.locator('[data-panel="pages"] .row.page-row', { hasText: name })
const centre = async (page: Page, name: string): Promise<[number, number]> => {
  const box = (await row(page, name).boundingBox())!
  return [box.x + box.width / 2, box.y + box.height / 2]
}

async function open(page: Page) {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await page.locator('.rail-tab[title="Pages"]').click()
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
  return drawingOnScreen(page)
}

test('a wall held over a page’s row goes to that page, under the pointer, and is put down where it is let go', async ({ page }) => {
  const at = await open(page)
  await canvas(page).click({ position: { x: 5, y: 5 } })
  // Alt: moved as far as the pointer, nothing lined up.
  await page.keyboard.down('Alt')
  await page.mouse.move(...at(2000, 0))
  await page.mouse.down()
  await page.mouse.move(...at(2000, 400), { steps: 4 })
  await page.mouse.move(...(await centre(page, 'Sheet')), { steps: 6 })
  // Lit while it is over it, then shown.
  await expect(row(page, 'Sheet')).toHaveClass(/drop-into/)
  await expect(row(page, 'Sheet')).toHaveClass(/selected/, { timeout: 3000 })
  await expect(row(page, 'Sheet')).not.toHaveClass(/drop-into/)
  await page.mouse.move(...at(2000, 1000), { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const doc = await saved(page)
  expect(doc.nodes.w1.parent).toBe('sheet')
  expect(doc.nodes.w1.a.y).toBeCloseTo(1000, -1)
  expect(doc.nodes.w2.parent).toBe('page_1')
  // One step: undone, it is back where it was.
  await page.keyboard.press('Control+z')
  const back = await saved(page)
  expect(back.nodes.w1).toMatchObject({ parent: 'page_1', a: { x: 0, y: 0 } })
})

test('let go on a page’s row, a wall goes there at the same place; given up with Esc, it stays', async ({ page }) => {
  const at = await open(page)
  await page.mouse.move(...at(2000, 0))
  await page.mouse.down()
  await page.mouse.move(...at(2000, 400), { steps: 4 })
  await page.mouse.move(...(await centre(page, 'Sheet')), { steps: 6 })
  await page.mouse.up()
  let doc = await saved(page)
  expect(doc.nodes.w1).toMatchObject({ parent: 'sheet', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 } })
  await expect(row(page, 'Sheet')).toHaveClass(/selected/)

  // Carried back to Page 1, then given up: on the sheet still, where it was. Taken off its middle,
  // where the wall selected has the knob that curves it.
  const again = await drawingOnScreen(page)
  await page.mouse.move(...again(1000, 0))
  await page.mouse.down()
  await page.mouse.move(...again(1000, 400), { steps: 4 })
  await page.mouse.move(...(await centre(page, 'Page 1')), { steps: 6 })
  await expect(row(page, 'Page 1')).toHaveClass(/selected/, { timeout: 3000 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(row(page, 'Sheet')).toHaveClass(/selected/)
  doc = await saved(page)
  expect(doc.nodes.w1).toMatchObject({ parent: 'sheet', a: { x: 0, y: 0 } })
})

test('a plan view dragged by its name onto a page’s row goes there, still showing its plan', async ({ page }) => {
  await open(page)
  const name = page.locator('.view-label .view-frame-name', { hasText: 'Kitchen' })
  const from = (await name.boundingBox())!
  await page.mouse.move(from.x + 10, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 40, from.y + 40, { steps: 4 })
  await page.mouse.move(...(await centre(page, 'Sheet')), { steps: 6 })
  await expect(row(page, 'Sheet')).toHaveClass(/drop-into/)
  await page.mouse.up()
  const doc = await saved(page)
  expect(doc.nodes.pv).toMatchObject({ parent: 'sheet', page: 'page_1', x: 0, y: 5000 })
  await expect(page.locator('.view-label', { hasText: 'Kitchen' })).toHaveCount(1)
})

test('a 3D view dragged by its picture, held over a page’s row, is put down on that page where it is let go', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const withView = drawing(
    {
      sheet: { id: 'sheet', type: 'page', name: 'Sheet', parent: null, order: 'a1' },
      w1: wall('w1', 'a0', [0, 0], [4000, 0]),
      c: { id: 'c', type: 'camera', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Viewpoint 1', a: { x: 2000, y: 2500 }, b: { x: 2000, y: 1000 }, frame: { x: 5000, y: 0, width: 4000, height: 2500 } },
    },
    { version: 6 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', withView)
  await page.locator('.rail-tab[title="Pages"]').click()
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
  const frame = (await page.locator('.view-frame canvas').boundingBox())!
  await page.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2)
  await page.mouse.down()
  await page.mouse.move(frame.x + frame.width / 2 + 20, frame.y + frame.height / 2 + 20, { steps: 4 })
  await page.mouse.move(...(await centre(page, 'Sheet')), { steps: 6 })
  await expect(row(page, 'Sheet')).toHaveClass(/selected/, { timeout: 3000 })
  // Put down well to the left of where it was, over the plan of the sheet.
  await page.mouse.move(frame.x - 200, frame.y + frame.height / 2 + 100, { steps: 6 })
  await page.mouse.up()
  const doc = await saved(page)
  expect(doc.nodes.c).toMatchObject({ parent: 'sheet', page: 'page_1', a: { x: 2000, y: 2500 } })
  // Put down where it was let go, not where it was.
  expect(Math.abs(doc.nodes.c.frame.x - 5000)).toBeGreaterThan(1000)
  await expect(page.locator('.view-frame')).toHaveCount(1)
})

test('over a building’s ground floor, that row alone is lit, not the building’s, and the wall goes to that floor', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const house = drawing(
    {
      w1: wall('w1', 'a0', [0, 0], [4000, 0]),
      house: { id: 'house', type: 'page', name: 'House', parent: null, order: 'a1' },
      l0: { id: 'l0', type: 'level', parent: 'house', order: 'a0', name: 'Ground', height: 2700 },
      l1: { id: 'l1', type: 'level', parent: 'house', order: 'a1', name: 'Upstairs', height: 2700 },
    },
    { version: 17 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', house)
  await page.locator('.rail-tab[title="Pages"]').click()
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
  const at = await drawingOnScreen(page)
  const ground = page.locator('[data-panel="pages"] .row.page-level', { hasText: 'Ground' })
  const building = row(page, 'House')
  await page.mouse.move(...at(1000, 0))
  await page.mouse.down()
  await page.mouse.move(...at(1000, 400), { steps: 4 })
  const box = (await ground.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 })
  await expect(ground).toHaveClass(/drop-into/)
  await expect(building).not.toHaveClass(/drop-into/)
  await page.mouse.up()
  const doc = await saved(page)
  expect(doc.nodes.w1.parent).toBe('l0')
})
