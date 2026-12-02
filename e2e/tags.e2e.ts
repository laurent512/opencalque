import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/** Tags of doors and windows: objects of their own, put down with the tag tool, which follow their door and go with it. */

failOnErrors()

const saved = async (page: import('@playwright/test').Page, n: number) => {
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(n)
  return JSON.parse(await page.evaluate((i) => (window as any).saves[i], n - 1)).nodes as Record<string, any>
}
const tagsIn = (nodes: Record<string, any>) => Object.values(nodes).filter((node) => node.type === 'instance' && node.of)

test('a door is tagged with the tag tool, a click on it then a click where its tag goes, and the tag follows it as it moves and goes with it', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Wall', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
    d: { id: 'd', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a2', kind: 'arch.door', props: { width: 900 }, x: 2000, y: 0, name: 'D01' },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  await page.keyboard.press('y')
  // Over the door, a click takes it; Esc lets it go.
  const [x, y] = at(2450, 0)
  await page.mouse.move(x, y, { steps: 4 })
  await expect(page.locator('.status')).toContainText('Click to tag')
  await page.mouse.click(x, y)
  await expect(page.getByText('Click where its tag goes')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Click where its tag goes')).toHaveCount(0)
  // Taken again, its tag follows the pointer, and a second click puts it there.
  await page.mouse.click(x, y)
  const [tx, ty] = at(2450, -1500)
  await page.mouse.move(tx, ty, { steps: 4 })
  await expect(page.locator('.status')).toContainText('Click where the tag of D01 goes')
  await page.mouse.click(tx, ty)
  // A click on a door tagged already leaves it with its one tag.
  await page.mouse.click(x, y)
  await expect(page.locator('.status')).toContainText('has a tag already')
  let nodes = await saved(page, 1)
  expect(tagsIn(nodes)).toHaveLength(1)
  const [tag] = tagsIn(nodes)
  expect(tag).toMatchObject({ of: 'd', layer: 'layer_1' })
  expect(Math.abs(tag.x - 2450)).toBeLessThan(50)
  expect(Math.abs(tag.y + 1500)).toBeLessThan(50)
  expect(nodes[tag.component]).toMatchObject({ type: 'component', name: 'Tag' })
  // Selected, it may point at its door with an arrow.
  await page.keyboard.press('v')
  // Listed as a tag, by what it is the tag of, with the tag's icon rather than a component's.
  const tagRow = objectRows(page).filter({ hasText: 'Tag D01' })
  await expect(tagRow.locator('.type-icon.tag')).toBeVisible()
  await tagRow.click()
  // Its look is changed for every tag from its own section, not from a Component section.
  await expect(page.getByRole('button', { name: 'Change how tags look' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit component' })).toHaveCount(0)
  await page.getByRole('radiogroup', { name: 'Show', exact: true }).getByRole('radio', { name: 'Yes' }).click()
  // Its path and its end are offered once it is shown.
  await expect(page.locator('.field', { has: page.locator('span:text-is("Path")') })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('tag-properties.png') })
  expect(tagsIn(await saved(page, 2))[0].leader).toBe(true)
  // Moved away from it, up the plan, the arrow shows the way back to it.
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp')
  await canvas(page).screenshot({ path: test.info().outputPath('tag.png') })
  // The door moved along its wall by a step, the tag goes as far.
  await objectRows(page).filter({ hasText: /^D01$/ }).click()
  await page.keyboard.press('ArrowRight')
  nodes = await saved(page, 3)
  const step = nodes.d.x - 2000
  expect(step).toBeGreaterThan(0)
  expect(tagsIn(nodes)[0].x).toBeCloseTo(tag.x + step, 3)
  // Gone with its door.
  await page.keyboard.press('Delete')
  expect(tagsIn(await saved(page, 4))).toEqual([])
})

test('the tag tool finds a door inside a group, with the arrow as its pointer', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    g: { id: 'g', type: 'group', parent: 'page_1', order: 'a1', name: 'Floor' },
    w: { id: 'w', type: 'wall', parent: 'g', layer: 'layer_1', order: 'a1', name: 'Wall', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
    d: { id: 'd', type: 'parametric', parent: 'g', layer: 'layer_1', order: 'a2', kind: 'arch.door', props: { width: 900 }, x: 2000, y: 0, name: 'D01' },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  await page.keyboard.press('y')
  await expect(canvas(page)).toHaveCSS('cursor', 'default')
  const [x, y] = at(2450, 0)
  await page.mouse.move(x, y, { steps: 4 })
  await expect(page.locator('.status')).toContainText('Click to tag D01')
  await canvas(page).screenshot({ path: test.info().outputPath('tag-hover.png') })
  await page.mouse.click(x, y)
  const [tx, ty] = at(3500, 1200)
  await page.mouse.move(tx, ty, { steps: 4 })
  await canvas(page).screenshot({ path: test.info().outputPath('tag-placing.png') })
  await page.mouse.click(tx, ty)
  const tags = tagsIn(await saved(page, 1))
  expect(tags).toHaveLength(1)
  // The tag of the door, not of its group, beside the door in the group.
  expect(tags[0]).toMatchObject({ of: 'd', parent: 'g' })
})
