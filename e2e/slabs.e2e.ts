import { expect, test } from '@playwright/test'
import { building } from './build'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, pickIn, recordSaves, startWith } from './support'

/*
 * Slabs (#107): the tool beside Wall, Lintel and Column draws one by its corners, or under a room
 * double-clicked, out to its walls, as thick and as high as its bar says; it is stacked under the walls.
 */

failOnErrors()

const corners = [
  { x: 0, y: 0 },
  { x: 6000, y: 0 },
  { x: 6000, y: 4000 },
  { x: 0, y: 4000 },
]
const walls = Object.fromEntries(corners.map((a, i) => [`w${i}`, { id: `w${i}`, type: 'wall', parent: 'page_1', layer: 'layer_1', order: `a${i + 1}`, a, b: corners[(i + 1) % 4], thickness: 200 }]))

test('a slab is drawn by its corners, and under a room double-clicked, out to its walls', async ({ page }) => {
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
  await page.getByRole('menuitem', { name: /^Slab$/ }).click()
  // Under the room: a double-click inside it.
  const [rx, ry] = at(3000, 2000)
  await page.mouse.move(rx, ry, { steps: 3 })
  await page.mouse.dblclick(rx, ry)
  // A platform drawn by its corners, 150 thick, its top 600 over the floor, closed on its first corner.
  const thickness = page.locator('.quickbar .quick-field', { hasText: 'Thickness' }).locator('input')
  await thickness.fill('150')
  await thickness.press('Enter')
  const height = page.locator('.quickbar .quick-field', { hasText: /^Z/ }).locator('input').last()
  await height.fill('600')
  await height.press('Enter')
  await click(4000, 2500)
  await click(5500, 2500)
  await click(5500, 3600)
  await click(4000, 3600)
  await click(4000, 2500)
  await canvas(page).screenshot({ path: test.info().outputPath('slabs.png') })
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(saved.version).toBe(18)
  const nodes = Object.values(saved.nodes) as any[]
  const slabs = nodes.filter((n) => n.type === 'slab')
  expect(slabs).toHaveLength(2)
  const under = slabs.find((n) => n.points.length === 4 && n.points.some((p: any) => p.x === -100))
  // Drawn with no thickness typed: as thick as the slab of its level, which it follows.
  expect(under.thickness).toBeUndefined()
  expect(under.height).toBeUndefined()
  const xs = under.points.map((p: any) => p.x)
  expect([Math.min(...xs), Math.max(...xs)]).toEqual([-100, 6100])
  const platform = slabs.find((n) => n !== under)
  expect(platform).toMatchObject({ thickness: 150, height: 600 })
  expect(platform.points).toHaveLength(4)
  // Both under the walls in the stacking order.
  const lowest = nodes.filter((n) => n.parent === 'page_1').sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
  expect(lowest.slice(0, 2).every((n) => n.type === 'slab')).toBe(true)
})

test('an opening in the floor is drawn by its corners beside the slab, and as a room double-clicked', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  // The square split in two by a wall at x = 3000, a room in each half.
  const split = { id: 'mid', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a5', a: { x: 3000, y: 0 }, b: { x: 3000, y: 4000 }, thickness: 200 }
  const room = (id: string, x: number, order: string) => ({ id, type: 'room', parent: 'page_1', layer: 'layer_1', order, x, y: 3500, name: id })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({ ...walls, mid: split, Hall: room('Hall', 1500, 'a6'), Void: room('Void', 4500, 'a7') }))
  const at = await drawingOnScreen(page)
  const click = async (x: number, y: number) => {
    const [sx, sy] = at(x, y)
    await page.mouse.move(sx, sy, { steps: 3 })
    await page.mouse.click(sx, sy)
  }
  await page.locator('.toolbar').getByRole('button', { name: /^Wall, Lintel, Railing, Column/ }).click()
  await page.getByRole('menuitem', { name: /^Slab$/ }).click()
  // An opening in the floor is a mode of the Slab tool, in the bar above the tools.
  const bar = page.locator('.quickbar')
  const modes = page.locator('.quickbar').getByRole('radiogroup', { name: 'Slab' })
  const before = (await modes.boundingBox())!
  await page.locator('.quickbar').getByRole('radio', { name: /^Opening in the floor/ }).click()
  // The thickness of a slab goes from sight, keeping its place: the bar keeps the width of the Slab mode, and the choice of modes stays where it was.
  await expect(bar.locator('.quick-field', { hasText: 'Thickness' })).toBeHidden()
  const after = (await modes.boundingBox())!
  expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeLessThan(1)
  // 1 m by 2 m in the hall, closed on its first corner.
  await click(1000, 500)
  await click(2000, 500)
  await click(2000, 2500)
  await click(1000, 2500)
  await click(1000, 500)
  // The whole floor of the other room, double-clicked: a double-height space.
  const [rx, ry] = at(4500, 2000)
  await page.mouse.move(rx, ry, { steps: 3 })
  await page.mouse.dblclick(rx, ry)
  await canvas(page).screenshot({ path: test.info().outputPath('floor-openings.png') })
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(saved.version).toBe(19)
  const openings = (Object.values(saved.nodes) as any[]).filter((n) => n.type === 'slab')
  expect(openings).toHaveLength(2)
  // Openings only: no thickness, height nor material.
  expect(openings.every((n) => n.hole === true && n.thickness === undefined && n.height === undefined && n.material === undefined)).toBe(true)
  const xs = openings.find((n) => n.points.some((p: any) => p.x > 3000)).points.map((p: any) => p.x)
  // The room's floor, up to the faces of its walls.
  expect([Math.min(...xs), Math.max(...xs)]).toEqual([3100, 5900])
})

