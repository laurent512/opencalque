import { expect, test, type Page } from '@playwright/test'
import { choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

/*
 * A plan view (ARCHITECTURE §10, "Views: one way to work in them", step 3): part of the plan drawn
 * again elsewhere, larger or smaller. Made by dragging round part of the plan; outside, it is a
 * picture, selected and moved; a double-click goes into it, onto the plan itself, framed on its
 * area, where what it shows is edited; Esc comes back out to where it was gone into from.
 */
failOnErrors()

const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2500 })
const room = {
  w1: wall('w1', 'a0', [0, 0], [4000, 0]),
  w2: wall('w2', 'a1', [4000, 0], [4000, 3000]),
  w3: wall('w3', 'a2', [4000, 3000], [0, 3000]),
  w4: wall('w4', 'a3', [0, 3000], [0, 0]),
  u: { id: 'u', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a4', kind: 'arch.baseunit', props: {}, x: 1500, y: 100 },
}

const properties = (page: Page) => page.locator('[data-panel="properties"]')
const saved = async (page: Page) => {
  await page.keyboard.press('Control+s')
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
}

test('is made by dragging round part of the plan, and put beside it, selected', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', drawing(room, { version: 16 }))
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(500)
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Plan view')
  await page.keyboard.press('Enter')
  const at = await drawingOnScreen(page)
  await page.mouse.click(...at(-500, -500))
  await page.mouse.click(...at(2000, 1500))
  await expect(page.locator('.view-label.active', { hasText: 'Plan view 1' })).toHaveCount(1)
  const doc = await saved(page)
  const view = Object.values(doc.nodes as Record<string, any>).find((node) => node.type === 'planview')
  expect(view.area).toEqual({ x: -500, y: -500, width: 2500, height: 2000 })
  expect(view.x).toBeGreaterThan(2000)
  expect(doc.version).toBe(16)
})

test('is gone into by a double-click, onto the plan framed on its area, and come out of by Esc', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const plan = drawing({ ...room, pv: { id: 'pv', type: 'planview', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 1500 }, x: 6000, y: 0, scale: 2 } }, { version: 16 })
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(500)
  let at = await drawingOnScreen(page)
  // Outside, a click selects it, wherever in its frame.
  await page.mouse.click(...at(6000 + 2 * 2800, 2 * 1100))
  await expect(page.locator('.view-label.active', { hasText: 'Kitchen' })).toHaveCount(1)
  // A double-click on the base unit as the view draws it: into the view, the unit selected on the plan.
  const unit: [number, number] = [6000 + 2 * (1500 + 500 + 300), 2 * (100 + 500 + 250)]
  const clicked = at(...unit)
  await page.mouse.dblclick(...clicked)
  await expect(page.locator('.plan-inside')).toHaveCount(1)
  await expect(page.locator('.plan-veil')).toHaveCount(1)
  await expect(page.locator('.plan-inside .view-frame-name')).toHaveText('Kitchen')
  await expect(properties(page).getByRole('textbox', { name: 'Name' })).toHaveAttribute('placeholder', 'Base unit')
  // Where the view drew the unit, the plan now shows it: the area is where the view was on screen.
  at = await drawingOnScreen(page)
  const [ux, uy] = at(1500 + 300, 100 + 250)
  expect(Math.abs(ux - clicked[0])).toBeLessThan(2)
  expect(Math.abs(uy - clicked[1])).toBeLessThan(2)
  const frame = await page.locator('.plan-inside').boundingBox()
  const [fx, fy] = at(-500, -500)
  expect(Math.abs(frame!.x - fx)).toBeLessThan(2)
  expect(Math.abs(frame!.y - fy)).toBeLessThan(2)
  expect(ux).toBeGreaterThan(frame!.x)
  expect(uy).toBeGreaterThan(frame!.y)
  // Moved there, it is moved on the plan, and the view shows it moved.
  await page.mouse.move(ux, uy)
  await page.mouse.down()
  await page.mouse.move(ux + 40, uy, { steps: 5 })
  await page.mouse.up()
  const moved = (await saved(page)).nodes.u.x
  expect(moved).toBeGreaterThan(1500)
  // Esc lets go of the unit, then comes back out, the view selected where it was.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('.plan-inside')).toHaveCount(0)
  await expect(page.locator('.view-label.active', { hasText: 'Kitchen' })).toHaveCount(1)
})

