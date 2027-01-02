import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/** The flip controls of a selected door: clicked, it opens to the other side of its wall, or changes hinge. */

failOnErrors()

test('a door turns over from the arrows shown with it, each click one step of undo', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Wall', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
    d: { id: 'd', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a2', kind: 'arch.door', props: { width: 900 }, x: 2000, y: 0 },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  await objectRows(page).filter({ hasText: 'Door' }).click()
  // It opens down the screen: its arrows stand above the wall, over its middle (x 2450).
  const [x, face] = at(2450, -100)
  await page.mouse.move(x, face - 35)
  await expect(page.locator('.status')).toContainText('Click to open it to the other side of its wall')
  await canvas(page).screenshot({ path: test.info().outputPath('door-arrows.png') })
  await page.mouse.click(x, face - 35)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  expect(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes.d.props).toMatchObject({ flip: true })
  // Opening up the screen now, its arrows went below the wall: the one along it changes hinge.
  const [, below] = at(2450, 100)
  await canvas(page).screenshot({ path: test.info().outputPath('door-flipped.png') })
  await page.mouse.click(x, below + 64)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(2)
  expect(JSON.parse(await page.evaluate(() => (window as any).saves[1])).nodes.d.props).toMatchObject({ flip: true, hinge: 'Right' })
  // Two clicks, two steps of undo.
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(3)
  expect(JSON.parse(await page.evaluate(() => (window as any).saves[2])).nodes.d.props).toEqual({ width: 900 })
})

test('the way a door opens is chosen from pictures before it is placed, and kept for the next ones', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({ w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Wall', a: { x: 0, y: 0 }, b: { x: 8000, y: 0 }, thickness: 200 } })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(1)
  const at = await drawingOnScreen(page)
  await page.locator('.toolbar').getByRole('button', { name: /^Door/ }).first().click()
  const ways = page.locator('.quickbar').getByRole('radiogroup', { name: 'Which way it opens' })
  await expect(ways.getByRole('radio')).toHaveCount(5)
  await expect(ways.getByRole('radio', { name: 'Opens to the side of the wall the pointer is on' })).toBeChecked()
  const place = async (x: number, y: number) => {
    const [sx, sy] = at(x, y)
    await page.mouse.move(sx, sy, { steps: 3 })
    await page.mouse.click(sx, sy)
  }
  // Chosen, it opens that way from either side of the wall, until the pointer is to say again.
  await ways.getByRole('radio', { name: 'Hinge on the right, opens upward on a level wall' }).click()
  await place(1500, 60)
  await place(3500, -60)
  await page.screenshot({ path: test.info().outputPath('door-ways.png') })
  await ways.getByRole('radio', { name: 'Opens to the side of the wall the pointer is on' }).click()
  await place(6000, -60)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const doors = (Object.values(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes) as any[]).filter((n) => n.kind === 'arch.door').sort((a, b) => a.x - b.x)
  expect(doors.map((d) => [d.rotation ?? 0, d.props.hinge ?? 'Left', d.props.flip ?? false])).toEqual([[0, 'Right', true], [0, 'Right', true], [180, 'Right', false]])
})

test('doors and windows are numbered from the right-click menu, each kind apart, and given tags, in one step of undo', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    w: { id: 'w', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Wall', a: { x: 0, y: 0 }, b: { x: 8000, y: 0 }, thickness: 200 },
    d2: { id: 'd2', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a2', kind: 'arch.door', props: { width: 900 }, x: 5000, y: 0 },
    d1: { id: 'd1', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a3', kind: 'arch.door', props: { width: 900 }, x: 1000, y: 0 },
    win: { id: 'win', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a4', kind: 'arch.window', props: { width: 1200 }, x: 2500, y: 0 },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(4)
  // All of it selected, the wall with them: only the doors and the windows are numbered.
  await objectRows(page).first().click()
  await objectRows(page).last().click({ modifiers: ['Shift'] })
  await objectRows(page).filter({ hasText: 'Window' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Number the doors and windows' }).click()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes
  // From left to right along the wall, the doors and the window each counted from 1.
  expect([nodes.d1.name, nodes.d2.name, nodes.win.name, nodes.w.name]).toEqual(['D01', 'D02', 'W01', 'Wall'])
  // Each has a tag of its own, a placement of one component that writes its mark.
  const tags = Object.values(nodes).filter((node: any) => node.type === 'instance' && node.of) as any[]
  expect(tags.map((tag) => tag.of).sort()).toEqual(['d1', 'd2', 'win'])
  expect(new Set(tags.map((tag) => tag.component)).size).toBe(1)
  await canvas(page).screenshot({ path: test.info().outputPath('tags.png') })
  // The mark of one is its name, in its properties (its tag is listed beside it as Tag W01).
  await objectRows(page).filter({ hasText: 'W01' }).filter({ hasNotText: 'Tag' }).click()
  await expect(page.locator('.field', { has: page.locator('span:text-is("Name")') }).locator('input').first()).toHaveValue('W01')
  // One step of undo takes them all away.
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(2)
  const undone = JSON.parse(await page.evaluate(() => (window as any).saves[1])).nodes
  expect([undone.d1.name, undone.d2.name, undone.win.name]).toEqual([undefined, undefined, undefined])
  expect(Object.values(undone).filter((node: any) => node.type === 'instance')).toEqual([])
})

test('the mirror tool leaves a mirrored copy across an axis of two points, or with Alt mirrors the selection itself', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    l: { id: 'l', type: 'line', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Line', a: { x: 0, y: 0 }, b: { x: 1500, y: 500 } },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  await objectRows(page).filter({ hasText: 'Line' }).click()
  await page.keyboard.press('n')
  // An upright axis at x 1600: the copy runs from 3200 back to 1700.
  await page.mouse.click(...at(1600, 0))
  await page.mouse.move(...at(1600, 500), { steps: 3 })
  await expect(page.locator('.status')).toContainText('Mirrored copy')
  await page.mouse.click(...at(1600, 500))
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const lines = (doc: any) => Object.values(doc.nodes).filter((n: any) => n.type === 'line') as any[]
  const first = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(lines(first).map((n) => [n.a, n.b])).toEqual([
    [{ x: 0, y: 0 }, { x: 1500, y: 500 }],
    [{ x: 3200, y: 0 }, { x: 1700, y: 500 }],
  ])
  // The copy is selected; with Alt it goes back across a level axis at y 600, with no copy.
  await page.keyboard.press('n')
  await page.mouse.click(...at(0, 600))
  await page.keyboard.down('Alt')
  await page.mouse.move(...at(1000, 600), { steps: 3 })
  await page.mouse.click(...at(1000, 600))
  await page.keyboard.up('Alt')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(2)
  const second = JSON.parse(await page.evaluate(() => (window as any).saves[1]))
  expect(lines(second).map((n) => [n.a, n.b])).toEqual([
    [{ x: 0, y: 0 }, { x: 1500, y: 500 }],
    [{ x: 3200, y: 1200 }, { x: 1700, y: 700 }],
  ])
})