test('a material dragged from the Materials panel inside a slab is its material, shown inside it on the plan', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  // A platform of no material, with no room over it.
  const platform = { id: 's', type: 'slab', parent: 'page_1', layer: 'layer_1', order: 'a1', points: corners, thickness: 200 }
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({ s: platform }))
  const at = await drawingOnScreen(page)
  await page.locator('.rail-tab[title="Materials"]').click()
  const row = page.locator('[data-panel="materials"] .row.material').filter({ has: page.locator('.material-name', { hasText: /^Brick$/ }) })
  await row.scrollIntoViewIfNeeded()
  const from = (await row.boundingBox())!
  await page.mouse.move(from.x + 40, from.y + from.height / 2)
  await page.mouse.down()
  const [x, y] = at(2000, 1500)
  await page.mouse.move(x, y, { steps: 10 })
  await expect(page.locator('.carried-material.over')).toContainText('Brick')
  await page.mouse.up()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(saved.nodes.s.material).toBe('brick')
  await canvas(page).screenshot({ path: test.info().outputPath('slab-material.png') })
})

test('a click inside a slab selects it, a drag then moves it; a drag from inside one not selected draws a box', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const platform = { id: 's', type: 'slab', parent: 'page_1', layer: 'layer_1', order: 'a1', points: corners, thickness: 200 }
  const box = { id: 'r', type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'a2', x: 1000, y: 1000, width: 500, height: 500 }
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({ s: platform, r: box }))
  const at = await drawingOnScreen(page)
  const selected = page.locator('[data-panel="objects"] .row.selected')
  // A box drawn from inside the slab, round the rectangle: the rectangle alone.
  const [ax, ay] = at(800, 800)
  const [bx, by] = at(1700, 1700)
  await page.mouse.move(ax, ay)
  await page.mouse.down()
  await page.mouse.move(bx, by, { steps: 8 })
  await page.mouse.up()
  await expect(selected).toHaveCount(1)
  await expect(selected).toHaveText(/Rectangle/)
  // A click inside it, away from the rectangle: the slab.
  const [x, y] = at(4000, 3000)
  await page.mouse.click(x, y)
  await expect(selected).toHaveCount(1)
  await expect(selected).toHaveText(/Slab/)
  // Selected, the pointer inside it says it moves, and dragged from inside, it does.
  const [tx, ty] = at(4500, 3000)
  await page.mouse.move(x + 5, y, { steps: 2 })
  await expect.poll(() => canvas(page).evaluate((el) => getComputedStyle(el).cursor)).toBe('move')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(tx, ty, { steps: 8 })
  await page.mouse.up()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(saved.nodes.s.points[0].x).toBeGreaterThan(300)
  expect(saved.nodes.r.x).toBe(1000)
})

