import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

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
  await page.locator('.toolbar').getByRole('button', { name: /^Wall, Lintel, Column/ }).click()
  await page.getByRole('menuitem', { name: /^Slab$/ }).click()
  // Under the room: a double-click inside it.
  const [rx, ry] = at(3000, 2000)
  await page.mouse.move(rx, ry, { steps: 3 })
  await page.mouse.dblclick(rx, ry)
  // A platform drawn by its corners, 150 thick, its top 600 over the floor, closed on its first corner.
  const thickness = page.locator('.quickbar .quick-field', { hasText: 'Thickness' }).locator('input')
  await thickness.fill('150')
  await thickness.press('Enter')
  const height = page.locator('.quickbar .quick-field', { hasText: 'Height' }).locator('input').last()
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
  expect(under).toMatchObject({ thickness: 200 })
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
  await page.locator('.toolbar').getByRole('button', { name: /^Wall, Lintel, Column/ }).click()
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
