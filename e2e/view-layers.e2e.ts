import { expect, test, type Page } from '@playwright/test'
import { choose, drawing, drawingOnScreen, failOnErrors, openEditor, pickIn, recordSaves, startWith } from './support'

/*
 * Each view shows the layers as the plan does until it is set otherwise in its Properties, under
 * Modifiers (ARCHITECTURE §10, "Views: one way to work in them", step 2): a Layers modifier lists
 * the drawing's layers, each with an eye of its own in that view, and keeps only what differs.
 */
failOnErrors()

const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2500 })
const plan = drawing(
  {
    w1: wall('w1', 'a0', [0, 0], [4000, 0]),
    w2: wall('w2', 'a1', [4000, 0], [4000, 3000]),
    w3: wall('w3', 'a2', [4000, 3000], [0, 3000]),
    w4: wall('w4', 'a3', [0, 3000], [0, 0]),
    u: { id: 'u', type: 'parametric', parent: 'page_1', layer: 'furniture', order: 'a4', kind: 'arch.baseunit', props: {}, x: 1500, y: 100 },
    e: { id: 'e', type: 'elevation', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'North', a: { x: 100, y: 1100 }, b: { x: 3900, y: 1100 }, depth: 1000, x: 0, y: 7000 },
  },
  { version: 15, layers: { layer_1: { id: 'layer_1', name: 'Layer 1', order: 'a0' }, furniture: { id: 'furniture', name: 'Furniture', order: 'a1', visible: false } } },
)

const properties = (page: Page) => page.locator('[data-panel="properties"]')
const layerRow = (page: Page, name: string) => properties(page).locator('.view-layer', { hasText: name })

test('a view shows a layer the plan hides, set in its Layers modifier, and keeps only that', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(800)
  const at = await drawingOnScreen(page)
  // The elevation, drawn up from its floor at Y 7000.
  const [x0, y0] = at(0, 7000 - 2600)
  const [x1, y1] = at(3800, 7000)
  const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }

  await page.mouse.click(...at(3500, 7000 - 2000))
  await expect(properties(page).locator('[aria-label="Add a modifier"]')).toHaveCount(1)
  await pickIn(page, properties(page).locator('[aria-label="Add a modifier"]'), 'Layers')
  // Each layer as on the plan: the furniture hidden.
  await expect(layerRow(page, 'Furniture')).toHaveClass(/off/)
  await expect(layerRow(page, 'Furniture')).not.toHaveClass(/own/)
  // The view as the plan shows it, selected.
  await page.waitForTimeout(300)
  const before = await page.screenshot({ clip })
  await layerRow(page, 'Furniture').getByRole('button', { name: 'Show in this view' }).click()
  await expect(layerRow(page, 'Furniture')).toHaveClass(/own/)
  await expect(layerRow(page, 'Furniture')).not.toHaveClass(/off/)
  // The plan still hides it; the view now draws the base unit.
  await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false)
  // Only one Layers modifier to a view: it is no longer offered.
  await properties(page).locator('[aria-label="Add a modifier"]').first().click()
  await expect(page.getByRole('listbox').getByRole('option', { name: 'Layers', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  const view = Object.values(saved.nodes as Record<string, any>).find((node) => node.type === 'elevation' && node.name === 'North')
  expect(view.modifiers).toEqual([{ type: 'layers', params: { layers: { furniture: true } } }])
  expect(saved.layers.furniture.visible).toBe(false)

  // Set back as on the plan, it is no longer kept.
  await layerRow(page, 'Furniture').getByRole('button', { name: 'Hide in this view' }).click()
  await expect(layerRow(page, 'Furniture')).not.toHaveClass(/own/)
  await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(true)
})

test("a click on a layer's name in a view's Layers shows or hides it there, as its eye does", async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(800)
  const at = await drawingOnScreen(page)
  await page.mouse.click(...at(3500, 7000 - 2000))
  await pickIn(page, properties(page).locator('[aria-label="Add a modifier"]'), 'Layers')
  await expect(layerRow(page, 'Furniture')).toHaveClass(/off/)
  await layerRow(page, 'Furniture').locator('span', { hasText: 'Furniture' }).click()
  await expect(layerRow(page, 'Furniture')).not.toHaveClass(/off/)
  await expect(layerRow(page, 'Furniture')).toHaveClass(/own/)
  await layerRow(page, 'Furniture').locator('span', { hasText: 'Furniture' }).click()
  await expect(layerRow(page, 'Furniture')).toHaveClass(/off/)
  await expect(layerRow(page, 'Furniture')).not.toHaveClass(/own/)
  // The eye still works alone, once a click.
  await layerRow(page, 'Furniture').getByRole('button', { name: 'Show in this view' }).click()
  await expect(layerRow(page, 'Furniture')).not.toHaveClass(/off/)
})
