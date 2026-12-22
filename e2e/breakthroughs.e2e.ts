import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, openEditor, pickIn, recordSaves, startWith } from './support'

/*
 * Openings, slots among them (#78): the tool beside Wall, Lintel and Column draws one in a ceiling or a floor
 * by two corners, puts one through a wall as a door goes in it, numbers them as they come, and
 * remembers the type chosen.
 */

failOnErrors()

const corners = [
  { x: 0, y: 0 },
  { x: 6000, y: 0 },
  { x: 6000, y: 4000 },
  { x: 0, y: 4000 },
]
const walls = Object.fromEntries(corners.map((a, i) => [`w${i}`, { id: `w${i}`, type: 'wall', parent: 'page_1', layer: 'layer_1', order: `a${i + 1}`, a, b: corners[(i + 1) % 4], thickness: 200 }]))

test('an opening is drawn in a ceiling by two corners and put through a wall, each numbered', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing(walls))
  const at = await drawingOnScreen(page)
  const click = async (x: number, y: number) => {
    const [sx, sy] = at(x, y)
    await page.mouse.move(sx, sy, { steps: 3 })
    await page.mouse.click(sx, sy)
  }
  await page.locator('.toolbar').getByRole('button', { name: /^Wall, Lintel, Railing, Column/ }).click()
  await page.getByRole('menuitem', { name: /^Opening$/ }).click()
  // A ceiling opening at first, drawn by two corners.
  const type = page.locator('.field', { hasText: /^Type/ }).locator('.select')
  await expect(type).toContainText('DD · Ceiling opening')
  await click(1500, 1000)
  await click(2100, 1400)
  // Through a wall, put in it as a door is.
  await pickIn(page, type, 'WD · Wall opening')
  await click(3000, 30)
  await page.keyboard.press('Escape')
  await canvas(page).screenshot({ path: test.info().outputPath('openings.png') })
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = Object.values(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes) as any[]
  const ceiling = nodes.find((n) => n.kind === 'arch.slabopening')
  expect(ceiling).toMatchObject({ name: '1', props: { width: 600, length: 400 } })
  expect(Math.abs(ceiling.x - 1800)).toBeLessThan(30)
  expect(Math.abs(ceiling.y - 1200)).toBeLessThan(30)
  const wall = nodes.find((n) => n.kind === 'arch.wallopening')
  expect(wall.name).toBe('2')
  expect(Math.abs(wall.y)).toBeLessThan(1)
  // Chosen again, the tool places what it was last set to.
  await page.locator('.toolbar').getByRole('button', { name: /^Wall, Lintel, Railing, Column/ }).click()
  await page.getByRole('menuitem', { name: /^Opening$/ }).click()
  await expect(type).toContainText('WD · Wall opening')
})

test('the Wall opening button places a numbered WD opening in a wall, its sizes typed in the bar above the tools', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing(walls))
  const at = await drawingOnScreen(page)
  const click = async (x: number, y: number) => {
    const [sx, sy] = at(x, y)
    await page.mouse.move(sx, sy, { steps: 3 })
    await page.mouse.click(sx, sy)
  }
  // Its own button in the toolbar, beside Door and Window, opens a wall opening tool with its sizes in the bar.
  await page.locator('.toolbar').getByRole('button', { name: 'Wall opening' }).click()
  const bar = page.locator('.quickbar')
  const field = (label: string) => bar.locator('.quick-field').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) }).locator('input')
  await expect(field('Width')).toHaveValue('300')
  await expect(field('Height')).toHaveValue('300')
  await expect(field('Underside height')).toHaveValue('1000')
  // Typed there, the sizes are those of the opening placed by the click on the wall.
  await field('Width').fill('600')
  await field('Width').press('Enter')
  await field('Underside height').fill('1200')
  await field('Underside height').press('Enter')
  await click(3000, 30)
  await page.keyboard.press('Escape')
  await canvas(page).screenshot({ path: test.info().outputPath('wall-opening.png') })
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = Object.values(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes) as any[]
  const opening = nodes.find((n) => n.kind === 'arch.wallopening')
  expect(opening).toMatchObject({ name: '1', props: expect.objectContaining({ width: 600, sillHeight: 1200 }) })
  expect(Math.abs(opening.y)).toBeLessThan(1)
})
