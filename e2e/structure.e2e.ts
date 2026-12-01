import { expect, test } from '@playwright/test'
import { choose, drawing, failOnErrors, objectRows, openEditor, startWith } from './support'

/** The Structure list's "···": what it lists narrowed to one sort, and every group opened or closed at once. */

failOnErrors()

const wall = (id: string, order: string, parent = 'page_1', locked = false) => ({ id, type: 'wall', parent, layer: 'layer_1', order, name: `Wall ${id}`, a: { x: 0, y: Number(order.slice(1)) * 1000 }, b: { x: 4000, y: Number(order.slice(1)) * 1000 }, thickness: 200, ...(locked ? { locked: true } : {}) })

test('the Structure list narrows to locked objects or to a type, flat, and opens or closes every group', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const plan = drawing({
    outer: { id: 'outer', type: 'group', parent: 'page_1', order: 'a1', name: 'Outer' },
    inner: { id: 'inner', type: 'group', parent: 'outer', order: 'a1', name: 'Inner' },
    w1: wall('w1', 'a1', 'inner', true),
    w2: wall('w2', 'a2', 'page_1'),
    note: { id: 'note', type: 'text', parent: 'page_1', layer: 'layer_1', order: 'a3', x: 0, y: 5000, text: 'Hello', size: 200 },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(3)
  // The icon of every row lines up, whether the row has an arrow to open it (a group) or not.
  const icons = await objectRows(page).evaluateAll((rows) => rows.map((row) => Math.round(row.querySelector('.twist, .icon-button')!.getBoundingClientRect().right)))
  expect(new Set(icons).size).toBe(1)

  // Structure stands alone in its group, its buttons in the group's header.
  const group = page.locator('.dv-groupview', { has: page.locator('[data-panel="objects"]') })
  const more = group.getByRole('button', { name: 'More actions' })
  const filter = group.getByRole('button', { name: 'Filter' })
  await more.click()
  await page.getByRole('menuitem', { name: 'Expand all' }).click()
  // The outer group, the inner one inside it, the wall inside that, the other wall and the text.
  await expect(objectRows(page)).toHaveCount(5)
  await more.click()
  await page.getByRole('menuitem', { name: 'Collapse all' }).click()
  await expect(objectRows(page)).toHaveCount(3)

  // The filter is a button of its own, lit while it narrows the list.
  await expect(filter).not.toHaveClass(/active/)
  // Locked: the wall two groups down, alone, listed flat.
  await filter.click()
  await page.getByRole('menuitemradio', { name: 'Locked' }).click()
  await expect(objectRows(page)).toHaveCount(1)
  await expect(objectRows(page)).toHaveText(/Wall w1/)
  await expect(page.locator('.structure-shown')).toContainText('Only: Locked')

  await expect(filter).toHaveClass(/active/)
  // Walls: both, however deep.
  await filter.click()
  await page.getByRole('menuitemradio', { name: 'Walls' }).click()
  await expect(objectRows(page)).toHaveCount(2)
  await filter.click()
  await expect(page.getByRole('menuitemradio', { name: 'Walls' })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Show everything' }).click()
  await expect(objectRows(page)).toHaveCount(3)
  await expect(filter).not.toHaveClass(/active/)
  await group.screenshot({ path: test.info().outputPath('structure-head.png') })
})
