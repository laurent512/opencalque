import { expect, test } from '@playwright/test'
import { choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

/*
 * A group selected says where it is and how large, as several objects selected do: X and Y of the
 * top left corner of what it holds, its W and H. Typed, what it holds moves or stretches.
 */
failOnErrors()

const rect = (id: string, order: string, x: number, y: number) => ({ id, type: 'rect', parent: 'set', order, x, y, width: 500, height: 500, layer: 'layer_1' })
const plan = drawing({
  set: { id: 'set', type: 'group', name: 'Set', parent: 'page_1', order: 'a1' },
  one: rect('one', 'a0', 1000, 1000),
  two: rect('two', 'a1', 2000, 3000),
})

test('a group selected shows its X, Y, W and H, and moves to an X and a Y typed', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'group.opencalque', plan)
  const onScreen = await drawingOnScreen(page)
  await page.mouse.click(...onScreen(1250, 1000))
  const properties = page.locator('[data-panel="properties"]')
  await expect(properties.locator('.section h3').first()).toBeVisible()
  const field = (name: string) => properties.locator('.field', { has: page.locator(`span:text-is("${name}")`) }).locator('input')
  await expect(field('X')).toHaveValue('1000')
  await expect(field('Y')).toHaveValue('1000')
  await expect(field('Width')).toHaveValue('1500')
  await expect(field('Height')).toHaveValue('2500')

  await field('X').fill('4000')
  await field('X').press('Enter')
  await expect(field('X')).toHaveValue('4000')
  await field('Y').fill('0')
  await field('Y').press('Enter')
  await expect(field('Y')).toHaveValue('0')

  const count: number = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(count + 1)
  const doc = JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
  expect([doc.nodes.one.x, doc.nodes.one.y, doc.nodes.two.x, doc.nodes.two.y]).toEqual([4000, 0, 5000, 2000])
  expect(doc.nodes.one.parent).toBe('set')
})
