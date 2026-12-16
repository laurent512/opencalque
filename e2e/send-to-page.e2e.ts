import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, failOnErrors, objectRows, openEditor, pickIn, recordSaves, startWith } from './support'

/*
 * Send to page: the selection moved or copied to another page, or to a new one, at the same place,
 * from a window that asks which (Ctrl+Shift+M, the Edit menu, the right-click menu), for every
 * selection, views included. The same objects moved, new ones copied. One undo step.
 */
failOnErrors()

const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2700 })
const plan = drawing({
  page_2: { id: 'page_2', type: 'page', name: 'Page 2', parent: null, order: 'a1' },
  w1: wall('w1', 'a0', [0, 0], [4000, 0]),
  w2: wall('w2', 'a1', [4000, 0], [4000, 3000]),
})

const saved = async (page: Page) => {
  const count: number = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(count + 1)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
}
const wallsOn = (doc: any, page: string) => Object.values(doc.nodes as Record<string, any>).filter((node) => node.type === 'wall' && node.parent === page)

test('the selection is moved to another page, then copied to a new one, at the same place', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await canvas(page).click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+a')

  // Moved to Page 2, the page offered first: gone from Page 1, there at the same place, and selected.
  const window = page.getByRole('dialog', { name: 'Send to page' })
  // Escape closes it wherever the focus is: a list opened from it first, then the window; and with the focus nowhere.
  await page.keyboard.press('Control+Shift+M')
  await window.getByLabel('Send to', { exact: true }).click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(window).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(window).toHaveCount(0)
  await expect(page.locator('[data-panel="properties"]')).toBeVisible()
  await page.keyboard.press('Control+Shift+M')
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Escape')
  await expect(window).toHaveCount(0)
  await page.keyboard.press('Control+Shift+M')
  await expect(window).toBeVisible()
  await expect(window.getByRole('checkbox', { name: 'Keep the original' })).not.toBeChecked()
  await expect(window.getByLabel('Send to', { exact: true })).toHaveText('Page 2')
  await window.getByRole('button', { name: 'Send', exact: true }).hover()
  await window.screenshot({ path: test.info().outputPath('send-to-page.png') })
  await window.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(window).toHaveCount(0)
  let doc = await saved(page)
  expect(wallsOn(doc, 'page_1')).toHaveLength(0)
  // Moved, they are the same walls.
  expect(wallsOn(doc, 'page_2').map((w) => w.id)).toEqual(['w1', 'w2'])
  expect(wallsOn(doc, 'page_2').map((w) => [w.a, w.b])).toEqual([
    [{ x: 0, y: 0 }, { x: 4000, y: 0 }],
    [{ x: 4000, y: 0 }, { x: 4000, y: 3000 }],
  ])

  // Copied from there to a new page: Page 2 keeps them, Page 3 has the copies.
  await page.keyboard.press('Control+Shift+M')
  await window.getByRole('checkbox', { name: 'Keep the original' }).check()
  await pickIn(page, window.getByLabel('Send to', { exact: true }), 'New page')
  await window.getByRole('button', { name: 'Send', exact: true }).click()
  doc = await saved(page)
  const added = Object.values(doc.nodes as Record<string, any>).find((node) => node.type === 'page' && node.name === 'Page 3')
  expect(added).toBeTruthy()
  expect(wallsOn(doc, 'page_2')).toHaveLength(2)
  expect(wallsOn(doc, added.id)).toHaveLength(2)

  // One undo takes the new page away with its copies.
  await page.keyboard.press('Control+z')
  doc = await saved(page)
  expect(Object.values(doc.nodes as Record<string, any>).filter((node) => node.type === 'page')).toHaveLength(2)
})

test('on a page with levels, the right-click menu offers it, and the selection goes to another level', async ({ page }) => {
  const onLevel = (id: string, order: string, parent: string, a: [number, number], b: [number, number]) => ({ ...wall(id, order, a, b), parent })
  const house = drawing(
    {
      l0: { id: 'l0', type: 'level', parent: 'page_1', order: 'a0', name: 'Level 0', height: 2700 },
      l1: { id: 'l1', type: 'level', parent: 'page_1', order: 'a1', name: 'Level 1', height: 2700 },
      g1: onLevel('g1', 'a0', 'l0', [0, 0], [4000, 0]),
      g2: onLevel('g2', 'a1', 'l0', [4000, 0], [4000, 3000]),
    },
    { version: 17 },
  )
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', house)
  await page.keyboard.press('Shift+1')
  await canvas(page).click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+a')
  await objectRows(page).first().click({ button: 'right' })
  await page.locator('.context-menu').getByText('Send to page…').click()
  const window = page.getByRole('dialog', { name: 'Send to page' })
  await expect(window.getByLabel('Send to', { exact: true })).toHaveText('Page 1 › Level 1')
  await expect(window.getByRole('checkbox', { name: 'Keep the original' })).not.toBeChecked()
  await window.getByRole('button', { name: 'Send', exact: true }).click()
  const doc = await saved(page)
  expect(wallsOn(doc, 'l0')).toHaveLength(0)
  expect(wallsOn(doc, 'l1').length).toBeGreaterThan(0)
})
