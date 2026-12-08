import { expect, test } from '@playwright/test'
import { choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/** The extension line at an end of a dimension, which drags that end along what is measured, the dimension keeping its direction. */

failOnErrors()

test('dragging the extension line of a dimension measures longer along the same line, wherever the pointer goes across', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    size: { id: 'size', type: 'dimension', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, offset: -1000 },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await objectRows(page).first().click()
  const at = await drawingOnScreen(page)
  // Halfway up the extension line at its end b, dragged 1 m right and well off the line, downwards.
  const [x, y] = at(4000, -500)
  const [tx, ty] = at(5000, 600)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move((x + tx) / 2, (y + ty) / 2, { steps: 4 })
  await page.mouse.move(tx, ty, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const size = JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes.size
  // Its other end and its line stay where they were; the end dragged stays level with it, about a metre further.
  expect(size.a).toEqual({ x: 0, y: 0 })
  expect(size.offset).toBe(-1000)
  expect(size.b.y).toBe(0)
  expect(Math.abs(size.b.x - 5000)).toBeLessThan(60)
})
