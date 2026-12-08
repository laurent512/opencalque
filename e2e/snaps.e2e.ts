import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

/** Snapping to circles (where a line crosses one, where a line from a point touches one), and the kinds of snap switched on and off. */

failOnErrors()

const plan = drawing({
  round: { id: 'round', type: 'ellipse', parent: 'page_1', layer: 'layer_1', order: 'a1', cx: 0, cy: 0, rx: 1000, ry: 1000 },
  level: { id: 'level', type: 'line', parent: 'page_1', layer: 'layer_1', order: 'a2', a: { x: -2000, y: 600 }, b: { x: 2000, y: 600 } },
})

test('a line drawn from where a line crosses a circle, and one from a point to where it touches the circle', async ({ page }) => {
  await startWith(page, { snapToGrid: false })
  await recordSaves(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  const click = async (x: number, y: number) => {
    const [sx, sy] = at(x, y)
    await page.mouse.move(sx, sy, { steps: 3 })
    await page.mouse.click(sx, sy)
  }

  // From near where the level line crosses the circle, at (800, 600), up to the right.
  await page.keyboard.press('l')
  await click(785, 590)
  await click(1500, -800)
  await page.keyboard.press('Escape')
  // From the end of the level line, to near where a line from there touches the circle, at about (206, 978).
  await click(2000, 600)
  const [sx, sy] = at(215, 965)
  await page.mouse.move(sx, sy, { steps: 3 })
  await canvas(page).screenshot({ path: test.info().outputPath('tangent.png') })
  await page.mouse.click(sx, sy)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = Object.values(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes) as any[]
  const drawn = nodes.filter((n) => n.type === 'line' && n.id !== 'level')
  expect(drawn).toHaveLength(2)
  const [fromCrossing, tangent] = drawn
  expect(fromCrossing.a).toEqual({ x: 800, y: 600 })
  expect(tangent.a).toEqual({ x: 2000, y: 600 })
  // On the circle, and square there to the line from its centre: the line touches it.
  const p = tangent.b
  expect(Math.hypot(p.x, p.y)).toBeCloseTo(1000, 1)
  expect((p.x * (p.x - 2000) + p.y * (p.y - 600)) / 1000).toBeCloseTo(0, 1)
})

test('a line drawn parallel to a line the pointer rested on', async ({ page }) => {
  await startWith(page, { snapToGrid: false })
  await recordSaves(page)
  await openEditor(page)
  const slant = drawing({ slant: { id: 'slant', type: 'line', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 1000, y: -1000 } } })
  await choose(page, () => page.keyboard.press('Control+o'), 'slant.opencalque', slant)
  const at = await drawingOnScreen(page)
  const move = async (x: number, y: number) => {
    const [sx, sy] = at(x, y)
    await page.mouse.move(sx, sy, { steps: 3 })
  }

  await page.keyboard.press('l')
  // Resting on the slanted line, along it, then going away: it is kept.
  await move(400, -400)
  await page.waitForTimeout(400)
  await move(420, -420)
  await move(100, -600)
  await page.mouse.click(...at(100, -600))
  // Near the line through the start going the same way: held on it.
  await move(405, -895)
  await canvas(page).screenshot({ path: test.info().outputPath('parallel.png') })
  await page.mouse.click(...at(405, -895))
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = Object.values(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes) as any[]
  const drawn = nodes.find((n) => n.type === 'line' && n.id !== 'slant')
  // Where it was clicked, the grid being off.
  expect(Math.hypot(drawn.a.x - 100, drawn.a.y + 600)).toBeLessThan(5)
  expect(drawn.b.x - drawn.a.x).toBeCloseTo(drawn.a.y - drawn.b.y, 0)
  expect(drawn.b.x).toBeGreaterThan(350)
})

