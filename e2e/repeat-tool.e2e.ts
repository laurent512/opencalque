import { expect, test, type Page } from '@playwright/test'
import { canvas, failOnErrors, openEditor, recordSaves, startWith } from './support'

/**
 * Enter, or a tap of Space, in the Select tool takes up the last tool again, as in AutoCAD. A blank
 * drawing opens at 0.1 pixel per millimetre with its origin 320 pixels across and 220 down the canvas.
 */

failOnErrors()

async function blank(page: Page): Promise<(x: number, y: number) => { x: number; y: number }> {
  await startWith(page, {})
  await recordSaves(page)
  await openEditor(page)
  const box = (await canvas(page).boundingBox())!
  return (x, y) => ({ x: box.x + 320 + x / 10, y: box.y + 220 + y / 10 })
}

async function lines(page: Page): Promise<{ a: { x: number; y: number } }[]> {
  const count: number = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(count + 1)
  const doc = JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
  return Object.values(doc.nodes as Record<string, any>).filter((node) => node.type === 'line')
}

test('Enter or a tap of Space in the Select tool takes up the last tool again', async ({ page }) => {
  const at = await blank(page)
  const line = async (y: number) => {
    await page.mouse.click(at(0, y).x, at(0, y).y)
    await page.mouse.click(at(1000, y).x, at(1000, y).y)
    // Esc finishes the line, then goes back to the Select tool.
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
  }
  await page.keyboard.press('l')
  await line(0)
  await page.keyboard.press('Enter')
  await line(1000)
  await page.keyboard.press(' ')
  await line(2000)
  expect((await lines(page)).map((one) => one.a.y).sort((a, b) => a - b)).toEqual([0, 1000, 2000])
})

test('a tap of Space after drawing goes back to selecting; a second one takes up the tool again', async ({ page }) => {
  const at = await blank(page)
  await page.keyboard.press('l')
  await page.mouse.click(at(0, 0).x, at(0, 0).y)
  await page.mouse.click(at(1000, 0).x, at(1000, 0).y)
  await page.keyboard.press(' ')
  // Selecting: a click on the empty drawing draws nothing.
  await page.mouse.click(at(0, 3000).x, at(0, 3000).y)
  await page.keyboard.press(' ')
  await page.mouse.click(at(0, 1000).x, at(0, 1000).y)
  await page.mouse.click(at(1000, 1000).x, at(1000, 1000).y)
  await page.keyboard.press('Escape')
  expect((await lines(page)).map((one) => one.a.y).sort((a, b) => a - b)).toEqual([0, 1000])
})
