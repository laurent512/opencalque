import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, pickIn, recordSaves, startWith } from './support'

/*
 * A tall unit made of sections: edited in Properties as a picture of them, and by the lines between
 * its sections where an elevation draws it.
 */
failOnErrors()

/** A wall along the top, a tall unit against it with no sections of its own, and an elevation of the wall drawn below the plan, its floor at y = 4000. */
const plan = drawing(
  {
    n: { id: 'n', type: 'wall', parent: 'page_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 },
    t: { id: 't', type: 'parametric', parent: 'page_1', order: 'a2', kind: 'arch.tallunit', props: {}, x: 3000, y: 100 },
    h: { id: 'h', type: 'parametric', parent: 'page_1', order: 'a5', kind: 'arch.hob', props: {}, x: 1000, y: 100 },
    v: { id: 'v', type: 'viewline', parent: 'page_1', order: 'a3', a: { x: 100, y: 1100 }, b: { x: 4900, y: 1100 }, depth: 1000 },
    vv: { id: 'vv', type: 'elevation', parent: 'page_1', order: 'a4', line: 'v', x: 100, y: 4000 },
  },
  { version: 3 },
)

/** The sections of the tall unit (or of another object) as the drawing is saved. */
async function savedSections(page: Page, id = 't'): Promise<{ type: string; height: number }[] | undefined> {
  const before = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(before + 1)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1))).nodes[id].props.sections
}

/** The sections of the unit selected as Properties pictures them, the top one first; the one picked edited under them. */
function stackOf(page: Page) {
  const stack = page.locator('.stack-field')
  const editor = stack.locator('.stack-row')
  return {
    stack,
    blocks: stack.locator('.stack-block'),
    /** The block shown at `place`, clicked to edit it. */
    pick: (place: number) => stack.locator('.stack-block').nth(place).locator('.stack-pick'),
    editor,
    input: (name: string) => editor.locator('.field', { has: page.locator(`span:text-is("${name}")`) }).locator('input'),
    choice: (name: string) => editor.locator('.field', { has: page.locator(`span:text-is("${name}")`) }).locator('.select'),
  }
}