test('snapping, to the grid and each kind of object snap, is switched on and off from View › Snapping and the magnet of the view bar', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const prefs = () => page.evaluate(() => JSON.parse(localStorage.getItem('opencalque.prefs') ?? '{}'))

  // View › Snapping › Crossings: off, the submenu staying open to switch off another.
  await page.locator('.menubar-item', { hasText: /^View$/ }).click()
  await page.getByRole('menuitem', { name: 'Snapping' }).hover()
  const crossings = page.getByRole('menuitemcheckbox', { name: 'Crossings' })
  await expect(crossings).toHaveAttribute('aria-checked', 'true')
  await crossings.click()
  await expect(crossings).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('menuitemcheckbox', { name: 'Snap to grid' })).toHaveAttribute('aria-checked', 'true')
  await page.screenshot({ path: test.info().outputPath('menu.png') })
  await expect.poll(async () => (await prefs()).snapsOff).toEqual(['crossing'])
  await page.keyboard.press('Escape')

  // The magnet of the view bar opens the same list under the pointer: it shows Crossings off, switches it back on, and the grid off.
  await page.locator('.view-handle').hover()
  const magnet = page.locator('.view-more').getByRole('button', { name: 'Snapping' })
  await expect(magnet).toHaveAttribute('aria-pressed', 'true')
  await magnet.hover()
  const list = page.locator('.view-snaps-list')
  await expect(list).toBeVisible()
  // No higher than the bar, and clear of the tool bar.
  const box = (await list.boundingBox())!
  const bar = (await page.locator('.view-bar').boundingBox())!
  const tools = (await page.locator('.toolbar').boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(bar.y - 1)
  expect(box.x + box.width <= tools.x || box.x >= tools.x + tools.width || box.y + box.height <= tools.y).toBe(true)
  const listed = list.getByRole('menuitemcheckbox', { name: 'Crossings' })
  await expect(listed).toHaveAttribute('aria-checked', 'false')
  await listed.click()
  await expect(listed).toHaveAttribute('aria-checked', 'true')
  await list.getByRole('menuitemcheckbox', { name: 'Snap to grid' }).click()
  await page.screenshot({ path: test.info().outputPath('view-bar.png') })
  await expect.poll(prefs).toMatchObject({ snapToGrid: false })
  // Stored as nothing, the default.
  expect((await prefs()).snapsOff).toBeUndefined()
  // Nothing snapping at all: the magnet goes out.
  await list.getByRole('menuitemcheckbox', { name: 'Snap to objects' }).click()
  await expect(magnet).toHaveAttribute('aria-pressed', 'false')
  // Ortho is the last of the list: on, it lights the magnet again, snapping still off, as it holds the pointer too.
  const ortho = list.getByRole('menuitemcheckbox', { name: 'Ortho' })
  await expect(ortho).toHaveAttribute('aria-checked', 'false')
  await ortho.click()
  await expect(ortho).toHaveAttribute('aria-checked', 'true')
  await expect(magnet).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(prefs).toMatchObject({ ortho: true, snapToGrid: false, snapToObjects: false })
  await page.screenshot({ path: test.info().outputPath('ortho.png') })
  // Nor is it a button of the view bar any more.
  await expect(page.locator('.view-more').getByRole('button', { name: /^Ortho/ })).toHaveCount(0)
})

test('what is dragged past a line it would line up with goes on while the pointer moves, and settles on the line once it stops', async ({ page }) => {
  await startWith(page, { snapToGrid: false })
  await recordSaves(page)
  await openEditor(page)
  // Two boxes in no row together: the first lines up with the second only by its sides and middle.
  const boxes = drawing({
    a: { id: 'a', type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'a1', x: 0, y: 2000, width: 1000, height: 500 },
    b: { id: 'b', type: 'rect', parent: 'page_1', layer: 'layer_1', order: 'a2', x: 3000, y: 0, width: 1000, height: 500 },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', boxes)
  const at = await drawingOnScreen(page)
  const perPixel = 1000 / (at(1000, 0)[0] - at(0, 0)[0])
  let saves = 0
  const a = async () => {
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(++saves)
    return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1))).nodes.a as { x: number }
  }
  /** Drags the first box by the middle of its top until its left side is 4 pixels past x = 3000, waiting `ms` there before letting go. */
  const drag = async (ms: number) => {
    const [x, y] = at(500, 2000)
    await page.mouse.move(x, y)
    await page.mouse.down()
    const [tx, ty] = at(3500, 2000)
    await page.mouse.move(tx + 4, ty, { steps: 12 })
    if (ms) await page.waitForTimeout(ms)
    await page.mouse.up()
  }
  // Let go while still moving right: the line at 3000, behind, does not pull it back.
  await drag(0)
  const passed = (await a()).x
  expect(passed).toBeGreaterThan(3000 + 2 * perPixel)
  // Back where it was, then the same, but stopped a moment before letting go: it settles on the line.
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Escape')
  await drag(300)
  expect((await a()).x).toBeCloseTo(3000, 3)
})
