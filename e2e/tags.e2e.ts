import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/** Tags of doors and windows: objects of their own, put down from Properties, which follow their door and go with it. */

failOnErrors()

const saved = async (page: import('@playwright/test').Page, n: number) => {
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(n)
  return JSON.parse(await page.evaluate((i) => (window as any).saves[i], n - 1)).nodes as Record<string, any>
}
const tagsIn = (nodes: Record<string, any>) => Object.values(nodes).filter((node) => node.type === 'instance' && node.of)

test('a door is given a tag from its properties, which follows it as it moves and goes with it', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Wall', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
    d: { id: 'd', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a2', kind: 'arch.door', props: { width: 900 }, x: 2000, y: 0, mark: 'D01' },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await objectRows(page).filter({ hasText: 'Door' }).click()
  const tagOnPlan = page.getByRole('radiogroup', { name: 'Tag on plan' })
  await tagOnPlan.getByRole('radio', { name: 'Yes' }).click()
  let nodes = await saved(page, 1)
  const [tag] = tagsIn(nodes)
  expect(tag).toMatchObject({ of: 'd', layer: 'layer_1' })
  expect(nodes[tag.component]).toMatchObject({ type: 'component', name: 'Tag' })
  await canvas(page).screenshot({ path: test.info().outputPath('tag.png') })
  // The door moved along its wall by a step, the tag goes as far.
  await page.keyboard.press('ArrowRight')
  nodes = await saved(page, 2)
  const step = nodes.d.x - 2000
  expect(step).toBeGreaterThan(0)
  expect(tagsIn(nodes)[0].x).toBeCloseTo(tag.x + step, 3)
  // Taken off from the same place, then put back, then gone with its door.
  await tagOnPlan.getByRole('radio', { name: 'No' }).click()
  expect(tagsIn(await saved(page, 3))).toEqual([])
  await tagOnPlan.getByRole('radio', { name: 'Yes' }).click()
  expect(tagsIn(await saved(page, 4))).toHaveLength(1)
  await page.keyboard.press('Delete')
  expect(tagsIn(await saved(page, 5))).toEqual([])
})
