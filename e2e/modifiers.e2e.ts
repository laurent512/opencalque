import { expect, test, type Page } from '@playwright/test'
import { choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

/*
 * The modifiers of an object in Properties (ARCHITECTURE, "The building", and `ModifierStack`): each
 * folds under its name, one open at a time, and is dragged by its name to another place, as the rows
 * of Structure are, a view's own (layers, levels) as any other.
 */
failOnErrors()

const crop = { type: 'crop', frame: { x: 0, y: 0 }, params: { width: 500, height: 500 } }
const repeat = { type: 'array', frame: { x: 0, y: 0 }, params: { dx: 1200, dy: 1200 } }
const box = drawing({
  box: { id: 'box', type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'a0', name: 'Box', x: 0, y: 0, width: 1000, height: 1000, modifiers: [crop, repeat] },
  c: { id: 'c', type: 'camera', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Viewpoint 1', a: { x: 500, y: 5000 }, b: { x: 500, y: 2000 }, modifiers: [{ type: 'level', params: {} }, { type: 'layers', params: { layers: {} } }] },
})

test('the modifiers fold one at a time, and one is dragged by its name to another place', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'box.opencalque', box)
  await page.locator('[data-panel="objects"] .row').filter({ hasText: 'Box' }).click()
  const properties = page.locator('[data-panel="properties"]')
  const fold = (name: string) => properties.getByRole('button', { name, exact: true })
  const names = properties.locator('.modifier-name')
  await expect(names).toHaveText(['Crop', 'Repeat'])
  // The first open, to begin with; opening another closes it.
  await expect(fold('Crop')).toHaveAttribute('aria-expanded', 'true')
  await expect(fold('Repeat')).toHaveAttribute('aria-expanded', 'false')
  await fold('Repeat').click()
  await expect(fold('Repeat')).toHaveAttribute('aria-expanded', 'true')
  await expect(fold('Crop')).toHaveAttribute('aria-expanded', 'false')
  // Repeat dragged by its name over Crop's upper half: it goes first, still open.
  const crops = properties.locator('.modifier', { has: page.getByRole('button', { name: 'Crop', exact: true }) })
  await fold('Repeat').dragTo(crops, { targetPosition: { x: 60, y: 4 } })
  await expect(names).toHaveText(['Repeat', 'Crop'])
  await expect(fold('Repeat')).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const doc = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(doc.nodes.box.modifiers.map((m: { type: string }) => m.type)).toEqual(['array', 'crop'])
})

test('the modifiers of a view are dragged too: its Layers above its Visibility', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'box.opencalque', box)
  await page.locator('[data-panel="objects"] .row').filter({ hasText: 'Viewpoint 1' }).click()
  const properties = page.locator('[data-panel="properties"]')
  const names = properties.locator('.modifier-name')
  await expect(names).toHaveText(['Visibility', 'Layers'])
  const visibility = properties.locator('.modifier', { has: page.getByRole('button', { name: 'Visibility', exact: true }) })
  await visibility.scrollIntoViewIfNeeded()
  await properties.getByRole('button', { name: 'Layers', exact: true }).dragTo(visibility, { targetPosition: { x: 60, y: 4 } })
  await expect(names).toHaveText(['Layers', 'Visibility'])
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const doc = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(doc.nodes.c.modifiers.map((m: { type: string }) => m.type)).toEqual(['layers', 'level'])
})

test('dragging a modifier shows no scrollbar of another panel', async ({ page }) => {
  // Tall enough for Properties to hold the box's fields without scrolling: the scrollbar in question is Structure's.
  await page.setViewportSize({ width: 1400, height: 1200 })
  // Structure long enough to scroll, and scrolled: its scrollbar is the one that came up.
  const nodes: Record<string, unknown> = { box: { id: 'box', type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'b0', name: 'Box', x: 0, y: 0, width: 1000, height: 1000, modifiers: [crop, repeat] } }
  for (let i = 0; i < 60; i++) nodes[`r${i}`] = { id: `r${i}`, type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'a' + '123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[i], name: `Rect ${i}`, x: 2000 + i * 10, y: 0, width: 100, height: 100 }
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'many.opencalque', drawing(nodes))
  const rows = page.locator('[data-panel="objects"] .row')
  await rows.filter({ hasText: 'Box' }).first().click()
  await rows.first().hover()
  await page.mouse.wheel(0, 200)
  const properties = page.locator('[data-panel="properties"]')
  const repeatName = properties.getByRole('button', { name: 'Repeat', exact: true })
  await repeatName.scrollIntoViewIfNeeded()
  await repeatName.hover()
  // Its scrollbar gone once the pointer has left it.
  await expect(page.locator('.scroll-thumb.awake')).toHaveCount(0)
  const from = (await repeatName.boundingBox())!
  const to = (await properties.getByRole('button', { name: 'Crop', exact: true }).boundingBox())!
  // Whether a scrollbar comes up at any moment of the drag: it showed for a second, then went.
  await page.evaluate(() => {
    ;(window as any).woke = false
    const watch = new MutationObserver(() => {
      if (document.querySelector('.scroll-thumb.awake')) (window as any).woke = true
    })
    for (const thumb of document.querySelectorAll('.scroll-thumb')) watch.observe(thumb, { attributes: true, attributeFilter: ['class'] })
  })
  await page.mouse.move(from.x + 20, from.y + 8)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + 20, from.y + 8 - ((from.y + 8 - (to.y + 3)) * i) / 8)
  await expect(page.locator('.modifier.dragged')).toHaveCount(1)
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => (window as any).woke)).toBe(false)
  await page.mouse.up()
  await expect(properties.locator('.modifier-name')).toHaveText(['Repeat', 'Crop'])
})