test('a tall unit’s sections are a picture in Properties, as they stand: its Contents first, then each picked and changed, one added on top and moved into place, and its Contents chosen again', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'kitchen.opencalque', plan)
  const onScreen = await drawingOnScreen(page)
  await page.mouse.click(...onScreen(3300, 400))
  const { stack, blocks, pick, editor, input, choice } = stackOf(page)
  // Those its Contents says, the top one first: a door sharing what the others leave, the microwave, the oven, a door.
  await expect(blocks).toHaveCount(4)
  await expect(blocks.nth(0)).toContainText('Door')
  await expect(blocks.nth(0)).toContainText('auto · 315 mm')
  await expect(blocks.nth(1)).toContainText('Microwave')
  // Its Contents, each pictured: the one it has lit.
  const contents = page.locator('.field', { has: page.locator('span:text-is("Contents")') })
  await expect(contents.getByRole('radio', { name: 'Oven and microwave' })).toHaveAttribute('aria-checked', 'true')
  // Nothing picked, nothing edited.
  await expect(editor).toHaveCount(0)
  // The bottom one picked and made a drawer: they are its own now, and no Contents is lit.
  await pick(3).click()
  await pickIn(page, choice('Section'), 'Drawer')
  await expect(contents.getByRole('radio', { checked: true })).toHaveCount(0)
  // Chosen, it is made a drawer's usual height, then the height typed.
  await expect(input('Height')).toHaveValue('240')
  await input('Height').fill('720')
  await input('Height').press('Enter')
  // One added, on top, and picked; made 280 high, then dragged by its grip onto the lower half of
  // the microwave: it goes under it, over the oven, still picked.
  await pickIn(page, stack.locator('.stack-add'), 'Open')
  await expect(blocks).toHaveCount(5)
  await expect(pick(0)).toHaveAttribute('aria-pressed', 'true')
  await expect(input('Height')).toHaveValue('380')
  await input('Height').fill('280')
  await input('Height').press('Enter')
  const [grip, target] = [(await blocks.nth(0).locator('.stack-grip').boundingBox())!, (await blocks.nth(2).boundingBox())!]
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 6, { steps: 3 })
  // Over the top of the block under it, it would stay where it is: no line says it would go there.
  const next = (await blocks.nth(1).boundingBox())!
  await page.mouse.move(next.x + 60, next.y + next.height * 0.25, { steps: 3 })
  await expect(stack.locator('.drop-above, .drop-below')).toHaveCount(0)
  // On the lower half of the microwave: the gap over the oven, one line, drawn on the oven's top edge.
  await page.mouse.move(target.x + 60, target.y + target.height * 0.8, { steps: 5 })
  await expect(stack.locator('.drop-above, .drop-below')).toHaveCount(1)
  await expect(blocks.nth(3)).toHaveClass(/drop-above/)
  await page.mouse.up()
  await expect(blocks.nth(2)).toContainText('Open')
  await expect(pick(2)).toHaveAttribute('aria-pressed', 'true')
  // The door at the top shares what is left: the unit is as high as it says, which may be typed.
  const height = page.locator('.field-pair', { has: page.locator('.field-pair-name:text-is("W, D, H")') }).locator('input').nth(2)
  await expect(height).toHaveValue('2150')
  await expect(height).not.toHaveAttribute('readonly', '')
  // Given a height, as every other: the unit is as high as its sections; typed, its top section takes the difference.
  await pick(0).click()
  await input('Height').fill('315')
  await input('Height').press('Enter')
  await expect(height).toHaveValue('2400')
  await expect(height).not.toHaveAttribute('readonly', '')
  await height.fill('2450')
  await height.press('Enter')
  await expect(height).toHaveValue('2450')
  await height.fill('2400')
  await height.press('Enter')
  await expect(height).toHaveValue('2400')
  // A filler added on top: the unit goes up to the ceiling (2500), the filler as high as what the others leave.
  await pickIn(page, stack.locator('.stack-add'), 'Filler')
  await expect(blocks).toHaveCount(6)
  await expect(blocks.nth(0)).toContainText('Filler')
  await expect(blocks.nth(0)).toContainText('auto · 100 mm')
  // Up to the ceiling, its height is shown, not typed: written as text, with no box.
  const sizes = page.locator('.field-pair', { has: page.locator('.field-pair-name:text-is("W, D, H")') })
  await expect(sizes.locator('output')).toHaveText(/^2500\D/)
  await expect(sizes.locator('input')).toHaveCount(2)
  expect(await savedSections(page)).toMatchObject([
    { type: 'Drawer', height: 720 },
    { type: 'Oven', height: 595 },
    { type: 'Open', height: 280 },
    { type: 'Microwave', height: 390 },
    { type: 'Door', height: 315 },
    { type: 'Filler' },
  ])
  // Taken out by the bin on its right, the picture holds five again.
  await blocks.nth(0).getByRole('button', { name: 'Remove' }).click()
  await expect(blocks).toHaveCount(5)
  // A Contents chosen again takes its own sections out: a door, the oven, the doors at the top.
  await contents.getByRole('radio', { name: 'Oven', exact: true }).click()
  await expect(blocks).toHaveCount(3)
  await expect(blocks.nth(1)).toContainText('Oven')
  expect(await savedSections(page)).toBeUndefined()
})

test('the handle of a tall unit’s door is set near its top, in the middle or near its bottom, on that door alone, then given to every door of the unit', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'kitchen.opencalque', plan)
  const onScreen = await drawingOnScreen(page)
  await page.mouse.click(...onScreen(3300, 400))
  const { pick, editor } = stackOf(page)
  // The door at the top: its handle low, its hinge on the right; the door at the bottom keeps its own.
  await pick(0).click()
  // Its height set in under the kind of handle, with no name of its own.
  const handle = editor.locator('.field', { has: page.getByRole('radiogroup', { name: 'Handle', exact: true }) })
  await expect(handle.getByRole('radio', { name: 'Middle' })).toHaveAttribute('aria-checked', 'true')
  await handle.getByRole('radio', { name: 'Bottom' }).click()
  await editor.getByRole('radiogroup', { name: 'Hinge' }).getByRole('radio', { name: 'Right' }).click()
  expect(await savedSections(page)).toMatchObject([{ type: 'Door', handle: 'Middle', hinge: 'Left' }, { type: 'Oven' }, { type: 'Microwave' }, { type: 'Door', handle: 'Bottom', hinge: 'Right' }])
  // Given to every door: the one at the bottom too, its hinge left as it was; the oven and the microwave have none.
  const spread = handle.getByRole('button', { name: 'Apply to every door' })
  await spread.click()
  // Every door has it now: the button, with nothing more to do, is gone.
  await expect(spread).toHaveCount(0)
  const saved = await savedSections(page)
  expect(saved).toMatchObject([{ type: 'Door', handle: 'Bottom', hinge: 'Left' }, { type: 'Oven' }, { type: 'Microwave' }, { type: 'Door', handle: 'Bottom', hinge: 'Right' }])
  expect(saved![1]).not.toHaveProperty('handle', 'Bottom')
  // Then its hinge.
  await editor.locator('.field', { has: page.locator('span:text-is("Hinge")') }).getByRole('button', { name: 'Apply to every door' }).click()
  expect((await savedSections(page))![0]).toMatchObject({ hinge: 'Right' })
})

