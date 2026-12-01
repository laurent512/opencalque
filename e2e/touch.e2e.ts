import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, startWith } from './support'

/** A touch screen and a stylus: two fingers zoom the drawing, a finger held still opens the menu, the stylus's eraser takes away. */

failOnErrors()

/** Sends a pointer event of a finger or a stylus to the canvas at a point of the page. */
async function send(page: Page, type: string, init: { pointerType: 'touch' | 'pen'; pointerId: number; x: number; y: number; button?: number; buttons?: number }) {
  await canvas(page).evaluate(
    (el, { type, init }) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: init.pointerType, pointerId: init.pointerId, isPrimary: init.pointerId === 1, clientX: init.x, clientY: init.y, button: init.button ?? 0, buttons: init.buttons ?? (type === 'pointerup' ? 0 : 1) })),
    { type, init },
  )
}

const plan = drawing({
  one: { id: 'one', type: 'line', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 } },
  two: { id: 'two', type: 'line', parent: 'page_1', layer: 'layer_1', order: 'a2', a: { x: 0, y: 2000 }, b: { x: 4000, y: 2000 } },
})

test('two fingers spread apart zoom in about their middle', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const before = await drawingOnScreen(page)
  const [x, y] = before(2000, 1000)
  await send(page, 'pointerdown', { pointerType: 'touch', pointerId: 1, x: x - 50, y })
  await send(page, 'pointerdown', { pointerType: 'touch', pointerId: 2, x: x + 50, y })
  for (let k = 1; k <= 5; k++) {
    await send(page, 'pointermove', { pointerType: 'touch', pointerId: 1, x: x - 50 - k * 20, y })
    await send(page, 'pointermove', { pointerType: 'touch', pointerId: 2, x: x + 50 + k * 20, y })
  }
  await send(page, 'pointerup', { pointerType: 'touch', pointerId: 1, x: x - 150, y })
  await send(page, 'pointerup', { pointerType: 'touch', pointerId: 2, x: x + 150, y })
  const after = await drawingOnScreen(page)
  // The fingers went from 100 to 300 px apart: three times as close up, the middle where it was.
  const width = (at: typeof before) => at(4000, 0)[0] - at(0, 0)[0]
  expect(width(after) / width(before)).toBeCloseTo(3, 0)
  expect(after(2000, 1000)[0]).toBeCloseTo(x, -1)
  // Nothing was drawn nor selected by the fingers.
  await expect(objectRows(page)).toHaveCount(2)
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveCount(0)
})

test('a finger held still opens the menu for what is under it, and the eraser takes away what it is put on', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  const [x, y] = at(2000, 0)
  await send(page, 'pointerdown', { pointerType: 'touch', pointerId: 1, x, y })
  await expect(page.locator('.context-menu')).toBeVisible()
  await send(page, 'pointerup', { pointerType: 'touch', pointerId: 1, x, y })
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveCount(1)
  await page.keyboard.press('Escape')
  // The eraser end of a stylus is its fifth button.
  const [ex, ey] = at(2000, 2000)
  await send(page, 'pointerdown', { pointerType: 'pen', pointerId: 7, x: ex, y: ey, button: 5, buttons: 32 })
  await send(page, 'pointerup', { pointerType: 'pen', pointerId: 7, x: ex, y: ey, button: 5 })
  await expect(objectRows(page)).toHaveCount(1)
})
