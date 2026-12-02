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

test('Shift holds the end of a lintel to steps of 15°, drawn or dragged', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({ w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 } }))
  const at = await drawingOnScreen(page)
  const point = (angle: number, r: number): [number, number] => at(1000 + r * Math.cos((angle * Math.PI) / 180), 1000 + r * Math.sin((angle * Math.PI) / 180))
  // Drawn towards 20° with Shift: it lies at 15°.
  await page.keyboard.press('b')
  await page.mouse.click(...at(1000, 1000))
  await page.keyboard.down('Shift')
  await page.mouse.move(...point(20, 3000), { steps: 4 })
  await page.mouse.click(...point(20, 3000))
  await page.keyboard.up('Shift')
  await page.keyboard.press('Escape')
  await page.locator('[data-panel="objects"] .row', { hasText: 'Lintel' }).click()
  // Its end dragged towards 52° with Shift: it turns to 45°.
  await page.mouse.move(...point(15, 3000))
  await page.mouse.down()
  await page.keyboard.down('Shift')
  await page.mouse.move(...point(40, 2500), { steps: 4 })
  await page.mouse.move(...point(52, 2500), { steps: 4 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const lintel = Object.values(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes).find((n: any) => n.kind === 'arch.lintel') as any
  expect(lintel.rotation).toBeCloseTo(45, 1)
})

test('the lintel is found by its tool, not in the object library', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await page.getByTitle('Object library: stairs, furniture and every other object').click()
  const search = page.getByRole('dialog', { name: 'Object library' }).getByPlaceholder('Search every object and component…')
  await search.fill('door')
  await expect(page.locator('.warehouse-card').first()).toBeVisible()
  await search.fill('lintel')
  await expect(page.locator('.warehouse-card')).toHaveCount(0)
})
