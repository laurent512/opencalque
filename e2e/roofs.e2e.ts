import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/** Roofs: one put over the selected walls from the right-click menu, drawn over the plan without hiding it. */

failOnErrors()

/** Door, Window, Roof or Stair chosen from the arrow of their button in the toolbar (the owner's choice: one button for the four). */
async function placer(page: Page, name: 'Door' | 'Window' | 'Roof' | 'Stair') {
  await page.locator('.toolbar').getByRole('button', { name: 'Door, Window, Roof, Stair' }).click()
  await page.locator('.tool-menu').getByRole('menuitem', { name: new RegExp(`^${name}`) }).click()
}

/** The drawing as it was saved last. */
async function saved(page: Page) {
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBeGreaterThan(0)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
}

const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, name: 'Wall', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2700 })

test('a roof goes over the selected walls from the right-click menu, and leaves what is under it to be picked', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    n: wall('n', 'a1', [0, 0], [8000, 0]),
    e: wall('e', 'a2', [8000, 0], [8000, 5000]),
    s: wall('s', 'a3', [8000, 5000], [0, 5000]),
    w: wall('w', 'a4', [0, 5000], [0, 0]),
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(4)
  await objectRows(page).first().click()
  await objectRows(page).last().click({ modifiers: ['Shift'] })
  await objectRows(page).first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Roof over the walls' }).click()
  // The roof is selected, its shape and overhang in its properties.
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Roof/)
  await canvas(page).screenshot({ path: test.info().outputPath('roof.png') })
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes
  const roof = Object.values(nodes).find((node: any) => node.kind === 'arch.roof') as any
  expect(roof).toMatchObject({ type: 'parametric', x: -100, y: -100, z: 2700, props: { width: 8200, depth: 5200, overhang: 500 } })
  // Once let go, a click on a wall inside its eaves, away from its ridge, takes the wall, not the roof over it.
  const at = await drawingOnScreen(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveCount(0)
  const [x, y] = at(8000, 1200)
  await page.mouse.click(x, y)
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Wall/)
})

test('a roof from the Window list fits itself over the building under the pointer, put down once and selected; so is a roof opening', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    n: wall('n', 'a1', [0, 0], [8000, 0]),
    e: wall('e', 'a2', [8000, 0], [8000, 5000]),
    s: wall('s', 'a3', [8000, 5000], [0, 5000]),
    w: wall('w', 'a4', [0, 5000], [0, 0]),
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(4)
  const at = await drawingOnScreen(page)
  // The Roof button, a roof in its first mode.
  await placer(page, 'Roof')
  const [x, y] = at(3000, 2500)
  await page.mouse.move(x - 20, y)
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
  // Back to the pointer, the roof selected: a second click selects, it puts no other roof down.
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Roof/)
  const [x2, y2] = at(1500, 1500)
  await page.mouse.click(x2, y2)
  // An opening in a roof is its other mode, in the bar above the tools.
  await placer(page, 'Roof')
  await page.locator('.quickbar').getByRole('radio', { name: /^Roof opening/ }).click()
  const [a, b] = [at(5000, 1000), at(7000, 3000)]
  await page.mouse.click(a[0], a[1])
  await page.mouse.click(b[0], b[1])
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Roof opening/)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = Object.values(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes) as any[]
  const roofs = nodes.filter((node) => node.kind === 'arch.roof')
  expect(roofs).toHaveLength(1)
  expect(roofs[0]).toMatchObject({ x: -100, y: -100, z: 2700, props: { width: 8200, depth: 5200 } })
  expect(nodes.filter((node) => node.kind === 'arch.roofopening')).toHaveLength(1)
})

test('Window and Roof, under the arrow of Door, place a window in a wall or in a roof, and a roof or an opening in one, each in the mode chosen in the bar above the tools', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const toolbar = page.locator('.toolbar')
  const modes = page.locator('.quickbar')
  const shown = (name: string) => toolbar.getByRole('button', { name: new RegExp(`^${name}( \\(|$)`) })
  const chosen = (name: string | RegExp) => expect(modes.getByRole('radio', { name, exact: typeof name === 'string' })).toHaveAttribute('aria-checked', 'true')
  // One button for the four, the door shown at first; Window and Roof have none of their own.
  await expect(shown('Door')).toBeVisible()
  await expect(shown('Window')).toHaveCount(0)
  // A window in a wall at first; in a roof, the button, now Window's, stays lit.
  await placer(page, 'Window')
  await chosen('Window')
  await modes.getByRole('radio', { name: 'Roof window' }).click()
  await chosen('Roof window')
  await expect(shown('Window')).toHaveClass(/active/)
  // Roof: a roof, or an opening in one.
  await placer(page, 'Roof')
  await chosen('Roof')
  await expect(shown('Window')).toHaveCount(0)
  await modes.getByRole('radio', { name: /^Roof opening/ }).click()
  await chosen(/^Roof opening/)
  await expect(shown('Roof')).toHaveClass(/active/)
  // Each takes up the mode it was last used in, and the button shows the one used last.
  await placer(page, 'Window')
  await chosen('Roof window')
  await placer(page, 'Roof')
  await chosen(/^Roof opening/)
  await page.keyboard.press('Escape')
  await expect(shown('Roof')).not.toHaveClass(/active/)
  await shown('Roof').click()
  await chosen(/^Roof opening/)
})

test('Stair, under the arrow of Door, places a stair of the shape chosen in the bar above the tools, its width, turn and way set there', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const modes = page.locator('.quickbar')
  const chosen = (name: string) => expect(modes.getByRole('radio', { name, exact: true })).toHaveAttribute('aria-checked', 'true')
  // Straight at first; it does not turn, and the place of the turn is kept unseen.
  await placer(page, 'Stair')
  await chosen('Stair, straight')
  await expect(modes.getByRole('radiogroup', { name: 'Turn' })).toBeHidden()
  // An L, a metre wide, turning left, going down: its settings under its shape.
  await modes.getByRole('radio', { name: 'Stair, L-shaped', exact: true }).click()
  await chosen('Stair, L-shaped')
  await modes.getByRole('radio', { name: 'Goes: Down' }).click()
  await modes.getByRole('radio', { name: 'Turn: Left' }).click()
  const width = modes.locator('.quick-field', { hasText: 'Width' }).locator('input')
  await width.fill('1000')
  await width.press('Enter')
  const box = (await canvas(page).boundingBox())!
  await page.mouse.move(box.x + 500, box.y + 400, { steps: 4 })
  await page.mouse.click(box.x + 500, box.y + 400)
  // A U keeps the way it goes; a spiral is set by its radius and whether it turns clockwise.
  await modes.getByRole('radio', { name: 'Stair, U-shaped', exact: true }).click()
  await expect(modes.getByRole('radio', { name: 'Goes: Down' })).toHaveAttribute('aria-checked', 'true')
  await modes.getByRole('radio', { name: 'Stair, spiral', exact: true }).click()
  await expect(modes.locator('.quick-field', { hasText: 'Radius' })).toBeVisible()
  // Clockwise, said as a turn to the right, as one climbs.
  await expect(modes.getByRole('radio', { name: 'Turn: Right' })).toHaveAttribute('aria-checked', 'true')
  const doc = await saved(page)
  const stairs = Object.values<any>(doc.nodes).filter((node) => node.type === 'parametric' && node.kind.startsWith('arch.stair'))
  expect(stairs).toHaveLength(1)
  expect(stairs[0]).toMatchObject({ kind: 'arch.stair.l', props: { goes: 'Down', turn: 'Left', width: 1000 } })
})