test('a base unit with a hob, a hob of format 3 opened, is made of sections too, from what its Fronts says', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'kitchen.opencalque', plan)
  const onScreen = await drawingOnScreen(page)
  await page.mouse.click(...onScreen(1300, 400))
  const { blocks, pick, choice } = stackOf(page)
  // Its fronts pictured under their heading, which names them.
  const fronts = page.getByRole('radiogroup', { name: 'Fronts' })
  // An oven over a drawer, the top one first.
  await expect(fronts.getByRole('radio', { name: 'Oven', exact: true })).toHaveAttribute('aria-checked', 'true')
  await expect(blocks).toHaveCount(2)
  await expect(blocks.nth(0)).toContainText('Oven')
  // The drawer made an open niche, sharing what the oven leaves as it did: its own sections, no Fronts lit.
  await pick(1).click()
  await pickIn(page, choice('Section'), 'Open')
  await expect(fronts.getByRole('radio', { checked: true })).toHaveCount(0)
  expect(await savedSections(page, 'h')).toMatchObject([
    { type: 'Open', height: 0 },
    { type: 'Oven', height: 595 },
  ])
  // Nothing under it: no unit, and no sections to show.
  await fronts.getByRole('radio', { name: 'Nothing under it' }).click()
  await expect(blocks).toHaveCount(0)
  expect(await savedSections(page, 'h')).toBeUndefined()
})

test('the line between two sections of a tall unit is dragged up and down in an elevation, an oven over it moved whole', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'kitchen.opencalque', plan)
  const onScreen = await drawingOnScreen(page)
  // Picked in the elevation by a double-click, which goes into it.
  await page.mouse.dblclick(...onScreen(3300, 4000 - 1500))
  // The elevation draws it from x = 3000 to 3600; the line over its lower doors at 850 above the floor.
  await page.mouse.move(...onScreen(3300, 4000 - 850))
  await expect(canvas(page)).toHaveCSS('cursor', 'row-resize')
  await expect(page.locator('.status')).toContainText('Drag the line up or down')
  await page.mouse.down()
  await page.mouse.move(...onScreen(3300, 4000 - 1050), { steps: 5 })
  await page.mouse.up()
  // Taken up 200 mm, by whole steps of the grid: the doors under it 950, the oven and the microwave
  // over it go up as they are, the doors at the top 200 lower, its top where it was.
  expect((await savedSections(page))!.map((row) => row.height)).toEqual([950, 595, 390, 115])
})

test('a unit copied where an elevation draws it is pasted in that view, beside it while the pointer is on it, the next beside that one, then where the pointer is', { tag: '@clipboard' }, async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'kitchen.opencalque', plan)
  const onScreen = await drawingOnScreen(page)
  // Picked in the elevation by a double-click, which goes into it, where it is drawn from x = 3000 to 3600.
  await page.mouse.dblclick(...onScreen(3300, 4000 - 1500))
  // Inside the view, Structure lists what it holds: the units pasted on the plan are counted in what is saved.
  const saveNodes = async () => {
    const before = await page.evaluate(() => (window as any).saves.length)
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBeGreaterThan(before)
    return Object.values(JSON.parse(await page.evaluate(() => (window as any).saves.at(-1))).nodes) as { kind?: string; parent?: string; x: number; y: number }[]
  }
  const tall = async () => (await saveNodes()).filter((node) => node.kind === 'arch.tallunit')
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await tall()).length).toBe(2)
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await tall()).length).toBe(3)
  // The pointer taken to the left of the view: the next is pasted there, centred on it.
  await page.mouse.move(...onScreen(1500, 4000 - 1000))
  await page.keyboard.press('Control+v')
  await expect.poll(async () => (await tall()).length).toBe(4)
  const nodes = await saveNodes()
  // On the plan, not in the view gone into.
  expect(nodes.filter((node) => node.kind === 'arch.tallunit').every((node) => node.parent === 'page_1')).toBe(true)
  // Along the wall, against it: the one where the pointer was, from 1200; the original and the two beside it, 3000, 3600, 4200.
  const units = nodes.filter((node) => node.kind === 'arch.tallunit').map((node) => [node.x, node.y])
  expect(units.sort((p, q) => p[0] - q[0])).toEqual([
    [1200, 100],
    [3000, 100],
    [3600, 100],
    [4200, 100],
  ])
})
