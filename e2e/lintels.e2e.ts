import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

/** A lintel is drawn as a wall is, by its two ends, and either end is dragged anywhere, turning it. */

failOnErrors()

test('a lintel is drawn by its two ends with its tool, and an end dragged turns it', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  const click = async (x: number, y: number) => {
    const [sx, sy] = at(x, y)
    await page.mouse.move(sx, sy, { steps: 3 })
    await page.mouse.click(sx, sy)
  }
  // Over the wall, from 1.5 m to 4.5 m along it.
  await page.keyboard.press('b')
  await click(1500, 0)
  await click(4500, 0)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-panel="objects"] .row', { hasText: 'Lintel' })).toHaveCount(1)
  await canvas(page).screenshot({ path: test.info().outputPath('lintel.png') })
  // Selected, its far end is dragged down: it turns about its start, longer.
  await page.locator('[data-panel="objects"] .row', { hasText: 'Lintel' }).click()
  const [ex, ey] = at(4500, 0)
  const [tx, ty] = at(4500, 3000)
  await page.mouse.move(ex, ey)
  await page.mouse.down()
  await page.mouse.move((ex + tx) / 2, (ey + ty) / 2, { steps: 4 })
  await page.mouse.move(tx, ty, { steps: 4 })
  await page.mouse.up()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const lintel = Object.values(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes).find((n: any) => n.kind === 'arch.lintel') as any
  expect(Math.abs(lintel.x - 1500)).toBeLessThan(60)
  expect(Math.abs(lintel.y)).toBeLessThan(60)
  expect(Math.abs(lintel.rotation - 45)).toBeLessThan(3)
  expect(Math.abs(lintel.props.length - Math.hypot(3000, 3000))).toBeLessThan(80)
})