test('a slab under a room is selected by a click on the floor of the room, and dragged from there once selected', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const under = { id: 's', type: 'slab', parent: 'page_1', layer: 'layer_1', order: 'a0', points: [{ x: -100, y: -100 }, { x: 6100, y: -100 }, { x: 6100, y: 4100 }, { x: -100, y: 4100 }], thickness: 200 }
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({ s: under, ...walls }))
  const at = await drawingOnScreen(page)
  const selected = page.locator('[data-panel="objects"] .row.selected')
  const [x, y] = at(2000, 1000)
  await page.mouse.move(x, y, { steps: 3 })
  await page.mouse.click(x, y)
  await expect(selected).toHaveText(/Slab/)
  const [tx, ty] = at(2500, 1000)
  await page.mouse.down()
  await page.mouse.move(tx, ty, { steps: 8 })
  await page.mouse.up()
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(saved.nodes.s.points[0].x).toBeGreaterThan(300)
  // The walls stay where they were.
  expect(saved.nodes.w0.a).toEqual({ x: 0, y: 0 })
})

test('the last corner of a slab lines up with its first, without Shift and without resting on it', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: true })
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing(walls))
  const at = await drawingOnScreen(page)
  // Each click a few pixels off where it is meant, as a hand leaves it.
  const click = async (x: number, y: number, off = 4) => {
    const [sx, sy] = at(x, y)
    await page.mouse.move(sx + off, sy - off, { steps: 3 })
    await page.mouse.click(sx + off, sy - off)
  }
  await page.locator('.toolbar').getByRole('button', { name: /^Wall, Lintel, Railing, Column/ }).click()
  await page.getByRole('menuitem', { name: /^Slab$/ }).click()
  await click(1000, 1000, 0)
  await click(4000, 1000)
  await click(4000, 3000)
  // Upright from the first corner, level with the third: there exactly.
  await click(1000, 3000)
  await click(1000, 1000, 0)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  const slab = (Object.values(saved.nodes) as any[]).find((n) => n.type === 'slab')
  const [first, , third, fourth] = slab.points
  expect(slab.points).toHaveLength(4)
  expect(fourth).toEqual({ x: first.x, y: third.y })
})

test('a slab of no thickness of its own follows its level, says so when the pointer rests on it, and goes there to change it', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const level = { id: 'l0', type: 'level', parent: 'page_1', order: 'a0', name: 'Level 0', height: 2700, slab: 300 }
  const tied = { id: 's', type: 'slab', parent: 'l0', layer: 'layer_1', order: 'a1', points: corners }
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({ l0: level, s: tied }, { version: 18 }))
  await page.locator('[data-panel="objects"] .row').filter({ hasText: 'Slab' }).first().click()
  const properties = page.locator('[data-panel="properties"]')
  const thickness = properties.getByLabel(/^Thickness/)
  const again = properties.locator('.field', { hasText: 'Thickness' }).getByRole('button', { name: 'Follow it again' })
  // Its level's, written plainly, nothing after it; its area, worked out, written as text.
  await expect(thickness).toHaveValue('')
  await expect(thickness).toHaveAttribute('placeholder', '300')
  await expect(properties.locator('.field.follows', { hasText: 'Thickness' }).locator('.field-follows')).toHaveText('300 (auto)')
  await expect(again).toHaveCount(0)
  await expect(properties.locator('.field.computed', { hasText: 'Area' }).locator('output')).toHaveText(/m²/)
  // Worked out, not set: under Measurements, the last section.
  await expect(properties.locator('section.section h3').last()).toHaveText('Measurements')
  await expect(properties.locator('section.section').last().locator('.field.computed')).toHaveCount(2)
  // A thickness of its own: a button after it; clicked, the slab follows its level again.
  await thickness.fill('150')
  await expect(properties.locator('.field-follows')).toHaveCount(0)
  await thickness.press('Enter')
  await expect(again).toHaveCount(1)
  await again.click()
  await expect(again).toHaveCount(0)
  await expect(thickness).toHaveValue('')
  // Resting on it says what it follows, and takes to the level's slab, in Properties with nothing selected.
  await thickness.hover()
  const tip = page.locator('.tip-card:not(.tip-plain)')
  await expect(tip).toContainText('As thick as the slab of its level, Level 0: 300 mm now.')
  await page.screenshot({ path: test.info().outputPath('auto-tip.png') })
  await tip.getByRole('button', { name: 'Set the slab of Level 0' }).click()
  await expect(tip).toHaveCount(0)
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveCount(0)
  const slab = properties.locator('input[name="level-slab"]')
  await expect(slab).toBeFocused()
  await expect(slab).toHaveValue('300')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(saved.nodes.s.thickness).toBeUndefined()
})