/** A box with a crop and a repeat, and two plain boxes beside it, to give them to. */
const three = drawing({
  box: { id: 'box', type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'a0', name: 'Box', x: 0, y: 0, width: 1000, height: 1000, modifiers: [crop, repeat] },
  other: { id: 'other', type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Other', x: 3000, y: 0, width: 1000, height: 1000 },
  third: { id: 'third', type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'a2', name: 'Third', x: 0, y: 3000, width: 1000, height: 1000 },
})
const saved = async (page: Page) => {
  const count: number = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(count + 1)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
}

test('a modifier dragged by its name onto another object, in Structure or on the plan, is given to it where it was on the first', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'box.opencalque', three)
  await page.keyboard.press('Shift+1')
  const rows = page.locator('[data-panel="objects"] .row')
  await rows.filter({ hasText: 'Box' }).click()
  const properties = page.locator('[data-panel="properties"]')
  // Onto a row of Structure.
  await properties.getByRole('button', { name: 'Crop', exact: true }).dragTo(rows.filter({ hasText: 'Other' }))
  let doc = await saved(page)
  expect(doc.nodes.other.modifiers).toHaveLength(1)
  expect(doc.nodes.other.modifiers[0]).toMatchObject({ type: 'crop', params: { width: 500, height: 500 } })
  expect(doc.nodes.other.modifiers[0].frame.x).toBeCloseTo(3000, 0)
  expect(doc.nodes.other.modifiers[0].frame.y).toBeCloseTo(0, 0)
  // The first keeps its own, in its order.
  expect(doc.nodes.box.modifiers.map((m: { type: string }) => m.type)).toEqual(['crop', 'array'])
  // Onto the plan, on the outline of the third box (its inside is empty: as a click, it would not be on it).
  const at = await drawingOnScreen(page)
  await rows.filter({ hasText: 'Box' }).click()
  const [x, y] = at(1000, 3500)
  const canvasBox = (await page.locator('.stage canvas.canvas').boundingBox())!
  await properties.getByRole('button', { name: 'Repeat', exact: true }).dragTo(page.locator('.stage canvas.canvas'), { targetPosition: { x: x - canvasBox.x, y: y - canvasBox.y } })
  doc = await saved(page)
  expect(doc.nodes.third.modifiers).toHaveLength(1)
  expect(doc.nodes.third.modifiers[0]).toMatchObject({ type: 'array', params: { dx: 1200, dy: 1200 } })
  expect(doc.nodes.third.modifiers[0].frame.y).toBeCloseTo(3000, 0)
  // One step of undo.
  await page.keyboard.press('Control+z')
  doc = await saved(page)
  expect(doc.nodes.third.modifiers).toBeUndefined()
})

test('a modifier added opens the Modifiers section though it was folded, and is switched off by its switch', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'box.opencalque', box)
  await page.locator('[data-panel="objects"] .row').filter({ hasText: 'Box' }).click()
  const properties = page.locator('[data-panel="properties"]')
  const section = properties.locator('.section-fold', { hasText: 'Modifiers' })
  await section.click()
  await expect(section).toHaveAttribute('aria-expanded', 'false')
  await properties.getByRole('combobox', { name: 'Add a modifier' }).click()
  await page.getByRole('option', { name: 'Hatch' }).click()
  await expect(section).toHaveAttribute('aria-expanded', 'true')
  await expect(properties.locator('.modifier-name')).toHaveText(['Crop', 'Repeat', 'Hatch'])
  // A switch, not an eye: the eyes of a view's layers are under it.
  const hatch = properties.locator('.modifier').filter({ hasText: 'Hatch' })
  await expect(hatch.getByRole('switch')).toBeChecked()
  await hatch.getByRole('switch').click()
  await expect(hatch.getByRole('switch')).not.toBeChecked()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  expect(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes.box.modifiers[2]).toMatchObject({ type: 'hatch', enabled: false })
})
