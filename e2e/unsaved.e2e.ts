import { expect, test, type Page } from '@playwright/test'
import { choose, drawing, drawWall, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/*
 * The drawings open in the window, a tab each (#132), and leaving one with unsaved changes (its tab
 * closed) asked in the app's own window, never the browser's: Save, which saves first, Don't save,
 * or Cancel (Escape too).
 */
failOnErrors()

const question = (page: Page) => page.getByRole('alertdialog', { name: 'Save the changes?' })
const tabs = (page: Page) => page.locator('.doc-tab')
const tab = (page: Page, name: string) => tabs(page).filter({ has: page.locator('.doc-tab-name', { hasText: new RegExp(`^${name}$`) }) })

async function closeShown(page: Page) {
  await page.locator('.menubar-item', { hasText: /^File$/ }).click()
  await page.getByRole('menuitem', { name: /Close the drawing/ }).click()
}

test('opens drawings in tabs of their own, each kept with its history as it was left', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  // One drawing: no strip.
  await expect(page.locator('.doc-tabs')).toHaveCount(0)
  // A new drawing has a tab of its own, even beside an empty one; closed at once, nothing being unsaved.
  await page.keyboard.press('Control+n')
  await expect(tabs(page)).toHaveCount(2)
  await page.locator('.doc-tab-new').click()
  await expect(tabs(page)).toHaveCount(3)
  await tabs(page).nth(2).locator('.doc-tab-close').click()
  await tabs(page).nth(1).locator('.doc-tab-close').click()
  await expect(page.locator('.doc-tabs')).toHaveCount(0)

  await drawWall(page, [300, 300], [700, 300])
  await page.keyboard.press('Control+n')
  await expect(tabs(page)).toHaveCount(2)
  await expect(objectRows(page)).toHaveCount(0)
  // The first is unsaved, the one shown not yet.
  await expect(tabs(page).nth(0).locator('.doc-tab-dirty')).toHaveCount(1)
  await expect(tabs(page).nth(1)).toHaveClass(/active/)
  await drawWall(page, [300, 300], [700, 300])
  await drawWall(page, [300, 500], [700, 500])
  await expect(objectRows(page)).toHaveCount(2)

  // Back to the first: its wall, and its undo.
  await tabs(page).nth(0).click()
  await expect(objectRows(page)).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(objectRows(page)).toHaveCount(0)
  await page.keyboard.press('Control+Shift+z')
  await expect(objectRows(page)).toHaveCount(1)
  // A double-click on a tab's name renames its drawing, the one not shown too.
  await tabs(page).nth(1).locator('.doc-tab-name').dblclick()
  await tabs(page).nth(1).locator('.inline-input').fill('Ground floor')
  await page.keyboard.press('Enter')
  await expect(tab(page, 'Ground floor')).toHaveClass(/active/)
  await expect(page.locator('.menubar-name')).toContainText('Ground floor')
  await expect(objectRows(page)).toHaveCount(2)

  // A file opened comes in a third tab, named after it.
  await choose(page, () => page.keyboard.press('Control+o'), 'other.opencalque', drawing({}))
  await expect(tabs(page)).toHaveCount(3)
  await expect(tab(page, 'Test')).toHaveClass(/active/)
  // Its cross closes it at once, nothing being unsaved, and the strip goes with the second last tab.
  await tab(page, 'Test').locator('.doc-tab-close').click()
  await expect(tabs(page)).toHaveCount(2)
})

test('asks in its own window before closing a tab with unsaved changes: cancelled, not saved, or saved first', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  // The browser's own question would fail the test.
  page.on('dialog', () => {
    throw new Error('The browser was asked a question')
  })
  await drawWall(page, [300, 300], [700, 300])

  // Cancelled, by its button or by Escape: the drawing stays as it was.
  await closeShown(page)
  await expect(question(page)).toContainText('The changes to “Untitled” are not saved.')
  await question(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(question(page)).toHaveCount(0)
  await expect(objectRows(page)).toHaveCount(1)
  await closeShown(page)
  await expect(question(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveCount(0)
  await expect(objectRows(page)).toHaveCount(1)

  // Saved first, then closed: the wall is in what was saved, and the last tab starts a new drawing.
  await closeShown(page)
  await question(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(objectRows(page)).toHaveCount(0)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
  expect(Object.values(saved.nodes as Record<string, any>).filter((node) => node.type === 'wall')).toHaveLength(1)

  // Not saved: a tab not shown is shown to be asked about, then closed with nothing written.
  await drawWall(page, [300, 300], [700, 300])
  await page.keyboard.press('Control+n')
  await expect(tabs(page)).toHaveCount(2)
  const before: number = await page.evaluate(() => (window as any).saves.length)
  // Its cross shows while the pointer is over it.
  await tabs(page).nth(0).hover()
  await tabs(page).nth(0).locator('.doc-tab-close').click()
  await expect(tabs(page).nth(0)).toHaveClass(/active/)
  await question(page).getByRole('button', { name: "Don't save" }).click()
  await expect(page.locator('.doc-tabs')).toHaveCount(0)
  await expect(objectRows(page)).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).saves.length)).toBe(before)
})