test('a room says what is over it, the slab, a false ceiling or the sky, under Finishes with its floor', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const onLevel = (level: string) => Object.fromEntries(Object.values(walls).map((wall) => [`${level}${wall.id}`, { ...wall, id: `${level}${wall.id}`, parent: level }]))
  const nodes = {
    l0: { id: 'l0', type: 'level', parent: 'page_1', order: 'a0', name: 'Level 0', height: 2700, slab: 250 },
    l1: { id: 'l1', type: 'level', parent: 'page_1', order: 'a1', name: 'Level 1', height: 2700, slab: 250 },
    ...onLevel('l0'),
    ...onLevel('l1'),
    r0: { id: 'r0', type: 'room', parent: 'l0', layer: 'layer_1', order: 'a9', x: 3000, y: 2000, name: 'Patio' },
  }
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing(nodes, { version: 18 }))
  await page.locator('[data-panel="objects"] .row').filter({ hasText: 'Patio' }).first().click()
  const properties = page.locator('[data-panel="properties"]')
  const finishes = properties.locator('section.section', { has: page.locator('h3', { hasText: /^Finishes$/ }) })
  const row = (name: string) => finishes.locator('.field').filter({ has: page.locator(':scope > span', { hasText: new RegExp(`^${name}$`) }) })
  // Its floor and what is over it, together: on a level of no false ceiling, the slab above.
  await expect(row('Floor')).toBeVisible()
  await expect(row('Ceiling').locator('.select')).toHaveText(/Under the slab/)
  await expect(finishes.getByLabel(/^Ceiling height/)).toHaveCount(0)
  // A false ceiling: its height under it, a little under the slab.
  await pickIn(page, row('Ceiling').locator('.select'), 'False ceiling')
  await expect(finishes.getByLabel(/^Ceiling height/)).toHaveValue('2400')
  // Open to the sky: no height, and no slab over it.
  await pickIn(page, row('Ceiling').locator('.select'), 'Open to the sky')
  await expect(row('Ceiling').locator('.select')).toHaveText(/Open to the sky/)
  await expect(finishes.getByLabel(/^Ceiling height/)).toHaveCount(0)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0]))
  expect(saved.nodes.r0).toMatchObject({ open: true, ceiling: 2400 })
})

test('a wall of no height of its own goes up to the slab above, says so when the pointer rests on it, and goes there to change it', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const onLevel = (level: string) => Object.fromEntries(Object.values(walls).map((wall) => [`${level}${wall.id}`, { ...wall, id: `${level}${wall.id}`, parent: level }]))
  const nodes = {
    l0: { id: 'l0', type: 'level', parent: 'page_1', order: 'a0', name: 'Level 0', height: 2700, slab: 250 },
    l1: { id: 'l1', type: 'level', parent: 'page_1', order: 'a1', name: 'Level 1', height: 2700, slab: 300 },
    ...onLevel('l0'),
    ...onLevel('l1'),
  }
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing(nodes, { version: 18 }))
  await page.locator('[data-panel="objects"] .row').filter({ hasText: 'Wall' }).first().click()
  const properties = page.locator('[data-panel="properties"]')
  const height = properties.getByLabel(/^Height/)
  const again = properties.locator('.field', { hasText: 'Height' }).getByRole('button', { name: 'Follow it again' })
  // Its level's height, up to the underside of the slab above.
  await expect(height).toHaveValue('')
  await expect(height).toHaveAttribute('placeholder', '2700')
  await expect(again).toHaveCount(0)
  await height.fill('2400')
  await height.press('Enter')
  // Its own: the button after it says what it would follow.
  await again.hover()
  await expect(page.locator('.tip-card:not(.tip-plain)')).toContainText('Your own value')
  await again.click()
  await expect(again).toHaveCount(0)
  await expect(height).toHaveValue('')
  await page.mouse.move(0, 0)
  await height.hover()
  const tip = page.locator('.tip-card:not(.tip-plain)')
  await expect(tip).toContainText('As high as its level, Level 0, from its floor to the underside of the slab above: 2700 mm now.')
  await tip.getByRole('button', { name: 'Set the heights of Level 0' }).click()
  await expect(properties.locator('input[name="level-ceiling"]')).toBeFocused()
})

