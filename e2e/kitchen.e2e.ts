import { expect, test, type Page } from '@playwright/test'
import { choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

/*
 * A base unit is a sink, a hob or a dishwasher too: what is on its worktop is a choice in Properties,
 * which says what may go under it, and units side by side are changed together.
 */
failOnErrors()

/** A wall along the top, a base unit with a sink against it, and a plain one beside it. */
const plan = drawing({
  n: { id: 'n', type: 'wall', parent: 'page_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 },
  s: { id: 's', type: 'parametric', parent: 'page_1', order: 'a2', kind: 'arch.baseunit', props: { top: 'Sink', width: 800, sinkWidth: 800 }, x: 1000, y: 100 },
  u: { id: 'u', type: 'parametric', parent: 'page_1', order: 'a3', kind: 'arch.baseunit', props: {}, x: 2000, y: 100 },
})

/** The units as the drawing is saved. */
async function saved(page: Page): Promise<Record<string, { props: Record<string, unknown> }>> {
  const before = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(before + 1)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1))).nodes
}

test('a base unit with a sink offers under it only what fits round the pipes, becomes a hob by a choice, and is changed with the unit beside it', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'kitchen.opencalque', plan)
  const onScreen = await drawingOnScreen(page)
  await page.mouse.click(...onScreen(1400, 400))
  const section = (name: string) => page.locator('section.section', { has: page.locator(`h3 .section-fold:text-is("${name}")`) })
  // Under Top, its worktop or none, a sink, a hob, each pictured; set in under it how the sink is made.
  const top = page.getByRole('radiogroup', { name: 'Top' })
  await expect(top.getByRole('radio')).toHaveCount(4)
  await expect(top.getByRole('radio', { name: 'Sink' })).toHaveAttribute('aria-checked', 'true')
  const nest = section('Top').locator('.field-nest')
  const inNest = (name: string) => nest.locator('.field', { has: page.locator(`span:text-is("${name}")`) })
  await expect(inNest('Width')).toHaveCount(1)
  await expect(inNest('Basins')).toHaveCount(1)
  // No worktop: nothing set in under it; a sink again, and the worktop is back.
  await top.getByRole('radio', { name: 'None' }).click()
  await expect(nest).toHaveCount(0)
  expect((await saved(page)).s.props).toMatchObject({ worktop: false })
  await top.getByRole('radio', { name: 'Sink' }).click()
  expect((await saved(page)).s.props.worktop).toBeUndefined()
  // Under a sink, no oven nor dishwasher among its fronts.
  const fronts = page.getByRole('radiogroup', { name: 'Fronts' })
  await expect(fronts.getByRole('radio', { name: 'Drawers', exact: true })).toHaveCount(1)
  await expect(fronts.getByRole('radio', { name: /^(Oven|Dishwasher)$/ })).toHaveCount(0)
  // A hob on it instead: what is set in under it changes with it; an oven may go under it, and the
  // hob is as wide as it says, to one side.
  await top.getByRole('radio', { name: 'Hob' }).click()
  await expect(inNest('Basins')).toHaveCount(0)
  await expect(inNest('Width')).toHaveCount(1)
  await fronts.getByRole('radio', { name: 'Oven', exact: true }).click()
  await inNest('Alignment').getByRole('radio', { name: 'Left' }).click()
  expect((await saved(page)).s.props).toMatchObject({ top: 'Hob', fronts: 'Oven', align: 'Left' })
  // With the unit beside it: both made 50 cm deep at once.
  await page.keyboard.down('Shift')
  await page.mouse.click(...onScreen(2300, 400))
  await page.keyboard.up('Shift')
  const size = page.locator('.field-pair', { has: page.locator('.field-pair-name:text-is("W, D, H")') }).locator('input')
  await size.nth(1).fill('500')
  await size.nth(1).press('Enter')
  const nodes = await saved(page)
  expect(nodes.s.props).toMatchObject({ depth: 500, top: 'Hob' })
  expect(nodes.u.props).toMatchObject({ depth: 500 })
})

test('a hood dragged over base units set off the wall goes in line with their back, and goes on the wall once that is refused', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  // The wall's lower face at y = 100; two base units 25 off it, a hood on the face over the first.
  const units = drawing({
    n: { id: 'n', type: 'wall', parent: 'page_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 },
    b1: { id: 'b1', type: 'parametric', parent: 'page_1', order: 'a2', kind: 'arch.baseunit', props: {}, x: 1000, y: 125 },
    b2: { id: 'b2', type: 'parametric', parent: 'page_1', order: 'a3', kind: 'arch.baseunit', props: {}, x: 1600, y: 125 },
    h: { id: 'h', type: 'parametric', parent: 'page_1', order: 'a4', kind: 'arch.hood', props: { width: 600, depth: 450 }, x: 1000, y: 100 },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'kitchen.opencalque', units)
  const onScreen = await drawingOnScreen(page)
  const hood = async () => (await saved(page)).h as unknown as { x: number; y: number }
  // Dragged a little along the wall: lined up with the unit under it, its back on theirs.
  await page.mouse.click(...onScreen(1300, 300))
  await page.mouse.move(...onScreen(1300, 300))
  await page.mouse.down()
  await page.mouse.move(...onScreen(1330, 300), { steps: 6 })
  await page.mouse.up()
  expect(await hood()).toMatchObject({ x: 1000, y: 125 })
  // Held there a moment, pulled out of the wall and kept beside where it let go: that line is
  // refused, and brought back it goes on the face of the wall.
  const [x, y] = onScreen(1300, 325)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 6, y, { steps: 3 })
  await page.waitForTimeout(400)
  await page.mouse.move(x + 6, y + 30, { steps: 6 })
  await page.waitForTimeout(500)
  await page.mouse.move(x + 6, y + 32)
  await page.mouse.move(x + 6, y, { steps: 6 })
  await page.mouse.up()
  expect(await hood()).toMatchObject({ x: 1000, y: 100 })
})
