import { expect, test } from '@playwright/test'
import { choose, drawing, failOnErrors, openEditor, recordSaves, startWith } from './support'

/* The Layers panel: a layer dragged to another place among the others, and a right-click to show or hide it alone. */
failOnErrors()

const three = drawing(
  { r: { id: 'r', type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'a0', x: 0, y: 0, width: 1000, height: 1000 } },
  { layers: { layer_1: { id: 'layer_1', name: 'Walls', order: 'a0' }, layer_2: { id: 'layer_2', name: 'Furniture', order: 'a1' }, layer_3: { id: 'layer_3', name: 'Notes', order: 'a2', visible: false } } },
)

test('a layer is dragged to another place, and shown or hidden alone from its right-click menu', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'layers.opencalque', three)
  const rows = page.locator('[data-panel="layers"] .row')
  await expect(rows).toHaveText(['Walls', 'Furniture', 'Notes'])
  // Notes dragged over the upper half of Walls: it goes first.
  await rows.nth(2).dragTo(rows.nth(0), { targetPosition: { x: 60, y: 3 } })
  await expect(rows).toHaveText(['Notes', 'Walls', 'Furniture'])
  await rows.filter({ hasText: 'Furniture' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Show only this layer' }).click()
  const saved = async (n: number) => {
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(n)
    return JSON.parse(await page.evaluate((i) => (window as any).saves[i], n - 1)).layers as Record<string, { order: string; visible?: boolean }>
  }
  let layers = await saved(1)
  expect(Object.values(layers).sort((a, b) => (a.order < b.order ? -1 : 1)).map((layer: any) => layer.name)).toEqual(['Notes', 'Walls', 'Furniture'])
  const shown = () => ['layer_1', 'layer_2', 'layer_3'].map((id) => layers[id].visible !== false)
  expect(shown()).toEqual([false, true, false])
  await rows.filter({ hasText: 'Furniture' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Hide only this layer' }).click()
  layers = await saved(2)
  expect(shown()).toEqual([true, false, true])
})