test('what is selected is dragged before the corner of a wall beside it, which still goes when nothing is selected there', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  // A slab whose first corner is 40 mm from the corner of two walls, a few pixels; a column over another corner of the walls.
  const slab = { id: 'slab', type: 'slab', parent: 'page_1', layer: 'layer_1', order: 'a0', points: [{ x: 40, y: 0 }, ...corners.slice(1)] }
  const column = { id: 'column', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a6', kind: 'arch.column', props: { width: 600, depth: 600 }, x: 6000, y: 4000 }
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', drawing({ ...walls, slab, column }))
  const at = await drawingOnScreen(page)
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(...at(...from), { steps: 3 })
    await page.mouse.down()
    await page.mouse.move(...at(...to), { steps: 6 })
    await page.mouse.up()
  }
  const saved = async () => {
    const count: number = await page.evaluate(() => (window as any).saves.length)
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(count + 1)
    return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1))).nodes
  }
  const wallEnds = (nodes: any) => Object.keys(walls).map((id) => [nodes[id].a, nodes[id].b])
  const before = Object.values(walls).map(({ a, b }) => [a, b])

  // The slab's corner, by its handle.
  await objectRows(page).filter({ hasText: 'Slab' }).click()
  await drag([40, 0], [800, 700])
  let nodes = await saved()
  expect(wallEnds(nodes)).toEqual(before)
  expect(Math.abs(nodes.slab.points[0].x - 800)).toBeLessThan(30)
  expect(Math.abs(nodes.slab.points[0].y - 700)).toBeLessThan(30)

  // The column, pressed in its middle, where the two walls meet under it.
  await objectRows(page).filter({ hasText: 'Column' }).click()
  await drag([6000, 4000], [5000, 3000])
  nodes = await saved()
  expect(wallEnds(nodes)).toEqual(before)
  expect(Math.abs(nodes.column.x - 5000)).toBeLessThan(30)

  // Nothing selected, a press on the corner of the walls takes it, with both of them.
  await page.keyboard.press('Escape')
  await drag([6000, 0], [6500, 0])
  nodes = await saved()
  expect(Math.abs(nodes.w0.b.x - 6500)).toBeLessThan(30)
  expect(nodes.w1.a).toEqual(nodes.w0.b)
})

test('a corner of a slab dragged lines up with the others of its outline, and with an opening on the level under it', async ({ page }) => {
  const d = building()
  const [ground, first] = d.levels(2, { slab: 200 })
  const points = (...all: [number, number][]) => all.map(([x, y]) => ({ x, y }))
  d.node('slab', { id: 'hole', parent: ground, hole: true, points: points([1230, 500], [2230, 500], [2230, 1500], [1230, 1500]) })
  d.node('slab', { id: 's', parent: first, points: points([0, 0], [6010, 0], [5500, 4000], [0, 4000]) })
  await startWith(page, { snapToGrid: false })
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', d.json())
  await page.locator('.rail-tab[title="Pages"]').click()
  await page.locator('[data-panel="pages"] .row.page-level', { hasText: 'Level 1' }).click()
  // The drawing opened on the level under it, fitted to what that one holds.
  await page.keyboard.press('Shift+1')
  await objectRows(page).filter({ hasText: 'Slab' }).click()
  const at = await drawingOnScreen(page)
  const drag = async (from: [number, number], to: [number, number], picture: string) => {
    await page.mouse.move(...at(...from))
    await page.mouse.down()
    await page.mouse.move(...at(...to), { steps: 6 })
    await canvas(page).screenshot({ path: test.info().outputPath(picture) })
    await page.mouse.up()
  }
  // Nearly under the corner over it: exactly under it.
  await drag([5500, 4000], [6040, 3300], 'own.png')
  // Nearly under the side of the stairwell of the level below, drawn faint: exactly under it.
  await drag([0, 4000], [1260, 2900], 'below.png')
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const saved = JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes.s.points
  expect(saved[2].x).toBe(6010)
  expect(Math.abs(saved[2].y - 3300)).toBeLessThan(30)
  expect(saved[3].x).toBe(1230)
  expect(Math.abs(saved[3].y - 2900)).toBeLessThan(30)
})
