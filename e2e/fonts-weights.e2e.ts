import { expect, test, type Page } from '@playwright/test'
import { canvas, failOnErrors, objectRows, openEditor, pickIn, recordSaves, startWith } from './support'

/**
 * The fonts of the computer offered beside the generic ones, and a weight of line typed in (#86).
 * The browser's list of fonts (`queryLocalFonts`) is stood in for: a test cannot answer its question.
 */

failOnErrors()

async function saved(page: Page): Promise<Record<string, any>> {
  const count: number = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(count + 1)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1))).nodes
}

test('a text takes a font of the computer, listed once asked for', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as any).queryLocalFonts = async () => [{ family: 'Zeta Sans' }, { family: 'Alpha Serif' }, { family: 'Alpha Serif' }]
  })
  await startWith(page, {})
  await recordSaves(page)
  await openEditor(page)
  const box = (await canvas(page).boundingBox())!
  await page.keyboard.press('t')
  await page.mouse.click(box.x + 320, box.y + 220)
  const bar = page.getByRole('toolbar', { name: 'Text format' })
  await expect(bar).toBeVisible()
  await page.keyboard.type('Plan')
  const font = bar.getByRole('combobox', { name: 'Font' })
  await pickIn(page, font, 'Show the fonts of this computer')
  await font.click()
  const list = page.getByRole('listbox')
  await expect(list.getByRole('group', { name: 'On this computer' }).locator('.select-label')).toHaveText(['Alpha Serif', 'Zeta Sans'])
  await page.getByPlaceholder('Find a font').fill('zeta')
  await list.getByRole('option', { name: 'Zeta Sans', exact: true }).click()
  await page.keyboard.press('Escape')
  const text = Object.values(await saved(page)).find((node) => node.type === 'text')
  expect(text.font).toBe('"Zeta Sans", sans-serif')
})

test('a line takes a weight typed in millimetres', async ({ page }) => {
  await startWith(page, {})
  await recordSaves(page)
  await openEditor(page)
  const box = (await canvas(page).boundingBox())!
  await page.keyboard.press('r')
  await page.mouse.click(box.x + 300, box.y + 300)
  await page.mouse.click(box.x + 500, box.y + 400)
  await page.keyboard.press('v')
  await objectRows(page).first().click()
  const weight = page.locator('[data-panel="properties"] .field', { hasText: 'Weight' }).first().locator('.weight-now')
  await weight.click()
  await page.getByRole('textbox', { name: 'Other weight, in mm' }).fill('0,42')
  await page.keyboard.press('Enter')
  await expect(weight).toContainText('0.42 mm')
  const rect = Object.values(await saved(page)).find((node) => node.type === 'rect')
  expect(rect.style.strokeWidth * 0.25).toBeCloseTo(0.42, 2)
})
