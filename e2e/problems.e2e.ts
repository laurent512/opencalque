import { expect, test } from '@playwright/test'
import { choose, drawing, failOnErrors, objectRows, openEditor, startWith } from './support'

/*
 * What the drawing can tell is wrong with it: the menu bar says when a height looks typed in the
 * wrong unit, the Problems panel lists all of it, opened only when asked for, and a click on a
 * problem goes to what it speaks of.
 */

failOnErrors()

/** A wall and a socket fixed on it, 160 m above the floor: 160 typed for centimetres where metres are read. */
const plan = drawing({
  w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a0', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200 },
  s: { id: 's', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a1', kind: 'elec.socket', props: {}, x: 2000, y: 100, rotation: 0, z: 160000, name: 'Socket by the door' },
  // A room whose walls do not close: a problem for the panel, never for the menu bar.
  r: { id: 'r', type: 'room', parent: 'page_1', layer: 'layer_1', order: 'a2', x: 2000, y: 1500, name: 'Hall' },
})

test('says in the menu bar that a height looks wrong, and shows it in the Problems panel, opened only then', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const panel = page.locator('[data-panel="problems"]')
  await expect(panel).toHaveCount(0)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const note = page.locator('.menubar-problems')
  await expect(note).toHaveText('A height looks wrong')
  await expect(panel).toHaveCount(0)
  await note.click()
  await expect(panel).toBeVisible()
  await expect(panel.locator('.problem-row', { hasText: 'Hall has no floor' })).toBeVisible()
  const high = panel.locator('.problem-row', { hasText: 'Socket by the door is 160000 mm above its floor, on a storey of 2500 mm' })
  await expect(high).toBeVisible()
  await high.click()
  await expect(objectRows(page).filter({ hasText: /^Socket by the door$/ })).toHaveClass(/selected/)
})

test('ignores a problem that is meant, in the drawing and one step to undo, and heeds it again from the list of those ignored', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await page.locator('.menubar-problems').click()
  const panel = page.locator('[data-panel="problems"]')
  const high = panel.locator('.problem-row', { hasText: 'Socket by the door is 160000 mm above its floor' })
  await high.getByRole('button', { name: 'Ignore: it is meant' }).click()
  // Neither in the list nor in the menu bar any more; the room that does not close stays.
  await expect(high).toHaveCount(0)
  await expect(page.locator('.menubar-problems')).toHaveCount(0)
  await expect(panel.locator('.problem-row', { hasText: 'Hall has no floor' })).toBeVisible()
  // Folded at the end, and heeded again from there.
  await panel.getByRole('button', { name: 'Ignored (1)' }).click()
  await panel.locator('.problem-row', { hasText: 'Socket by the door' }).getByRole('button', { name: 'Do not ignore' }).click()
  await expect(page.locator('.menubar-problems')).toHaveText('A height looks wrong')
  await expect(panel.getByRole('button', { name: /^Ignored/ })).toHaveCount(0)
  // Ignored again, then undone.
  await panel.locator('.problem-row', { hasText: 'Socket by the door is 160000 mm' }).getByRole('button', { name: 'Ignore: it is meant' }).click()
  await expect(page.locator('.menubar-problems')).toHaveCount(0)
  await page.locator('.stage canvas.canvas').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect(page.locator('.menubar-problems')).toHaveText('A height looks wrong')
})

test('finds nothing wrong with a plan that is right, from File › Check the drawing', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({ w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a0', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200 } }))
  await page.locator('.menubar-item', { hasText: /^File$/ }).click()
  await page.getByRole('menuitem', { name: 'Check the drawing' }).click()
  await expect(page.locator('[data-panel="problems"]')).toContainText('Nothing looks wrong in the drawing')
  await expect(page.locator('.menubar-problems')).toHaveCount(0)
})

test('lets a problem put right leave the list slowly, turned green, rather than vanish', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await page.locator('.menubar-problems').click()
  const panel = page.locator('[data-panel="problems"]')
  // Selected from the list, then deleted: what the problem spoke of is gone.
  await panel.locator('.problem-row', { hasText: 'Socket by the door is 160000 mm' }).click()
  await page.locator('.stage canvas.canvas').hover({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Delete')
  const leaving = panel.locator('.problem-leave.fixed', { hasText: 'Socket by the door is 160000 mm' })
  await expect(leaving).toBeVisible()
  await expect(leaving).toHaveCount(0)
  await expect(panel.locator('.problem-row', { hasText: 'Hall has no floor' })).toBeVisible()
})
