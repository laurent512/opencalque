import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, startWith } from './support'

/** A column put on a wall covers it, and is the one picked there. */

failOnErrors()

test('a column on a wall covers the wall and is picked there', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const plan = drawing({
    w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
    post: { id: 'post', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a2', kind: 'arch.column', props: { width: 400, depth: 400 }, x: 3000, y: 0 },
    round: { id: 'round', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a3', kind: 'arch.column', props: { width: 500, depth: 500, shape: 'Round', section: 'Hatched' }, x: 3000, y: 2000 },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(3)
  await canvas(page).screenshot({ path: test.info().outputPath('columns.png') })
  const at = await drawingOnScreen(page)
  const [x, y] = at(3000, 0)
  await page.mouse.click(x, y)
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Structural column/)
})