test('selected, is gone into by a click, what was clicked selected on the plan', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const plan = drawing({ ...room, pv: { id: 'pv', type: 'planview', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 1500 }, x: 6000, y: 0, scale: 2 } }, { version: 16 })
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(500)
  const at = await drawingOnScreen(page)
  const unit = at(6000 + 2 * (1500 + 500 + 300), 2 * (100 + 500 + 250))
  // The first click selects it, the second goes into it, the unit picked there.
  await page.mouse.click(...unit)
  await expect(page.locator('.view-label.active', { hasText: 'Kitchen' })).toHaveCount(1)
  await expect(page.locator('.plan-inside')).toHaveCount(0)
  await page.mouse.click(...unit)
  await expect(page.locator('.plan-inside')).toHaveCount(1)
  await expect(properties(page).getByRole('textbox', { name: 'Name' })).toHaveAttribute('placeholder', 'Base unit')
  // A drag of it selected still moves it, and does not go in.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('.plan-inside')).toHaveCount(0)
  await page.mouse.move(...unit)
  await page.mouse.down()
  await page.mouse.move(unit[0] + 40, unit[1], { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('.plan-inside')).toHaveCount(0)
  expect((await saved(page)).nodes.pv.x).toBeGreaterThan(6000)
})

test('shows more or less of the plan when a side of its area is dragged inside it, what it shows staying put', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const plan = drawing({ ...room, pv: { id: 'pv', type: 'planview', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 1500 }, x: 6000, y: 0, scale: 2 } }, { version: 16 })
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(500)
  const at = await drawingOnScreen(page)
  await page.mouse.dblclick(...at(6000 + 2 * 2800, 2 * 1100))
  await expect(page.locator('.plan-inside')).toHaveCount(1)
  const west = page.locator('.plan-inside .view-frame-grip.w')
  const box = (await west.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  const view = (await saved(page)).nodes.pv
  expect(view.area.x).toBeGreaterThan(-500)
  expect(view.area.width).toBeLessThan(3000)
  expect(view.area.x + view.area.width).toBe(2500)
  // Its left side moved in by as much as its area did, twice as far as it is twice as large.
  expect(view.x).toBe(6000 + (view.area.x + 500) * 2)
})

test('holds notes of its own, written inside it, which the plan does not show', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const plan = drawing({ ...room, pv: { id: 'pv', type: 'planview', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 1500 }, x: 6000, y: 0, scale: 2 } }, { version: 16 })
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(500)
  let at = await drawingOnScreen(page)
  await page.mouse.dblclick(...at(6000 + 2 * 2800, 2 * 1100))
  await expect(page.locator('.plan-inside')).toHaveCount(1)
  at = await drawingOnScreen(page)
  await page.keyboard.press('t')
  await page.mouse.click(...at(2000, 600))
  await page.keyboard.type('Sink')
  await page.keyboard.press('Escape')
  const doc = await saved(page)
  const note = Object.values(doc.nodes as Record<string, any>).find((node) => node.type === 'text')
  expect(note.parent).toBe('pv')
  expect(Math.abs(note.x - 2000)).toBeLessThan(50)
  // Picked again over the plan, as the view's.
  await page.keyboard.press('v')
  await page.keyboard.press('Escape')
  await page.mouse.click(...at(note.x + 50, note.y - 30))
  await expect(page.getByRole('textbox', { name: 'Name' }).first()).toHaveAttribute('placeholder', /Sink|Text/)
})

