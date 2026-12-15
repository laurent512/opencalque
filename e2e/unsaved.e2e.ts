import { expect, test, type Page } from '@playwright/test'
import { choose, drawing, drawWall, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/*
 * Leaving a drawing with unsaved changes (a new one, another opened) is asked in the app's own
 * window, never the browser's: Save, which saves first, Don't save, or Cancel (Escape too).
 */
failOnErrors()

const question = (page: Page) => page.getByRole('alertdialog', { name: 'Save the changes?' })

test('asks in its own window before leaving unsaved changes: cancelled, not saved, or saved first', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  // The browser's own question would fail the test.
  page.on('dialog', () => {
    throw new Error('The browser was asked a question')
  })
  await drawWall(page, [300, 300], [700, 300])

  // Cancelled, by its button or by Escape: the drawing stays as it was.
  await page.keyboard.press('Control+n')
  await expect(question(page)).toContainText('The changes to “Untitled” are not saved.')
  await question(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(question(page)).toHaveCount(0)
  await expect(objectRows(page)).toHaveCount(1)
  await page.keyboard.press('Control+n')
  await expect(question(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveCount(0)
  await expect(objectRows(page)).toHaveCount(1)

  // Saved first, then the new drawing: the wall is in what was saved.
  await page.keyboard.press('Control+n')
  await question(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(objectRows(page)).toHaveCount(0)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
  expect(Object.values(saved.nodes as Record<string, any>).filter((node) => node.type === 'wall')).toHaveLength(1)

  // Not saved: another drawing opened over it, nothing written.
  await drawWall(page, [300, 300], [700, 300])
  const before: number = await page.evaluate(() => (window as any).saves.length)
  await choose(
    page,
    async () => {
      await page.keyboard.press('Control+o')
      await question(page).getByRole('button', { name: "Don't save" }).click()
    },
    'other.opencalque',
    drawing({}),
  )
  await expect(objectRows(page)).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).saves.length)).toBe(before)
})
