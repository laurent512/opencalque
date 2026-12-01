import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/** Roofs: one put over the selected walls from the right-click menu, drawn over the plan without hiding it. */

failOnErrors()

const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, name: 'Wall', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2700 })

test('a roof goes over the selected walls from the right-click menu, and leaves what is under it to be picked', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    n: wall('n', 'a1', [0, 0], [8000, 0]),
    e: wall('e', 'a2', [8000, 0], [8000, 5000]),
    s: wall('s', 'a3', [8000, 5000], [0, 5000]),
    w: wall('w', 'a4', [0, 5000], [0, 0]),
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(4)
  await objectRows(page).first().click()
  await objectRows(page).last().click({ modifiers: ['Shift'] })
  await objectRows(page).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Roof over the walls' }).click()
  // The roof is selected, its shape and overhang in its properties.
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Roof/)
  await canvas(page).screenshot({ path: test.info().outputPath('roof.png') })
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes
  const roof = Object.values(nodes).find((node: any) => node.kind === 'arch.roof') as any
  expect(roof).toMatchObject({ type: 'parametric', x: -100, y: -100, z: 2700, props: { width: 8200, depth: 5200, overhang: 500 } })
  // Once let go, a click on a wall inside its eaves, away from its ridge, takes the wall, not the roof over it.
  const at = await drawingOnScreen(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveCount(0)
  const [x, y] = at(8000, 1200)
  await page.mouse.click(x, y)
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Wall/)
})
