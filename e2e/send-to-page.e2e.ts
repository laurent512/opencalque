import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, failOnErrors, openEditor, pickIn, recordSaves, startWith } from './support'

/*
 * Send to page: the selection moved or copied to another page, or to a new one, at the same place,
 * from a window that asks which (Ctrl+Shift+M, the Edit menu, the right-click menu). One undo step.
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
  await window.getByLabel('To page').click()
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
  await expect(window.getByRole('radio', { name: 'Take it off this page' })).toHaveAttribute('aria-checked', 'true')
  await expect(window.getByLabel('To page')).toHaveText('Page 2')
  await window.getByRole('button', { name: 'Move', exact: true }).hover()
  await window.screenshot({ path: test.info().outputPath('send-to-page.png') })
  await window.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(window).toHaveCount(0)
  let doc = await saved(page)
  expect(wallsOn(doc, 'page_1')).toHaveLength(0)
  expect(wallsOn(doc, 'page_2').map((w) => [w.a, w.b])).toEqual([
    [{ x: 0, y: 0 }, { x: 4000, y: 0 }],
    [{ x: 4000, y: 0 }, { x: 4000, y: 3000 }],
  ])

  // Copied from there to a new page: Page 2 keeps them, Page 3 has the copies.
  await page.keyboard.press('Control+Shift+M')
  await window.getByRole('radio', { name: 'Leave it on this page too' }).click()
  await pickIn(page, window.getByLabel('To page'), 'New page')
  await window.getByRole('button', { name: 'Copy', exact: true }).click()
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
