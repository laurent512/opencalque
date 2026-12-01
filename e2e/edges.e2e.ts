import { expect, test } from '@playwright/test'
import { choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/** The grip in the middle of an edge of a polygon, which moves the edge as it is, and Ortho (F8), which holds it upright. */

failOnErrors()

test('dragging the middle of an edge moves both its corners alike, held upright by Ortho', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    shape: { id: 'shape', type: 'polyline', parent: 'page_1', layer: 'layer_1', order: 'a1', closed: true, points: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }] },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await objectRows(page).first().click()
  const at = await drawingOnScreen(page)
  // The middle of the right edge, dragged 1 m right and a little down: Ortho keeps it level.
  await page.keyboard.press('F8')
  const [x, y] = at(4000, 1500)
  const [tx, ty] = at(5000, 1600)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move((x + tx) / 2, (y + ty) / 2, { steps: 4 })
  await page.mouse.move(tx, ty, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const shape = JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes.shape
  const [a, b, c, d] = shape.points
  expect(a).toEqual({ x: 0, y: 0 })
  expect(d).toEqual({ x: 0, y: 3000 })
  // Both corners of the edge went the same way, level, by about a metre.
  expect(b.y).toBe(0)
  expect(c.y).toBe(3000)
  expect(b.x).toBe(c.x)
  expect(Math.abs(b.x - 5000)).toBeLessThan(60)
})