test('goes in a mosaic when dragged onto it by its name', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const plan = drawing(
    {
      ...room,
      m: { id: 'm', type: 'mosaic', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Views', x: 6000, y: 0, width: 8000, height: 3000, columns: 2, gap: 200 },
      pv: { id: 'pv', type: 'planview', parent: 'page_1', layer: 'layer_1', order: 'a6', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 1500 }, x: 0, y: 4500 },
    },
    { version: 16 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
  const at = await drawingOnScreen(page)
  const name = page.locator('.view-label .view-frame-name', { hasText: 'Kitchen' })
  const from = (await name.boundingBox())!
  await page.mouse.move(from.x + 10, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(...at(7000, 1000), { steps: 4 })
  await page.mouse.move(...at(8000, 1500), { steps: 6 })
  await page.mouse.up()
  const view = (await saved(page)).nodes.pv
  expect(view.parent).toBe('m')
  expect(view.x).toBeGreaterThanOrEqual(6000)
  expect(view.x + view.area.width * (view.scale ?? 1)).toBeLessThanOrEqual(9900 + 1)
  // In the mosaic, its cell sizes it: no corners to drag.
  await expect(page.locator('.view-label .view-frame-grip')).toHaveCount(0)
})

test('shows another part of the plan when the outline of its area is dragged on the plan, and more or less of it by its corners and sides', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const plan = drawing({ ...room, pv: { id: 'pv', type: 'planview', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 1500 }, x: 6000, y: 0, scale: 2 } }, { version: 16 })
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(500)
  const at = await drawingOnScreen(page)
  // Its outline on the plan, taken and dragged: the area moves, the view stays where it is drawn.
  await page.mouse.move(...at(1000, -500))
  await page.mouse.down()
  await page.mouse.move(...at(1250, -250), { steps: 4 })
  await page.mouse.move(...at(1500, 0), { steps: 4 })
  await page.mouse.up()
  await expect(page.locator('.view-label.active', { hasText: 'Kitchen' })).toHaveCount(1)
  let view = (await saved(page)).nodes.pv
  expect(view.area).toEqual({ x: 0, y: 0, width: 3000, height: 1500 })
  expect([view.x, view.y]).toEqual([6000, 0])
  // Its bottom right corner, selected: larger both ways, the view where it was.
  await page.mouse.move(...at(3000, 1500))
  await page.mouse.down()
  await page.mouse.move(...at(3250, 1750), { steps: 4 })
  await page.mouse.move(...at(3500, 2000), { steps: 4 })
  await page.mouse.up()
  view = (await saved(page)).nodes.pv
  expect(view.area).toEqual({ x: 0, y: 0, width: 3500, height: 2000 })
  expect([view.x, view.y]).toEqual([6000, 0])
  // Its left side: more of the plan on the left, what it showed staying where it was drawn.
  await page.mouse.move(...at(0, 1000))
  await page.mouse.down()
  await page.mouse.move(...at(-250, 1000), { steps: 4 })
  await page.mouse.move(...at(-500, 1000), { steps: 4 })
  await page.mouse.up()
  view = (await saved(page)).nodes.pv
  expect(view.area).toEqual({ x: -500, y: 0, width: 4000, height: 2000 })
  expect([view.x, view.y]).toEqual([5000, 0])
})

test('goes on a sheet by Send to page, still showing its plan, which outlines its area', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  const plan = drawing(
    {
      ...room,
      pv: { id: 'pv', type: 'planview', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 1500 }, x: 6000, y: 0, scale: 2 },
      sheet: { id: 'sheet', type: 'page', parent: null, order: 'a1', name: 'Sheet' },
    },
    { version: 16 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
  await page.locator('.view-label .view-frame-name', { hasText: 'Kitchen' }).click({ button: 'right' })
  await page.locator('.context-menu').getByRole('menuitem', { name: 'Send to page…' }).click()
  const window = page.getByRole('dialog', { name: 'Send to page' })
  await expect(window.getByLabel('Send to', { exact: true })).toHaveText('Sheet')
  await expect(window.getByRole('checkbox', { name: 'Keep the original' })).not.toBeChecked()
  await window.getByRole('button', { name: 'Send', exact: true }).click()
  // On the sheet, with it selected: it still shows the plan of Page 1, its area and place kept.
  await expect(page.locator('.view-label.active', { hasText: 'Kitchen' })).toHaveCount(1)
  await expect(properties(page).locator('.field', { has: page.locator('span:text-is("Plan on page")') })).toContainText('Page 1')
  expect((await saved(page)).nodes.pv).toMatchObject({ parent: 'sheet', page: 'page_1', x: 6000, y: 0, area: { x: -500, y: -500, width: 3000, height: 1500 } })
})

test('in a plan view gone into, Esc from a field of Properties lets go of the selection, then comes out', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const plan = drawing({ ...room, pv: { id: 'pv', type: 'planview', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 1500 }, x: 6000, y: 0, scale: 2 } }, { version: 16 })
  await choose(page, () => page.keyboard.press('Control+o'), 'v.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(500)
  const at = await drawingOnScreen(page)
  await page.mouse.dblclick(...at(6000 + 2 * (1500 + 500 + 300), 2 * (100 + 500 + 250)))
  await expect(page.locator('.plan-inside')).toHaveCount(1)
  // The unit moved by typing its X, the field left by Tab: the focus is in the next field.
  const x = properties(page).getByRole('textbox', { name: 'X' }).first()
  await x.fill('1600')
  await page.keyboard.press('Tab')
  await expect(page.locator('input:focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('input:focus')).toHaveCount(0)
  await expect(properties(page).getByRole('textbox', { name: 'X' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.plan-inside')).toHaveCount(0)
})
