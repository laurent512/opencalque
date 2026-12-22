import { expect, test, type Locator, type Page } from '@playwright/test'
import { building } from './build'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, recordSaves, startWith } from './support'

/*
 * Levels (#99): the storeys of a building on one page, listed under it in the Pages panel and gone
 * to as pages are. The first made on a page takes what it holds as Level 0; the next stands on it,
 * as high, with copies of its walls, and the level below drawn faint under it. The page is a folder
 * of its levels; the 2D / 3D switch shows the plan in 3D, with the levels under it, spread apart or
 * not, walked through (#92), and kept as a viewpoint on the plan to print. The button beside the
 * switch says what else is seen, as rules that follow the level shown: navigation, kept with the
 * page, never a step of undo.
 */
failOnErrors()

// The 3D draws at twice the device scale when still. Keep the CSS layout and draw the still view
// at CSS resolution, reducing the work of CI's software renderer.
test.use({ deviceScaleFactor: 0.5 })

const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2700 })
const plan = drawing({
  w1: wall('w1', 'a0', [0, 0], [4000, 0]),
  w2: wall('w2', 'a1', [4000, 0], [4000, 3000]),
  w3: wall('w3', 'a2', [4000, 3000], [0, 3000]),
  w4: wall('w4', 'a3', [0, 3000], [0, 0]),
})

const pages = (page: Page) => page.locator('[data-panel="pages"]')
const levelRows = (page: Page) => pages(page).locator('.row.page-level')
/** A level just added has its name open to type (as a page has): kept as it is. */
const keepName = async (page: Page) => {
  await expect(pages(page).locator('.inline-input')).toBeFocused()
  await page.keyboard.press('Enter')
}
/** Picks `item` in the "···" menu of the row of the Pages panel named `name`. */
const rowMenu = async (page: Page, name: string, item: string) => {
  const exactly = new RegExp(`^${name.replace(/[()]/g, '\\$&')}$`)
  const row = pages(page).locator('.row').filter({ has: page.locator('.editable', { hasText: exactly }) })
  await row.hover()
  await row.getByRole('button', { name: /actions$/ }).click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}
/** The row of the level `name` in a list of levels (2D or 3D settings). */
const levelIn = (list: Locator, name: string) => list.locator('.faint-level').filter({ has: list.page().locator('.faint-name', { hasText: new RegExp(`^${name}$`) }) })
/** Whether the level `name` is drawn faint on the plan, from its Yes / No. */
const shownOf = (list: Locator, name: string, yes: boolean) => levelIn(list, name).getByRole('radio', { name: yes ? 'Yes' : 'No' })
/** How the 3D shows the level `name`: not at all, seen through or solid. */
const how3d = (list: Locator, name: string, how: 'No' | 'See-through' | 'Opaque') => levelIn(list, name).getByRole('radio', { name: how, exact: true })
/** The opacity the levels drawn faint share (2D), or those seen through (3D). */
const faintOpacity = (list: Locator) => list.getByRole('textbox', { name: 'Opacity of the levels drawn faint' })
const throughOpacity = (list: Locator) => list.getByRole('textbox', { name: 'Opacity of the levels seen through' })
/** The other levels, beside the 2D or 3D settings, opened if they are not. */
const otherLevels = async (settings: Locator) => {
  const panel = settings.getByRole('group', { name: 'Visibility of other levels' })
  if (!(await panel.isVisible())) await settings.getByRole('button', { name: 'Visibility of other levels' }).click()
  await expect(panel).toBeVisible()
  return panel
}
/** What the 3D shows of the level shown, in its panel beside the settings, opened if it is not. */
const ownElements = async (settings: Locator) => {
  const panel = settings.getByRole('group', { name: 'Visibility of the current level' })
  if (!(await panel.isVisible())) await settings.getByRole('button', { name: 'Visibility of the current level' }).click()
  await expect(panel).toBeVisible()
  return panel.getByRole('group', { name: 'Elements shown' })
}
/** Types a percentage in an opacity and lets go of it, which sets it. */
const typeIn = async (field: Locator, percent: string) => {
  await field.fill(percent)
  await field.press('Enter')
}
const saved = async (page: Page) => {
  const count: number = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  // A drawing with a 3D view makes its picture before it is saved: seconds on CI, whose 3D is drawn without a graphics card.
  await expect.poll(() => page.evaluate(() => (window as any).saves.length), { timeout: 30_000 }).toBe(count + 1)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
}

test('a level is added on a page, its plan shown with the one below faint, and gone up and down', async ({ page }) => {
  // A long walk through levels, the 3D made, turned, walked and kept: some 20 s alone, past 30 with the other tests running, two minutes on CI, whose 3D is drawn without a graphics card.
  test.setTimeout(240_000)
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.locator('.rail-tab[title="Pages"]').click()
  await expect(levelRows(page)).toHaveCount(0)

  // The first level: what the page held is Level 0, and Level 1 stands on it, as high as its walls, shown.
  await expect(pages(page).locator('.row', { hasText: 'Page 1' }).getByRole('button', { name: 'Change its picture' }).locator('svg')).toHaveClass(/lucide-file/)
  await rowMenu(page, 'Page 1', 'Add levels')
  await keepName(page)
  await expect(levelRows(page)).toHaveText([/Level 1/, /Level 0/])
  // The page is now a building: its picture says so, and an arrow folds its levels under it.
  const pageRow1 = pages(page).locator('.row.page-row', { hasText: 'Page 1' })
  await expect(pageRow1.getByRole('button', { name: 'Change its picture' }).locator('svg')).toHaveClass(/lucide-building/)
  await pageRow1.getByRole('button', { name: 'Fold its levels' }).click()
  await expect(levelRows(page)).toHaveCount(0)
  await expect(pageRow1).toContainText('2 levels')
  await expect(pageRow1).toHaveClass(/selected/)
  await pageRow1.getByRole('button', { name: 'Show its levels' }).click()
  await expect(levelRows(page)).toHaveCount(2)
  const level = (name: string) => levelRows(page).filter({ hasText: name })
  await expect(level('Level 1')).toHaveClass(/selected/)
  // How high it stands is in Properties, not in the Pages panel, and nothing else of how it is seen.
  const properties = page.locator('[data-panel="properties"]')
  await expect(properties.locator('.section h3')).toHaveText(['Level'])
  await expect(properties.getByLabel('Total height')).toHaveText(/^2900\D/)
  await expect(properties.getByLabel('Ceiling height')).toHaveValue('2700')
  await expect(properties.getByLabel('Ceiling void')).toHaveValue('0')
  await expect(properties.getByLabel(/^Slab/)).toHaveValue('200')
  await expect(properties.getByText('Walls with no height of their own go up to the slab above.')).toBeVisible()
  await expect(level('Level 1').locator('input')).toHaveCount(0)
  await page.waitForTimeout(300)
  await pages(page).screenshot({ path: test.info().outputPath('pages-panel.png') })
  // Level 1 has the walls of Level 0, copied: all deleted, nothing of the floor below is picked on it, a box round it all selecting nothing.
  let doc = await saved(page)
  const copied = (id: string) => Object.values(doc.nodes as Record<string, any>).filter((node) => node.type === 'wall' && node.parent === id)
  const added = Object.values(doc.nodes as Record<string, any>).find((node) => node.type === 'level' && node.name === 'Level 1')
  expect(copied(added.id)).toHaveLength(4)
  await canvas(page).click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  const at = await drawingOnScreen(page)
  await page.mouse.move(...at(-1000, -1000))
  await page.mouse.down()
  await page.mouse.move(...at(5000, 4000), { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('[data-panel="properties"] .section h3')).toHaveText(['Level'])
  await page.waitForTimeout(300)
  await page.screenshot({ path: test.info().outputPath('level-1-over-level-0.png') })

  // A wall drawn there goes on Level 1, snapped to the corner of the floor below.
  await page.keyboard.press('w')
  await page.mouse.click(...at(20, 30))
  await page.mouse.click(...at(4000, 0))
  await page.keyboard.press('Escape')
  await page.keyboard.press('v')
  doc = await saved(page)
  const levels = Object.values(doc.nodes as Record<string, any>).filter((node) => node.type === 'level')
  const ground = levels.find((one) => one.name === 'Level 0')
  const upper = levels.find((one) => one.name === 'Level 1')
  expect([ground.height, upper.height]).toEqual([2700, 2700])
  expect([ground.slab, upper.slab]).toEqual([200, 200])
  expect(doc.version).toBe(18)
  expect(['w1', 'w2', 'w3', 'w4'].map((id) => doc.nodes[id].parent)).toEqual([ground.id, ground.id, ground.id, ground.id])
  const drawn = Object.values(doc.nodes as Record<string, any>).filter((node) => node.type === 'wall' && node.parent === upper.id)
  expect(drawn).toHaveLength(1)
  expect(drawn[0].a).toEqual({ x: 0, y: 0 })

  // The 2D settings, from Display options beside the 2D / 3D switch (no level switcher over the drawing: the
  // Pages panel and Page Up / Page Down go from level to level): what the plan shows, snapping, and
  // which levels are drawn faint, by a rule that follows the level shown, by default the one under
  // it. Taken away, it is not a step of undo, and is kept with the page when the drawing is saved.
  await canvas(page).click({ position: { x: 5, y: 5 } })
  await expect(page.locator('.level-switcher')).toHaveCount(0)
  const settings2d = page.getByRole('dialog', { name: '2D settings' })
  await page.locator('.view-choice').click()
  await expect(settings2d.getByRole('menuitemcheckbox', { name: /Show grid/ })).toHaveAttribute('aria-checked', 'true')
  await settings2d.getByRole('button', { name: 'Snapping' }).click()
  await expect(settings2d.getByRole('menuitemcheckbox', { name: 'Snap to grid' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('2d-settings.png') })
  // Which mode they set, in bold over them.
  await expect(settings2d.locator('.view-menu-heading')).toHaveText('2D settings')
  expect(await settings2d.locator('.view-menu-heading').evaluate((el) => Number(getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(600)
  // The levels drawn faint, beside it as snapping is: every level, the highest first, the one shown
  // said so, each shown or not; how opaque, one for all of them, under the list.
  const faintPanel = settings2d.getByRole('group', { name: 'Visibility of other levels' })
  const openFaint = async () => {
    if (!(await settings2d.isVisible())) await page.locator('.view-choice').click()
    await settings2d.getByRole('button', { name: 'Visibility of other levels' }).click()
    await expect(faintPanel).toBeVisible()
  }
  await openFaint()
  await expect(faintPanel.locator('.faint-level .faint-name')).toHaveText(['Level 1', 'Level 0'])
  await expect(faintPanel.locator('.faint-level.shown')).toContainText('Level 1')
  // Each row only whether it is drawn; how faint, one for all of them, under the list.
  await expect(shownOf(faintPanel, 'Level 0', true)).toHaveAttribute('aria-checked', 'true')
  await expect(levelIn(faintPanel, 'Level 1').getByRole('radio')).toHaveCount(0)
  await expect(faintOpacity(faintPanel)).toHaveValue('30')
  await page.screenshot({ path: test.info().outputPath('faint-levels.png') })
  await shownOf(faintPanel, 'Level 0', false).click()
  // None drawn faint: greyed, still there, for all of them.
  await expect(faintOpacity(faintPanel)).toBeDisabled()
  doc = await saved(page)
  expect(doc.nodes.page_1.faint).toEqual({ below: [] })
  await shownOf(faintPanel, 'Level 0', true).click()
  await typeIn(faintOpacity(faintPanel), '50')
  // Counted from the level shown: on Level 0, the level over it is drawn by the rule for those above.
  await page.keyboard.press('Escape')
  await page.keyboard.press('PageDown')
  await expect(level('Level 0')).toHaveClass(/selected/)
  await openFaint()
  await expect(shownOf(faintPanel, 'Level 1', false)).toHaveAttribute('aria-checked', 'true')
  await shownOf(faintPanel, 'Level 1', true).click()
  await expect(faintOpacity(faintPanel)).toHaveValue('30')
  // Snapping says whether the levels drawn faint are held to, as what is on the level shown.
  await settings2d.getByRole('button', { name: 'Snapping' }).hover()
  const toLevels = settings2d.getByRole('menuitemcheckbox', { name: 'Other levels drawn faint' })
  await expect(toLevels).toHaveAttribute('aria-checked', 'true')
  await toLevels.click()
  await expect(toLevels).toHaveAttribute('aria-checked', 'false')
  await toLevels.click()
  await openFaint()
  doc = await saved(page)
  expect(doc.nodes.page_1.faint).toEqual({ below: [0.5], above: [0.3] })
  // Taken away again: the level over it not drawn.
  await shownOf(faintPanel, 'Level 1', false).click()
  await expect(shownOf(faintPanel, 'Level 1', false)).toHaveAttribute('aria-checked', 'true')
  // Back as they were: nothing kept on the page.
  await page.keyboard.press('Escape')
  await page.keyboard.press('PageUp')
  await openFaint()
  await expect(shownOf(faintPanel, 'Level 0', true)).toHaveAttribute('aria-checked', 'true')
  await typeIn(faintOpacity(faintPanel), '30')
  doc = await saved(page)
  expect(doc.nodes.page_1.faint).toBeUndefined()
  await page.keyboard.press('Escape')
  await expect(settings2d).toBeHidden()

  // Page Down and Page Up go from one to the other.
  await canvas(page).click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('PageDown')
  await expect(level('Level 0')).toHaveClass(/selected/)
  await page.keyboard.press('PageUp')
  await expect(level('Level 1')).toHaveClass(/selected/)

  // The page is a folder of its levels: a click on it shows the lowest, never a view of its own.
  const pageRow = pages(page).locator('.row').filter({ hasText: 'Page 1' }).first()
  await pageRow.click()
  await expect(level('Level 0')).toHaveClass(/selected/)
  // The switch at the top right shows the plan in 3D, in place of the plan: the drawing tools put
  // away, the bar of what a drag does at its foot.
  const switch3d = page.locator('.mode-switch')
  // The first time, it is made behind a loader, which says how far it has got, then shown whole.
  await page.evaluate(() => {
    const w = window as any
    w.loaded = []
    new MutationObserver(() => {
      const bar = document.querySelector('.stage-loader:not(.compact)')
      const now = bar?.getAttribute('aria-valuenow')
      if (now && w.loaded.at(-1) !== Number(now)) w.loaded.push(Number(now))
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-valuenow'] })
  })
  await switch3d.getByRole('button', { name: '3D', exact: true }).click()
  const stage = page.locator('.stage-3d')
  await expect(stage).toBeVisible()
  await expect(stage.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
  await expect(stage.locator('canvas')).toBeVisible()
  const loaded: number[] = await page.evaluate(() => (window as any).loaded)
  expect(loaded.length).toBeGreaterThan(1)
  expect(loaded).toEqual([...loaded].sort((a, b) => a - b))
  await expect(switch3d.getByRole('button', { name: '3D', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // Its mark slides from 2D to 3D; the bar of the tools becomes the bar to move in 3D.
  await expect(switch3d).toHaveAttribute('data-mark', 'slides')
  await expect(page.locator('.toolbar')).toHaveCount(0)
  await expect(page.locator('.bar-morph')).toHaveCount(0)
  const nav = stage.getByRole('toolbar', { name: 'Moving in the view' })
  await expect(nav.locator('[aria-pressed]:not(.view-stickman)')).toHaveCount(2)
  await expect(nav.getByRole('button', { name: 'Walk: click, then click on a floor, or drag onto one; double-click to walk from here' })).toBeVisible()
  await expect.poll(() => inked(page, '.stage-3d canvas'), { timeout: 15000 }).toBeGreaterThan(200)
  await page.waitForTimeout(1000)
  await page.screenshot({ path: test.info().outputPath('3d-stacked.png') })
  // Properties, nothing selected, has the level alone. The 3D settings, from the button beside the
  // switch: what it shows of the level shown, its ceilings and roofs and its plan among the rest; the
  // other levels beside, as on the plan: by default none, the level shown alone, open above; each not
  // shown, seen through or opaque, with what they show; then the levels spread apart.
  await expect(properties.locator('.section h3')).toHaveText(['Level'])
  const settings3d = page.getByRole('dialog', { name: '3D settings' })
  await page.locator('.view-choice').click()
  let others = await otherLevels(settings3d)
  await expect(how3d(others, 'Level 1', 'No')).toHaveAttribute('aria-checked', 'true')
  // Under Levels shown, all of them at once: solid, then none.
  await expect(others.locator('.level-shown-head .faint-part')).toHaveText('Levels shown')
  await others.getByRole('button', { name: 'Show all' }).click()
  await expect(how3d(others, 'Level 1', 'Opaque')).toHaveAttribute('aria-checked', 'true')
  // Clicked again, nothing to do: it stays so.
  await others.getByRole('button', { name: 'Show all' }).click()
  await expect(how3d(others, 'Level 1', 'Opaque')).toHaveAttribute('aria-checked', 'true')
  await others.getByRole('button', { name: 'Hide all' }).click()
  await expect(how3d(others, 'Level 1', 'No')).toHaveAttribute('aria-checked', 'true')
  await page.screenshot({ path: test.info().outputPath('3d-settings.png') })
  await how3d(others, 'Level 1', 'Opaque').click()
  await expect(how3d(others, 'Level 1', 'Opaque')).toHaveAttribute('aria-checked', 'true')
  // Seen through: how much, one for all those seen through, greyed while none is.
  await expect(throughOpacity(others)).toBeDisabled()
  await how3d(others, 'Level 1', 'See-through').click()
  await expect(throughOpacity(others)).toBeEnabled()
  await expect(throughOpacity(others)).toHaveValue('50')
  // Their plans laid on their floors, theirs alone.
  await others.getByRole('menuitemcheckbox', { name: 'Plans on the floors' }).click()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: test.info().outputPath('3d-seen-through.png') })
  // The level shown closed by its ceilings, its plan on its floor: its own, in the window.
  const own3d = await ownElements(settings3d)
  await expect(own3d.getByRole('menuitemcheckbox', { name: 'Ceilings and roofs' })).toHaveAttribute('aria-checked', 'false')
  await own3d.getByRole('menuitemcheckbox', { name: 'Ceilings and roofs' }).click()
  await own3d.getByRole('menuitemcheckbox', { name: 'Plan on the floor' }).click()
  await expect(own3d.getByRole('menuitemcheckbox', { name: 'Plan on the floor' })).toHaveAttribute('aria-checked', 'true')
  const spread = settings3d.getByLabel('Gap between levels')
  await expect(spread).toHaveAttribute('aria-valuetext', 'As built')
  await spread.fill('3000')
  await expect(spread).not.toHaveAttribute('aria-valuetext', 'As built')
  // Let go of, so that Page Up goes up a level rather than moving the slider.
  await spread.blur()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: test.info().outputPath('3d-spread-plans.png') })
  // Kept with the page once saved, with the eye: navigation, not a step of undo.
  doc = await saved(page)
  const view3d = () => doc.nodes.page_1.view3d
  // The other levels written only where they are otherwise than the level shown: open above.
  expect([view3d().closed, view3d().below, view3d().above, view3d().plans, view3d().spread, view3d().others]).toEqual([true, undefined, [0.5], true, 3000, { closed: false }])
  expect(view3d().a).toBeDefined()
  // On Level 1, the same rule, counted from it: the level under it not shown, and brought in alone.
  await page.keyboard.press('PageUp')
  others = await otherLevels(settings3d)
  await expect(how3d(others, 'Level 0', 'No')).toHaveAttribute('aria-checked', 'true')
  await how3d(others, 'Level 0', 'Opaque').click()
  await expect(how3d(others, 'Level 0', 'Opaque')).toHaveAttribute('aria-checked', 'true')
  await how3d(others, 'Level 0', 'No').click()
  await expect(how3d(others, 'Level 0', 'No')).toHaveAttribute('aria-checked', 'true')
  // Back on Level 0, the level over it still seen through; made solid.
  await page.keyboard.press('PageDown')
  await expect(how3d(others, 'Level 1', 'See-through')).toHaveAttribute('aria-checked', 'true')
  await how3d(others, 'Level 1', 'Opaque').click()
  await expect(how3d(others, 'Level 1', 'Opaque')).toHaveAttribute('aria-checked', 'true')
  // The settings put away, a drag turns round what is in the middle of the view.
  await page.keyboard.press('Escape')
  await expect(settings3d).toBeHidden()
  const box = (await stage.locator('canvas').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5 + 120, box.y + box.height * 0.4, { steps: 2 })
  await page.mouse.up()
  const turned = view3d().a
  doc = await saved(page)
  expect(view3d().a).not.toEqual(turned)
  await page.screenshot({ path: test.info().outputPath('3d-turned.png') })
  // The middle button moves: the bar shows Move pressed while it is held, then the tool in use again.
  const turnTool = nav.getByRole('button', { name: 'Turn round what is in the middle (drag)' })
  const moveTool = nav.getByRole('button', { name: 'Move (drag, or drag with the middle button or Shift)' })
  await expect(turnTool).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4)
  await page.mouse.down({ button: 'middle' })
  await expect(moveTool).toHaveAttribute('aria-pressed', 'true')
  await expect(turnTool).toHaveAttribute('aria-pressed', 'false')
  await page.mouse.move(box.x + box.width * 0.5 + 60, box.y + box.height * 0.4 + 30, { steps: 2 })
  await page.mouse.up({ button: 'middle' })
  await expect(turnTool).toHaveAttribute('aria-pressed', 'true')
  // Zoom in comes nearer, See it all looks at it all again.
  const before = (await saved(page)).nodes.page_1.view3d.a
  await nav.getByRole('button', { name: 'Zoom in (wheel)' }).click()
  await nav.getByRole('button', { name: 'See it all' }).click()
  doc = await saved(page)
  expect(view3d().a).not.toEqual(before)
  // Kept as a view on the plan, to print: a viewpoint on Level 0 showing what the 3D shows, the
  // plan shown again with it selected, so that what happened is seen.
  await nav.getByRole('button', { name: 'Keep this view: a 3D view on the plan, to print' }).click()
  await expect(stage).toBeHidden()
  await expect(page.locator('.toolbar')).toBeVisible()
  await expect(page.locator('.view-frame.active')).toHaveCount(1)
  doc = await saved(page)
  const kept = Object.values(doc.nodes as Record<string, any>).find((node) => node.type === 'camera')
  // What the 3D showed is its two Visibility modifiers, the other levels by id: the level it stands on
  // closed with its plan laid, the other open above with its plan too, spread apart.
  expect([kept.parent, kept.modifiers]).toEqual([
    ground.id,
    [
      { type: 'level', params: { plans: true } },
      { type: 'levels', params: { levels: { [upper.id]: true }, ceilings: false, plans: true, spread: 3000 } },
    ],
  ])
  expect(kept.frame).toBeDefined()
  // In its Properties, among its modifiers, with the lines of the 3D settings: its own, printed with
  // it. Each folds under its name, one open at a time: the first, to begin with.
  const fold = (name: string) => properties.getByRole('button', { name, exact: true })
  const named = (name: string) => properties.locator('.modifier', { has: page.getByRole('button', { name, exact: true }) })
  const current = named('Visibility of the current level')
  const theirs = named('Visibility of other levels')
  await expect(fold('Visibility of the current level')).toHaveAttribute('aria-expanded', 'true')
  await expect(fold('Visibility of other levels')).toHaveAttribute('aria-expanded', 'false')
  const ownLines = current.getByRole('group', { name: 'Elements shown' })
  await expect(ownLines.getByRole('menuitemcheckbox', { name: 'Plan on the floor' })).toHaveAttribute('aria-checked', 'true')
  await expect(ownLines.getByRole('menuitemcheckbox', { name: 'Ceilings and roofs' })).toHaveAttribute('aria-checked', 'true')
  await fold('Visibility of other levels').click()
  await expect(fold('Visibility of other levels')).toHaveAttribute('aria-expanded', 'true')
  await expect(fold('Visibility of the current level')).toHaveAttribute('aria-expanded', 'false')
  await expect(how3d(theirs, 'Level 1', 'Opaque')).toHaveAttribute('aria-checked', 'true')
  await expect(levelIn(theirs, 'Level 0')).toContainText('Shown')
  await expect(theirs.getByRole('menuitemcheckbox', { name: 'Plans on the floors' })).toHaveAttribute('aria-checked', 'true')
  await expect(theirs.getByRole('menuitemcheckbox', { name: 'Ceilings and roofs' })).toHaveAttribute('aria-checked', 'false')
  // Its own plan taken away, the other levels keep theirs: each modifier alone.
  await fold('Visibility of the current level').click()
  await ownLines.getByRole('menuitemcheckbox', { name: 'Plan on the floor' }).click()
  doc = await saved(page)
  expect(doc.nodes[kept.id].modifiers).toEqual([
    { type: 'level', params: {} },
    { type: 'levels', params: { levels: { [upper.id]: true }, ceilings: false, plans: true, spread: 3000 } },
  ])
  // The level over it seen through, as in the 3D settings.
  await fold('Visibility of other levels').click()
  await how3d(theirs, 'Level 1', 'See-through').click()
  doc = await saved(page)
  expect(doc.nodes[kept.id].modifiers[1].params.levels).toEqual({ [upper.id]: 0.5 })
  // Its camera is left off the plan, its view being what is kept; the eye on its Camera row in
  // Structure shows it again, and hides it.
  expect(kept.mark).toBe(false)
  const rows = page.locator('[data-panel="objects"] .row')
  const keptRow = rows.filter({ hasText: /^3D view 1/ })
  if ((await keptRow.getByRole('button').first().getAttribute('title')) === 'Show what is inside') await keptRow.getByRole('button').first().click()
  await rows.filter({ hasText: /^Camera/ }).getByRole('button', { name: 'Show the camera on the plan' }).click()
  doc = await saved(page)
  expect(doc.nodes[kept.id].mark).toBeUndefined()
  await rows.filter({ hasText: /^Camera/ }).getByRole('button', { name: 'Hide the camera on the plan' }).click()
  doc = await saved(page)
  expect(doc.nodes[kept.id].mark).toBe(false)
  // F3 goes to the 3D and back to the plan; the 3D, kept hidden, is shown again at once, not made again.
  await page.keyboard.press('F3')
  await expect(stage).toBeVisible()
  expect(await stage.locator('.stage-loader:not(.compact)').count()).toBe(0)
  await expect(stage.locator('canvas')).toBeVisible()
  await page.keyboard.press('F3')
  await expect(stage).toBeHidden()
  await canvas(page).click({ position: { x: 5, y: 5 } })

  // Level 0 made taller; a level over the highest, Level 1, with its walls, as high as it.
  await properties.getByLabel('Ceiling height').fill('3000')
  await properties.getByLabel('Ceiling height').press('Enter')
  await rowMenu(page, 'Page 1', 'Add a level on top')
  await keepName(page)
  await expect(levelRows(page)).toHaveText([/Level 2/, /Level 1/, /Level 0/])
  doc = await saved(page)
  const top = Object.values(doc.nodes as Record<string, any>).find((node) => node.type === 'level' && node.name === 'Level 2')
  expect(doc.nodes[ground.id].height).toBe(3000)
  expect(top.height).toBe(2700)
  expect(Object.values(doc.nodes as Record<string, any>).filter((node) => node.type === 'wall' && node.parent === top.id)).toHaveLength(1)
  // No ground apart from the levels: a basement is a level added under the lowest, from the page's menu.
  await pages(page).locator('.row').filter({ hasText: 'Page 1' }).first().click()
  await rowMenu(page, 'Page 1', 'Add a level under')
  await keepName(page)
  await expect(levelRows(page)).toHaveText([/Level 2/, /Level 1/, /Level 0/, /Level -1/])
  await expect(level('Level -1')).toHaveClass(/selected/)
  await expect(properties.getByLabel('Total height')).toHaveText(/^3200\D/)
})

const upper = (id: string, order: string, a: [number, number], b: [number, number]) => ({ ...wall(id, order, a, b), parent: 'l1' })
const lower = (id: string, order: string, a: [number, number], b: [number, number]) => ({ ...wall(id, order, a, b), parent: 'l0' })
const house = (withView = false) => drawing(
  {
    l0: { id: 'l0', type: 'level', parent: 'page_1', order: 'a0', name: 'Level 0', height: 2700 },
    l1: { id: 'l1', type: 'level', parent: 'page_1', order: 'a1', name: 'Level 1', height: 2700 },
    g1: lower('g1', 'a0', [0, 0], [4000, 0]),
    g2: lower('g2', 'a1', [4000, 0], [4000, 3000]),
    g3: lower('g3', 'a2', [4000, 3000], [0, 3000]),
    g4: lower('g4', 'a3', [0, 3000], [0, 0]),
    u1: upper('u1', 'a0', [0, 0], [4000, 0]),
    u2: upper('u2', 'a1', [4000, 0], [4000, 3000]),
    u3: upper('u3', 'a2', [4000, 3000], [0, 3000]),
    u4: upper('u4', 'a3', [0, 3000], [0, 0]),
    // Outside, south of the house, looking at it, from the ground floor. Only the viewpoint tests
    // need this camera: every save otherwise has to keep its 3D picture too.
    ...(withView ? { c: { id: 'c', type: 'camera', parent: 'l0', layer: 'layer_1', order: 'a4', name: 'Viewpoint 1', a: { x: 2000, y: 20000 }, b: { x: 2000, y: 17000 }, frame: { x: 6000, y: 0, width: 8000 } } } : {}),
  },
  { version: 17 },
)

/** How much of the 3D view is drawn dark. */
const inked = (page: Page, of = '.view-frame canvas') =>
  page.evaluate((selector) => {
    const view = document.querySelector<HTMLCanvasElement>(selector)
    if (!view || view.width === 0) return 0
    const copy = document.createElement('canvas')
    copy.width = view.width
    copy.height = view.height
    const context = copy.getContext('2d')!
    context.drawImage(view, 0, 0)
    const data = context.getImageData(0, 0, copy.width, copy.height).data
    let dark = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] < 128) dark++
    return dark
  }, of)

test('a 3D view shows the level it stands on alone, and the others it names, solid or seen through, from its Visibility of other levels', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', house(true))
  // Opened on its ground floor.
  await page.locator('.rail-tab[title="Pages"]').click()
  await expect(levelRows(page).filter({ hasText: 'Level 0' })).toHaveClass(/selected/)
  await page.keyboard.press('Shift+1')
  await expect(page.locator('.view-frame canvas')).toBeVisible()
  await expect.poll(() => inked(page), { timeout: 15000 }).toBeGreaterThan(200)
  await page.waitForTimeout(1500)
  const frame = page.locator('.view-frame')
  await frame.screenshot({ path: test.info().outputPath('3d-own-level.png') })
  const alone = await inked(page)

  await page.locator('[data-panel="objects"] .row').filter({ hasText: 'Viewpoint 1' }).click()
  const properties = page.locator('[data-panel="properties"]')
  await expect(properties).toContainText('Lens')
  // Made by an agent, it has no Visibility modifier: the level it stands on alone, so that a level
  // added to the building later changes no view drawn before. Added from its list of modifiers,
  // opened, with the lines of the 3D settings; showing a level writes it, by its id.
  // At the foot of Properties, scrolled to first: a list opened there closes as the panel scrolls.
  await properties.locator('[aria-label="Add a modifier"]').scrollIntoViewIfNeeded()
  await properties.locator('[aria-label="Add a modifier"]').click()
  await page.getByRole('listbox').getByRole('option', { name: 'Visibility of other levels', exact: true }).dispatchEvent('click')
  await expect(properties.getByRole('button', { name: 'Visibility of other levels', exact: true })).toHaveAttribute('aria-expanded', 'true')
  const visibility = properties.locator('.view-visibility')
  await expect(how3d(visibility, 'Level 1', 'No')).toHaveAttribute('aria-checked', 'true')
  // Seen through, as an X-ray, in the view as in the 3D.
  await how3d(visibility, 'Level 1', 'See-through').click()
  await expect.poll(() => inked(page), { timeout: 15000 }).not.toBe(alone)
  await page.waitForTimeout(1500)
  await frame.screenshot({ path: test.info().outputPath('3d-level-1-x-ray.png') })
  // Solid. Seen square on, its lines are those of the X-ray, the edges behind under those in front.
  await how3d(visibility, 'Level 1', 'Opaque').click()
  await page.waitForTimeout(1500)
  await expect.poll(() => inked(page), { timeout: 15000 }).not.toBe(alone)
  await frame.screenshot({ path: test.info().outputPath('3d-both-levels.png') })

  const doc = await saved(page)
  expect(doc.nodes.c.modifiers).toEqual([{ type: 'levels', params: { levels: { l1: true } } }])
})

test('each level says what it shows of what it holds, on the plan and in 3D, set beside the window and kept with the page', async ({ page }) => {
  // The 3D drawn again at each choice: some 20 s alone, 50 on CI, whose 3D is drawn without a graphics card.
  test.setTimeout(120_000)
  // Level 0 with a table and a text besides its walls; Level 1 shown, Level 0 under it faint.
  const furnished = JSON.parse(house())
  Object.assign(furnished.nodes, {
    table: { id: 'table', type: 'parametric', parent: 'l0', layer: 'layer_1', order: 'a5', kind: 'arch.desk', x: 1500, y: 1200, rotation: 0, props: {} },
    note: { id: 'note', type: 'text', parent: 'l0', layer: 'layer_1', order: 'a6', x: 2000, y: 2400, text: 'Living room', size: 300 },
  })
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', JSON.stringify(furnished))
  await page.locator('.rail-tab[title="Pages"]').click()
  await levelRows(page).filter({ hasText: 'Level 1' }).click()
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
  const plain = await canvas(page).screenshot()

  // By default its walls, doors and windows, floors and lines: neither its furniture nor its texts.
  const settings2d = page.getByRole('dialog', { name: '2D settings' })
  await page.locator('.view-choice').click()
  await settings2d.getByRole('button', { name: 'Visibility of other levels' }).click()
  const faintPanel = settings2d.getByRole('group', { name: 'Visibility of other levels' })
  // Shown or not by its Yes / No; with none shown, what is for all of them greyed, still there.
  const list = faintPanel.getByRole('group', { name: 'Elements shown' })
  await shownOf(faintPanel, 'Level 0', false).click()
  await expect(list.getByRole('menuitemcheckbox').first()).toBeDisabled()
  await expect(faintOpacity(faintPanel)).toBeDisabled()
  let doc = await saved(page)
  expect(doc.nodes.page_1.faint).toEqual({ below: [] })
  await shownOf(faintPanel, 'Level 0', true).click()
  // Under the list, one opacity and one list of elements for every level drawn faint.
  const category = (name: string) => list.getByRole('menuitemcheckbox', { name })
  await expect(faintOpacity(faintPanel)).toHaveValue('30')
  await expect(category('Walls and structure')).toHaveAttribute('aria-checked', 'true')
  await expect(category('Furniture and objects')).toHaveAttribute('aria-checked', 'false')
  await expect(category('Texts and dimensions')).toHaveAttribute('aria-checked', 'false')
  await page.screenshot({ path: test.info().outputPath('level-categories.png') })
  // Their furniture drawn too: the plan changes, and the page keeps it once saved.
  await category('Furniture and objects').click()
  await expect.poll(async () => (await canvas(page).screenshot()).equals(plain)).toBe(false)
  doc = await saved(page)
  expect(doc.nodes.page_1.faint).toEqual({ shows: ['structure', 'openings', 'floors', 'objects', 'lines'] })
  // Their walls alone.
  for (const name of ['Doors and windows', 'Floors and stairs', 'Furniture and objects', 'Lines and shapes']) await category(name).click()
  doc = await saved(page)
  expect(doc.nodes.page_1.faint).toEqual({ shows: ['structure'] })
  // Back to what they show when nothing says: nothing kept.
  for (const name of ['Doors and windows', 'Floors and stairs', 'Lines and shapes']) await category(name).click()
  doc = await saved(page)
  expect(doc.nodes.page_1.faint).toBeUndefined()
  await page.keyboard.press('Escape')

  // In 3D, the level shown all it holds by default, of the four categories that stand up, with
  // its ceilings and roofs and its plan on its floor, in the window; the other levels theirs, beside it.
  await page.keyboard.press('F3')
  const stage = page.locator('.stage-3d')
  await expect(stage.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
  const settings3d = page.getByRole('dialog', { name: '3D settings' })
  await page.locator('.view-choice').click()
  // Each in its panel beside the settings, one open at a time: the level shown's, then the others'.
  let own3d = await ownElements(settings3d)
  await expect(own3d.getByRole('menuitemcheckbox')).toHaveText(['Walls and structure', 'Doors and windows', 'Floors and stairs', 'Furniture and objects', 'Ceilings and roofs', 'Plan on the floor'])
  let others = await otherLevels(settings3d)
  await expect(levelIn(others, 'Level 1')).toContainText('Shown')
  const list3d = others.getByRole('group', { name: 'Elements shown' })
  await expect(list3d.getByRole('menuitemcheckbox')).toHaveText(['Walls and structure', 'Doors and windows', 'Floors and stairs', 'Furniture and objects', 'Ceilings and roofs', 'Plans on the floors'])
  // None other shown by default: Level 0 brought in, solid, then its furniture taken away: theirs,
  // the level shown keeping its own.
  await expect(how3d(others, 'Level 0', 'No')).toHaveAttribute('aria-checked', 'true')
  await how3d(others, 'Level 0', 'Opaque').click()
  await page.waitForTimeout(800)
  const all = await stage.locator('canvas').screenshot()
  await list3d.getByRole('menuitemcheckbox', { name: 'Furniture and objects' }).click()
  await expect.poll(async () => (await stage.locator('canvas').screenshot()).equals(all), { timeout: 10000 }).toBe(false)
  doc = await saved(page)
  expect([doc.nodes.page_1.view3d.shows, doc.nodes.page_1.view3d.others]).toEqual([undefined, { shows: ['structure', 'openings', 'floors'] }])
  // None other shown: what is for them greyed, still there.
  await how3d(others, 'Level 0', 'No').click()
  await expect(throughOpacity(others)).toBeDisabled()
  await expect(list3d.getByRole('menuitemcheckbox').first()).toBeDisabled()
  // The level shown alone, its own list says what it shows: its walls taken away.
  own3d = await ownElements(settings3d)
  await page.waitForTimeout(800)
  const alone = await stage.locator('canvas').screenshot()
  await own3d.getByRole('menuitemcheckbox', { name: 'Walls and structure' }).click()
  await expect.poll(async () => (await stage.locator('canvas').screenshot()).equals(alone), { timeout: 10000 }).toBe(false)
  await own3d.getByRole('menuitemcheckbox', { name: 'Walls and structure' }).click()
  others = await otherLevels(settings3d)
  await how3d(others, 'Level 0', 'See-through').click()
  await expect(throughOpacity(others)).toHaveValue('50')
  // Typed, kept within its bounds; the arrows step it.
  await typeIn(throughOpacity(others), '5')
  await expect(throughOpacity(others)).toHaveValue('10')
  await throughOpacity(others).press('ArrowUp')
  await expect(throughOpacity(others)).toHaveValue('15')
  // Dragged sideways with Alt, as every number is: a point a pixel, never past its bounds.
  const field = (await throughOpacity(others).boundingBox())!
  await page.keyboard.down('Alt')
  await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2)
  await page.mouse.down()
  await page.mouse.move(field.x + field.width / 2 + 20, field.y + field.height / 2, { steps: 2 })
  await page.mouse.up()
  await expect(throughOpacity(others)).toHaveValue('35')
  await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2)
  await page.mouse.down()
  await page.mouse.move(field.x + field.width / 2 + 200, field.y + field.height / 2, { steps: 2 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await expect(throughOpacity(others)).toHaveValue('90')
  await page.screenshot({ path: test.info().outputPath('level-categories-3d.png') })
})

// Two levels of six rooms each, seen in lines from outside at the height of the upper one.
const rooms = (above: number[]) => {
  const nodes: Record<string, unknown> = {
    page_1: { id: 'page_1', type: 'page', name: 'Page 1', parent: null, order: 'a0', view3d: { a: { x: -5000, y: 15000 }, b: { x: 4500, y: 4000 }, eyeHeight: 4300, pitch: -8, above } },
    l0: { id: 'l0', type: 'level', parent: 'page_1', order: 'a0', name: 'Level 0', height: 2700 },
    l1: { id: 'l1', type: 'level', parent: 'page_1', order: 'a1', name: 'Level 1', height: 2700 },
  }
  for (const level of ['l0', 'l1']) {
    for (let i = 0; i <= 3; i++) nodes[`${level}x${i}`] = { ...wall(`${level}x${i}`, `a${i}`, [i * 3000, 0], [i * 3000, 8000]), parent: level }
    for (let i = 0; i <= 2; i++) nodes[`${level}y${i}`] = { ...wall(`${level}y${i}`, `b${i}`, [0, i * 4000], [9000, i * 4000]), parent: level }
  }
  return drawing(nodes, { version: 17 })
}
/** How much of the 3D is drawn darker than a light grey: its lines, in lines. */
const lined = (page: Page) =>
  page.evaluate(() => {
    const view = document.querySelector<HTMLCanvasElement>('.stage-3d canvas')!
    const copy = document.createElement('canvas')
    ;[copy.width, copy.height] = [view.width, view.height]
    const context = copy.getContext('2d')!
    context.drawImage(view, 0, 0)
    const data = context.getImageData(0, 0, copy.width, copy.height).data
    let dark = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] < 200) dark++
    return dark
  })

test('a level seen through in 3D is an X-ray: its walls behind its nearest faces show their lines, unless a solid level hides them', async ({ page }) => {
  const seen = async (above: number[], name: string) => {
    await choose(page, () => page.keyboard.press('Control+o'), 'rooms.opencalque', rooms(above))
    const to3d = page.locator('.mode-switch').getByRole('button', { name: '3D', exact: true })
    if ((await to3d.getAttribute('aria-pressed')) !== 'true') await to3d.click()
    const stage = page.locator('.stage-3d')
    await expect(stage.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
    await expect.poll(() => lined(page), { timeout: 15000 }).toBeGreaterThan(200)
    await page.waitForTimeout(1000)
    await stage.screenshot({ path: test.info().outputPath(`${name}.png`) })
    return lined(page)
  }
  await startWith(page, { perspective: { look: 'lines' } })
  await openEditor(page)
  // Solid, the upper level shows its outside alone; seen through, the walls inside it too, every
  // face of them, which its outer walls hid.
  const solid = await seen([1], 'upper-solid')
  const xray = await seen([0.5], 'upper-x-ray')
  // Seen through with its nearest faces alone, it drew 2.5 times as much; as an X-ray, 4.5.
  expect(xray).toBeGreaterThan(solid * 3.5)
})

// Two plans 250 m apart on the page, besides what else it holds: framed on their walls, seen from as far as it takes, nothing cut away.
const far = drawing({
  ...Object.fromEntries(
    [0, 250000].flatMap((x, n) => [
      [`a${n}`, wall(`a${n}`, `a${n}0`, [x, 0], [x + 6000, 0])],
      [`b${n}`, wall(`b${n}`, `a${n}1`, [x + 6000, 0], [x + 6000, 4000])],
      [`c${n}`, wall(`c${n}`, `a${n}2`, [x + 6000, 4000], [x, 4000])],
      [`d${n}`, wall(`d${n}`, `a${n}3`, [x, 4000], [x, 0])],
    ]),
  ),
  t: { id: 't', type: 'text', parent: 'page_1', layer: 'layer_1', order: 'b0', x: 125000, y: -120000, text: 'Far away', size: 500 },
})

test('the 3D of a page far wider than 200 m frames its buildings, nothing cut away', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'far.opencalque', far)
  await page.locator('.rail-tab[title="Pages"]').click()
  await rowMenu(page, 'Page 1', 'Add levels')
  await expect(levelRows(page)).toHaveCount(2)
  await page.locator('.mode-switch').getByRole('button', { name: '3D', exact: true }).click()
  await expect(page.locator('.stage-3d')).toBeVisible()
  await expect.poll(() => inked(page, '.stage-3d canvas'), { timeout: 15000 }).toBeGreaterThan(50)
  await page.screenshot({ path: test.info().outputPath('3d-far.png') })
})

test('the 3D of a drawing opened with its eye saved on its page is shown, standing there', async ({ page }) => {
  // As a drawing saved, or unsaved work recovered, after its 3D was seen: its eye in the page's `view3d`.
  const kept = JSON.parse(plan)
  kept.nodes.page_1.view3d = { a: { x: 2000, y: 6000 }, b: { x: 2000, y: 1500 }, eyeHeight: 1600 }
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'kept.opencalque', JSON.stringify(kept))
  await page.locator('.rail-tab[title="Pages"]').click()
  await rowMenu(page, 'Page 1', 'Add levels')
  await expect(levelRows(page)).toHaveCount(2)
  // It read a new eye from the page at each look, and so rendered without end (Maximum update depth exceeded).
  await page.locator('.mode-switch').getByRole('button', { name: '3D', exact: true }).click()
  await expect(page.locator('.stage-3d')).toBeVisible()
  await expect.poll(() => inked(page, '.stage-3d canvas'), { timeout: 15000 }).toBeGreaterThan(50)
})

test('the stickman of the 3D walks through the building, the keys W, A, S and D its own while it does', async ({ page }) => {
  // Walked step by step in the 3D: past 30 s on CI, whose 3D is drawn without a graphics card.
  test.setTimeout(90_000)
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', house())
  await page.keyboard.press('F3')
  const view = page.locator('.stage-3d')
  await expect.poll(() => inked(page, '.stage-3d canvas'), { timeout: 15000 }).toBeGreaterThan(50)
  const properties = page.locator('[data-panel="properties"]')
  await page.waitForTimeout(500)
  // Carried from the bar to the middle of the view, over a floor: put down there.
  const walker = view.getByRole('button', { name: 'Walk: click, then click on a floor, or drag onto one; double-click to walk from here' })
  const box = (await view.locator('canvas').boundingBox())!
  const from = (await walker.boundingBox())!
  // Escape lets it go: dropped then, it walks nowhere.
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 })
  await expect(view.locator('.view-carried.over-floor')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(view.locator('.view-carried')).toHaveCount(0)
  await page.mouse.up()
  await expect(view.getByRole('toolbar', { name: 'Moving in the view' })).toBeVisible()
  // Where the view stands before it walks, which Escape puts it back to.
  const overview = (await saved(page)).nodes.page_1.view3d
  // Carried again: dangling over the pointer, where it would land ringed on the floor under it.
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 })
  await expect(view.locator('.view-carried.over-floor')).toBeVisible()
  await expect(view.locator('.view-landing polygon')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('carrying.png') })
  await page.mouse.up()
  await expect(view.getByRole('toolbar', { name: 'Walking' })).toBeVisible()
  await expect(walker).toHaveCount(0)
  await page.waitForTimeout(800)
  await page.screenshot({ path: test.info().outputPath('walking.png') })
  // Put down at a person's height over the floor, set in the walking bar; kept with the page once saved.
  const eyes = view.getByLabel('Eyes')
  await expect(eyes).toHaveValue('1600 mm')
  await eyes.fill('1000')
  await eyes.press('Enter')
  await expect(eyes).toHaveValue('1000 mm')
  let doc = await saved(page)
  expect(doc.nodes.page_1.view3d.eyeHeight).toBe(1000)
  const looking = doc.nodes.page_1.view3d.b
  // The pointer looks round as it moves, no button held, and nothing takes the mouse: it goes on to a panel.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.move(box.x + box.width / 2 + 150, box.y + box.height / 2, { steps: 2 })
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull()
  doc = await saved(page)
  expect(doc.nodes.page_1.view3d.b).not.toEqual(looking)
  // At a side, the head keeps turning, the pointer still, and that side is shaded; out of it, nothing.
  await expect(view.locator('.view-walk-edge')).toHaveCount(0)
  await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2, { steps: 2 })
  await expect(view.locator('.view-walk-edge.right')).toBeVisible()
  const turning = (await saved(page)).nodes.page_1.view3d.b
  await page.waitForTimeout(400)
  expect((await saved(page)).nodes.page_1.view3d.b).not.toEqual(turning)
  await page.screenshot({ path: test.info().outputPath('edge.png') })
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 2 })
  await expect(view.locator('.view-walk-edge')).toHaveCount(0)
  doc = await saved(page)
  // A field had the focus (the eye height): a press in the view takes it back, or the keys would type there.
  await eyes.click()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(eyes).not.toBeFocused()
  // W walks ahead, and runs no command: the wall tool would have put the 3D away.
  const at = doc.nodes.page_1.view3d.a
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  // Drawn as it walks, while the key is held, not only once it is let go: the eye moved in every
  // frame gave back the frame the view was to be drawn in, and the picture stayed as it was.
  const picture = view.locator('canvas')
  await page.waitForTimeout(600)
  const before = await picture.screenshot()
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(500)
  expect((await picture.screenshot()).equals(before)).toBe(false)
  // The key held is lit in the walking bar, drawn where it is on the keyboard.
  await expect(view.locator('.walk-key.up.lit')).toBeVisible()
  await page.waitForTimeout(200)
  await page.keyboard.up('KeyW')
  await expect(view.locator('.walk-key.lit')).toHaveCount(0)
  await page.keyboard.press('KeyD')
  doc = await saved(page)
  expect(doc.nodes.page_1.view3d.a).not.toEqual(at)
  await expect(view).toBeVisible()
  await expect(properties).not.toContainText('Thickness')
  await page.screenshot({ path: test.info().outputPath('walked.png') })
  // Escape stops walking: the bar and the stickman back, the view where it was before it walked.
  await page.keyboard.press('Escape')
  await expect(view.getByRole('toolbar', { name: 'Moving in the view' })).toBeVisible()
  await expect(walker).toBeVisible()
  doc = await saved(page)
  expect(doc.nodes.page_1.view3d.a).toEqual(overview.a)
  expect(doc.nodes.page_1.view3d.b).toEqual(overview.b)
  // Clicked, it is taken up: it follows the pointer, no button held, and a click on a floor puts it down there.
  await view.getByRole('button', { name: 'See it all' }).click()
  await page.waitForTimeout(300)
  await walker.click()
  await expect(walker).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 })
  await expect(view.locator('.view-carried.over-floor')).toBeVisible()
  await expect(view.getByRole('toolbar', { name: 'Moving in the view' })).toBeVisible()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(view.getByRole('toolbar', { name: 'Walking' })).toBeVisible()
  await expect(view.locator('.view-carried')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(walker).toBeVisible()
  // Taken up, Escape lets it go.
  await walker.click()
  await expect(view.locator('.view-carried')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(view.locator('.view-carried')).toHaveCount(0)
  await expect(walker).toHaveAttribute('aria-pressed', 'false')
  // Double-clicked, it walks from where the view stands, nothing carried.
  await walker.dblclick()
  await expect(view.getByRole('toolbar', { name: 'Walking' })).toBeVisible()
  await expect(view.locator('.view-carried')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(walker).toBeVisible()
  // Not walking, a drawing tool's key goes back to the plan with that tool.
  await page.keyboard.press('w')
  await expect(view).toBeHidden()
  await expect(properties).toContainText('Thickness')
  await page.keyboard.press('Escape')
  await page.keyboard.press('F3')
  await expect(view).toBeVisible()
  // Kept while walking, from the walking bar: a 3D view on the plan where it walked to, the plan back.
  await walker.dblclick()
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(300)
  await page.keyboard.up('KeyW')
  const walkedFrom = await saved(page)
  const walkedTo = walkedFrom.nodes.page_1.view3d.a
  const cameras = (d: any) => Object.values(d.nodes).filter((node: any) => node.type === 'camera') as any[]
  await view.getByRole('toolbar', { name: 'Walking' }).getByRole('button', { name: 'Keep this view: a 3D view on the plan, to print' }).click()
  await expect(view).toBeHidden()
  doc = await saved(page)
  expect(cameras(doc)).toHaveLength(cameras(walkedFrom).length + 1)
  expect(doc.nodes.page_1.view3d.a).toEqual(walkedTo)
})

test('a viewpoint is seen in the 3D from its bar, the 3D standing where it stands', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', house(true))
  await page.keyboard.press('Shift+1')
  const frame = page.locator('.view-frame')
  await expect(frame.locator('canvas')).toBeVisible()
  await frame.locator('canvas').dblclick()
  await expect(page.locator('.view-frame.in-hand')).toBeVisible()
  await page.locator('.view-frame.in-hand').getByRole('button', { name: 'See in 3D, in place of the plan' }).click()
  await expect(page.locator('.stage-3d')).toBeVisible()
  const doc = await saved(page)
  expect([doc.nodes.page_1.view3d.a, doc.nodes.page_1.view3d.b]).toEqual([{ x: 2000, y: 20000 }, { x: 2000, y: 17000 }])
})

test('a page and its levels are changed from their menu, and listed with a picture of their own', async ({ page }) => {
  // Many steps, run beside the 3D ones, which take the processor: 2 s alone, over 30 among them.
  test.slow()
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', plan)
  await page.locator('.rail-tab[title="Pages"]').click()
  await rowMenu(page, 'Page 1', 'Add levels')
  await keepName(page)
  await expect(levelRows(page)).toHaveText([/Level 1/, /Level 0/])

  // A level copied goes just over it with its walls, and is shown; one added under a level goes between.
  await rowMenu(page, 'Level 0', 'Duplicate')
  await expect(levelRows(page)).toHaveText([/Level 1/, /Level 0 \(copy\)/, /Level 0/])
  await expect(levelRows(page).filter({ hasText: 'Level 0 (copy)' })).toHaveClass(/selected/)
  await rowMenu(page, 'Level 0', 'Add a level below')
  await keepName(page)
  await expect(levelRows(page)).toHaveText([/Level 1/, /Level 0 \(copy\)/, /Level 0/, /Level -1/])
  await rowMenu(page, 'Level 1', 'Delete')
  await expect(levelRows(page)).toHaveCount(3)
  let doc = await saved(page)
  const named = (name: string) => Object.values(doc.nodes as Record<string, any>).find((node) => node.name === name)
  expect(Object.values(doc.nodes as Record<string, any>).filter((node) => node.type === 'wall' && node.parent === named('Level 0 (copy)').id)).toHaveLength(4)

  // A picture of its own, chosen for the page, saved with it, undone as an edit; the one of what it
  // is chosen again takes it away. A level's is a plan, not the stacked sheets of the Layers panel.
  await expect(levelRows(page).first().getByRole('button', { name: 'Change its picture' }).locator('svg')).toHaveClass(/lucide-level-mark/)
  const pageRow = pages(page).locator('.row.page-row', { hasText: 'Page 1' })
  const picture = pageRow.getByRole('button', { name: 'Change its picture' })
  await picture.click()
  await expect(page.getByRole('button', { name: 'Building', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: test.info().outputPath('page-pictures.png'), clip: { x: 0, y: 0, width: 520, height: 400 } })
  await page.getByRole('button', { name: 'House', exact: true }).click()
  await expect(picture.locator('svg')).toHaveClass(/lucide-house/)
  doc = await saved(page)
  expect(doc.nodes.page_1.icon).toBe('house')
  await page.keyboard.press('Control+z')
  await expect(picture.locator('svg')).toHaveClass(/lucide-building/)
  await page.keyboard.press('Control+Shift+z')
  await expect(picture.locator('svg')).toHaveClass(/lucide-house/)
  await picture.click()
  await page.getByRole('button', { name: 'Building', exact: true }).click()
  await expect(picture.locator('svg')).toHaveClass(/lucide-building/)
  doc = await saved(page)
  expect(doc.nodes.page_1.icon).toBeUndefined()
  // The picture is in the colour of the name, shown or not.
  const colour = (row: typeof pageRow) => row.evaluate((el) => [getComputedStyle(el.querySelector('.page-icon')!).color, getComputedStyle(el.querySelector('.editable')!).color])
  for (const row of [pageRow, levelRows(page).first()]) {
    const [icon, name] = await colour(row)
    expect(icon).toBe(name)
  }

  // The building copied, with every level.
  await pageRow.hover()
  await pageRow.getByRole('button', { name: 'Page actions' }).click()
  await page.screenshot({ path: test.info().outputPath('page-menu.png'), clip: { x: 0, y: 0, width: 520, height: 400 } })
  await page.keyboard.press('Escape')
  await rowMenu(page, 'Page 1', 'Duplicate')
  await expect(pages(page).locator('.row.page-row')).toHaveText([/Page 1/, /Page 1 \(copy\)/])
  await expect(levelRows(page)).toHaveCount(6)
})

test('the button beside Add page adds a level on top of the page shown, which its tip names', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', plan)
  await page.locator('.rail-tab[title="Pages"]').click()
  // A page with no levels: the first click makes it a building, what it held Level 0.
  await pages(page).getByRole('button', { name: 'Add levels to Page 1' }).click()
  await keepName(page)
  await expect(levelRows(page)).toHaveText([/Level 1/, /Level 0/])
  await expect(levelRows(page).first()).toHaveClass(/selected/)
  // From a level shown, on top of the highest, whichever level is shown.
  await levelRows(page).last().click()
  await pages(page).getByRole('button', { name: 'Add a level on top of Page 1' }).click()
  await keepName(page)
  await expect(levelRows(page)).toHaveText([/Level 2/, /Level 1/, /Level 0/])
  await expect(levelRows(page).first()).toHaveClass(/selected/)
  await page.screenshot({ path: test.info().outputPath('pages-buttons.png'), clip: { x: 0, y: 0, width: 520, height: 300 } })
})

test('a gap between two rows of the Pages panel is one place, with one line, wherever in it the pointer is', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', plan)
  await page.locator('.rail-tab[title="Pages"]').click()
  await rowMenu(page, 'Page 1', 'Add levels')
  await pages(page).getByRole('button', { name: 'Add page' }).click()
  // Its name ready to type; kept as it is.
  await page.keyboard.press('Enter')
  const row = (name: string) => pages(page).locator('.row').filter({ has: page.locator('.editable', { hasText: new RegExp(`^${name}$`) }) })
  const lines = pages(page).locator('.row.drop-above, .row.drop-below')
  // The browser's drag events, held over a share `y` of a row's height before being let go (`dragTo` only lets go).
  await row('Page 2').evaluate((el) => {
    const w = window as any
    w.rowDrag = new DataTransfer()
    el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: w.rowDrag }))
  })
  const over = (name: string, y: number, type = 'dragover') =>
    row(name).evaluate(
      (el, { y, type }) => {
        const box = el.getBoundingClientRect()
        const at = { clientX: box.left + 60, clientY: box.top + box.height * y }
        const target = document.elementFromPoint(at.clientX, at.clientY) ?? el
        const data = (window as any).rowDrag
        if (type === 'dragover') target.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: data, ...at }))
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, ...at }))
      },
      { y, type },
    )
  // The bottom of the building's row and the top of its highest level: the same line, over Level 1.
  for (const [name, y] of [['Page 1', 0.9], ['Level 1', 0.1]] as const) {
    await over(name, y)
    await expect(lines).toHaveCount(1)
    await expect(row('Level 1')).toHaveClass(/drop-above/)
  }
  // Between two levels, likewise.
  for (const [name, y] of [['Level 1', 0.9], ['Level 0', 0.1]] as const) {
    await over(name, y)
    await expect(lines).toHaveCount(1)
    await expect(row('Level 0')).toHaveClass(/drop-above/)
  }
  // Under the last level, the end of the building: a basement, its line as indented as the level.
  await over('Level 0', 0.9)
  await expect(lines).toHaveCount(1)
  await expect(row('Level 0')).toHaveClass(/drop-below/)
  const indent = await row('Level 0').evaluate((el) => parseFloat(getComputedStyle(el, '::after').left))
  expect(indent).toBeGreaterThan(10)
  // Let go between the building's row and its highest level: a floor on top of it.
  await over('Page 1', 0.9)
  await over('Page 1', 0.9, 'drop')
  await expect(levelRows(page)).toHaveText([/Page 2/, /Level 1/, /Level 0/])
  await expect(lines).toHaveCount(0)
})

test('pages and levels are dragged in the Pages panel:a page among the levels of a building is a floor of it, a level out of it a page', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', plan)
  await page.locator('.rail-tab[title="Pages"]').click()
  await rowMenu(page, 'Page 1', 'Add levels')
  await pages(page).getByRole('button', { name: 'Add page' }).click()
  // Its name ready to type; kept as it is.
  await page.keyboard.press('Enter')
  const pageRows = pages(page).locator('.row.page-row')
  await expect(pageRows).toHaveText([/Page 1/, /Page 2/])
  const row = (name: string) => pages(page).locator('.row').filter({ has: page.locator('.editable', { hasText: new RegExp(`^${name}$`) }) })
  const height = (await row('Level 0').boundingBox())!.height

  // Dropped on the top of Level 0, just over it: an intermediate floor, the page gone.
  await row('Page 2').dragTo(row('Level 0'), { targetPosition: { x: 60, y: 3 } })
  await expect(levelRows(page)).toHaveText([/Level 1/, /Page 2/, /Level 0/])
  await expect(pageRows).toHaveText([/Page 1/])
  let doc = await saved(page)
  const mid = Object.values(doc.nodes as Record<string, any>).find((node) => node.name === 'Page 2')
  expect(mid).toMatchObject({ type: 'level', parent: 'page_1' })

  // A level dropped under another takes its place among them.
  await row('Level 1').dragTo(row('Level 0'), { targetPosition: { x: 60, y: height - 3 } })
  await expect(levelRows(page)).toHaveText([/Page 2/, /Level 0/, /Level 1/])

  // Dropped over the building's row, out of it: a page of its own, with its plan.
  await row('Level 0').dragTo(row('Page 1'), { targetPosition: { x: 60, y: 3 } })
  await expect(pageRows).toHaveText([/Level 0/, /Page 1/])
  await expect(levelRows(page)).toHaveText([/Page 2/, /Level 1/])
  doc = await saved(page)
  const out = Object.values(doc.nodes as Record<string, any>).find((node) => node.name === 'Level 0')
  expect(out.type).toBe('page')
  expect(Object.values(doc.nodes as Record<string, any>).filter((node) => node.type === 'wall' && node.parent === out.id)).toHaveLength(4)

  // Each one step of undo.
  await page.keyboard.press('Control+z')
  await expect(levelRows(page)).toHaveText([/Page 2/, /Level 0/, /Level 1/])
})

test('the 3D follows a value of Properties as it is scrubbed, before it is let go', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const doorway = drawing({
    w1: { id: 'w1', type: 'wall', parent: 'page_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
    w2: { id: 'w2', type: 'wall', parent: 'page_1', order: 'a2', a: { x: 6000, y: 0 }, b: { x: 6000, y: 4000 }, thickness: 200 },
    d1: { id: 'd1', type: 'parametric', parent: 'page_1', order: 'a3', kind: 'arch.door', x: 3000, y: 0, rotation: 0, props: { width: 900 } },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'door.opencalque', doorway)
  await page.locator('[data-panel="objects"] .row').filter({ hasText: 'Door' }).first().click()
  const angle = page.locator('[data-panel="properties"]').getByLabel('Open angle')
  await expect(angle).toBeVisible()
  await page.keyboard.press('F3')
  const view = page.locator('.stage-3d')
  await expect(view.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
  await expect.poll(() => inked(page, '.stage-3d canvas'), { timeout: 15000 }).toBeGreaterThan(50)
  await page.waitForTimeout(800)
  const picture = view.locator('canvas')
  // Drawn without a graphics card, as here: as large as shown, never twice (#128), still or not.
  const drawnAt = () => picture.evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth)
  expect(await drawnAt()).toBe(1)
  const before = await picture.screenshot()
  // Alt and a drag on the field: the door swings in the 3D while the button is still held.
  const box = (await angle.boundingBox())!
  await page.keyboard.down('Alt')
  await page.mouse.move(box.x + 20, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x - 40, box.y + box.height / 2, { steps: 2 })
  await expect.poll(async () => (await picture.screenshot()).equals(before)).toBe(false)
  expect(await drawnAt()).toBe(1)
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await expect(angle).not.toHaveValue('90')
})

test('the heights set in Properties are shown along the edge of the 3D, for the levels shown there', async ({ page }) => {
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', house())
  await page.locator('.rail-tab[title="Pages"]').click()
  await expect(levelRows(page).filter({ hasText: 'Level 0' })).toHaveClass(/selected/)
  const properties = page.locator('[data-panel="properties"]')
  const set = async (label: string, value: string) => {
    await properties.getByLabel(label).fill(value)
    await properties.getByLabel(label).press('Enter')
  }
  // A lower ceiling, then a void over it: the total, worked out and never typed, the sum of the three.
  // Written as text, never a box to type in.
  await expect(properties.locator('.field.computed', { hasText: 'Total height' }).locator('input')).toHaveCount(0)
  await set('Ceiling height', '2500')
  await expect(properties.getByLabel('Total height')).toHaveText(/^2500\D/)
  await set('Ceiling void', '200')
  await expect(properties.getByLabel('Total height')).toHaveText(/^2700\D/)
  await expect(properties.getByLabel('Ceiling height')).toHaveValue('2500')

  // In 3D, beside the building, from the 3D settings.
  await page.keyboard.press('F3')
  const view = page.locator('.stage-3d')
  await expect(view.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
  // Shown by default; taken away and back from the 3D settings.
  await expect(view.locator('.level-ladder')).toHaveCount(1)
  const ladderRow = page.getByRole('dialog', { name: '3D settings' }).getByRole('menuitemcheckbox', { name: 'Show height ladder' })
  await page.locator('.view-choice').click()
  await expect(ladderRow).toHaveAttribute('aria-checked', 'true')
  await ladderRow.click()
  await expect(view.locator('.level-ladder')).toHaveCount(0)
  await ladderRow.click()
  // A dimension line beside the building, each level's name and total over it, the highest first;
  // a level the 3D leaves out is not on it.
  const gauge = view.locator('.level-ladder')
  await expect(gauge.locator('svg line').first()).toBeAttached()
  await expect(gauge.locator('.level-ladder-name')).toHaveText(['Level 0'])
  await (await otherLevels(page.getByRole('dialog', { name: '3D settings' }))).getByRole('button', { name: 'Show all' }).click()
  await page.keyboard.press('Escape')
  // Framed again, Level 1 now drawn over it.
  await view.getByRole('button', { name: 'See it all' }).click()
  await expect(gauge.locator('.level-ladder-name')).toHaveText(['Level 1', 'Level 0'])
  await expect(gauge.getByLabel('Void – Level 0')).toHaveValue('200')
  await expect(gauge.getByLabel('Ceiling – Level 0')).toHaveValue('2500')
  const doc = await saved(page)
  expect(doc.version).toBe(18)
  expect(doc.nodes.l0).toMatchObject({ height: 2700, ceiling: 2500 })
})

test('the heights on the 3D ladder are typed and dragged, with one step of undo', async ({ page }) => {
  // Both levels shown from the start, with the heights of the preceding test.
  const both = JSON.parse(house())
  both.version = 18
  both.nodes.l0.ceiling = 2500
  both.nodes.page_1.view3d = { above: [1] }
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', JSON.stringify(both))
  const properties = page.locator('[data-panel="properties"]')
  await page.keyboard.press('F3')
  const view = page.locator('.stage-3d')
  await expect(view.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
  const gauge = view.locator('.level-ladder')
  await expect(gauge.locator('.level-ladder-name')).toHaveText(['Level 1', 'Level 0'])
  // The level shown has its numbers written; another, its name and total until it is pointed at.
  await expect(gauge.getByLabel('Slab – Level 1')).toHaveCount(0)
  await gauge.locator('.level-ladder-label.name', { hasText: 'Level 1' }).hover()
  await gauge.getByLabel('Slab – Level 1').click()
  // Being typed in, it stays open wherever the pointer goes.
  await page.mouse.move(5, 5)
  await page.waitForTimeout(600)
  await gauge.getByLabel('Slab – Level 1').fill('250')
  await gauge.getByLabel('Slab – Level 1').press('Enter')
  await expect(properties.getByLabel('Total height')).toHaveText(/^2700\D/)
  await expect(gauge.locator('.level-ladder-total').first()).toHaveText('2950 mm')
  // Pointed at, it lays what it measures over the building: every stretch faintly, the one pointed at plainly.
  await expect(gauge.locator('.level-ladder-zone')).toHaveCount(0)
  await gauge.locator('.level-ladder-label', { has: page.getByLabel('Ceiling – Level 0') }).hover()
  await expect(gauge.locator('.level-ladder-zone.strong.ceiling')).toHaveCount(1)
  expect(await gauge.locator('.level-ladder-zone').count()).toBe(6)
  await view.screenshot({ path: test.info().outputPath('level-heights.png') })
  await page.mouse.move(5, 5)
  await expect(gauge.locator('.level-ladder-zone')).toHaveCount(0)
  // Its ceiling dragged with Alt: one step of undo.
  await gauge.locator('.level-ladder-label.name', { hasText: 'Level 1' }).hover()
  const ceiling = gauge.getByLabel('Ceiling – Level 1')
  const box = (await ceiling.boundingBox())!
  await page.keyboard.down('Alt')
  await page.mouse.move(box.x + 20, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 50, box.y + box.height / 2, { steps: 2 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await gauge.locator('.level-ladder-label.name', { hasText: 'Level 1' }).hover()
  await expect(ceiling).toHaveValue('3000')
  await page.keyboard.press('Control+z')
  await gauge.locator('.level-ladder-label.name', { hasText: 'Level 1' }).hover()
  await expect(ceiling).toHaveValue('2700')

  const doc = await saved(page)
  expect(doc.version).toBe(18)
  expect(doc.nodes.l0).toMatchObject({ height: 2700, ceiling: 2500 })
  expect(doc.nodes.l1).toMatchObject({ height: 2700, slab: 250 })
  expect(doc.nodes.l1.ceiling).toBeUndefined()
})

test('the height of a stair follows its levels until one is typed, and follows them again', async ({ page }) => {
  const d = building()
  const [ground, first] = d.levels(2, { slab: 200 })
  for (const parent of [ground, first]) d.box(0, 0, 8000, 6000, { parent })
  d.node('parametric', { id: 'stair', parent: ground, kind: 'arch.stair', x: 4000, y: 4800, props: {} })
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', d.json())
  await page.locator('.rail-tab[title="Pages"]').click()
  await levelRows(page).filter({ hasText: 'Level 0' }).click()
  await objectRows(page).filter({ hasText: 'Stair, straight' }).click()
  const height = page.locator('[data-panel="properties"]').getByRole('textbox', { name: 'Height', exact: true })
  // From the floor of Level 0 to that of Level 1: 2700 and the slab.
  await expect(height).toHaveAttribute('placeholder', '2900')
  await height.fill('2500')
  await height.press('Enter')
  expect((await saved(page)).nodes.stair.props).toEqual({ height: 2500 })
  await page.locator('[data-panel="properties"]').getByRole('button', { name: 'Follow it again' }).click()
  await expect(height).toHaveAttribute('placeholder', '2900')
  expect((await saved(page)).nodes.stair.props).toEqual({})
})

test('a stair names its number of steps and says when they are not comfortable to climb', async ({ page }) => {
  const d = building()
  const [ground, first] = d.levels(2, { slab: 200 })
  for (const parent of [ground, first]) d.box(0, 0, 8000, 6000, { parent })
  d.node('parametric', { id: 'stair', parent: ground, kind: 'arch.stair', x: 4000, y: 4800, props: { steps: 9 } })
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', d.json())
  await page.locator('.rail-tab[title="Pages"]').click()
  await levelRows(page).filter({ hasText: 'Level 0' }).click()
  await objectRows(page).filter({ hasText: 'Stair, straight' }).click()
  const properties = page.locator('[data-panel="properties"]')
  const field = (name: string) => properties.getByRole('textbox', { name, exact: true })
  // No W nor D, which said nothing of steps.
  await expect(properties.locator('.field-pair-name', { hasText: /W|D/ })).toHaveCount(0)
  await expect(field('Width')).toHaveValue('900')
  await expect(field('Number')).toHaveValue('10')
  // 2900 from floor to floor, in ten steps, the last the floor above.
  const sum = properties.locator('.section-aside')
  const warning = properties.locator('.field-warning')
  await expect(sum).toHaveText('290 mm high')
  // Too high to climb with ease: marked, with how many it would take.
  await warning.hover()
  await expect(page.locator('.tip-card', { hasText: 'Each step is 290 mm high, which is not comfortable to climb. We advise 17 steps, 171 mm high.' })).toBeVisible()
  await page.mouse.move(5, 5)
  await expect(field('Step height')).toHaveCount(0)
  await field('Number').fill('16')
  await field('Number').press('Enter')
  await expect(sum).toHaveText('181 mm high')
  await expect(warning).toHaveCount(0)
  // How many steps it has and their depth, as long as it was: its height still follows its levels.
  expect((await saved(page)).nodes.stair.props).toEqual({ steps: 15, tread: 162 })
  await field('Number').fill('20')
  await field('Number').press('Enter')
  await expect(sum).toHaveText('145 mm high')
  await expect(warning).toHaveCount(1)
})

test('the sizes of a stair are laid out as what ties them, and a field says which others it changes', async ({ page }) => {
  const d = building()
  const [ground, first] = d.levels(2, { slab: 200 })
  for (const parent of [ground, first]) d.box(0, 0, 8000, 6000, { parent })
  d.node('parametric', { id: 'stair', parent: ground, kind: 'arch.stair', x: 4000, y: 4800, props: {} })
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', d.json())
  await page.locator('.rail-tab[title="Pages"]').click()
  await levelRows(page).filter({ hasText: 'Level 0' }).click()
  await objectRows(page).filter({ hasText: 'Stair, straight' }).click()
  const properties = page.locator('[data-panel="properties"]')
  const field = (name: string) => properties.getByRole('textbox', { name, exact: true })
  const row = (name: string) => properties.locator('.linked-row', { has: page.getByText(name, { exact: true }) })
  const said = page.getByRole('status')
  await expect(properties.locator('.section-fold')).toContainText(['Selection', 'Geometry', 'Steps', 'Construction', 'On the plan', 'Appearance'])
  // What is decided of it, its own sizes; then its steps, which share them, and how high that makes each.
  const under = (title: string) => properties.locator('.section', { has: page.getByRole('button', { name: title, exact: true }) }).locator('.linked-row .field > span:first-child')
  await expect(under('Geometry')).toHaveText(['Width', 'Length', 'Height'])
  await expect(under('Steps')).toHaveText(['Number', 'Depth'])
  const high = properties.locator('.section-aside')
  await expect(high).toHaveText('223 mm high')
  await expect(field('Length')).toHaveValue('3240')

  // Typed in, it says what it will change, beside the panel, without moving a row of it.
  const at = await field('Width').boundingBox()
  await field('Number').click()
  await expect(properties.locator('.linked-row.will-change')).toHaveCount(1)
  await expect(said.filter({ hasText: 'Changes the step height and the tread depth. The height and the length stay.' })).toBeVisible()
  expect(await field('Width').boundingBox()).toEqual(at)
  // From it to another, what that one changes.
  await field('Length').click()
  await expect(properties.locator('.linked-row.will-change')).toHaveCount(1)
  await expect(row('Depth')).toHaveClass(/will-change/)
  await expect(said.filter({ hasText: 'Changes the tread depth. The number of steps and the height stay.' })).toBeVisible()

  // A length typed: deeper treads, lit a moment, and the climb as it was.
  await field('Length').fill('3600')
  await field('Length').press('Enter')
  await expect(row('Depth')).toHaveClass(/changed/)
  await expect(row('Length')).not.toHaveClass(/changed/)
  await expect(field('Depth')).toHaveValue('300')
  await expect(field('Number')).toHaveValue('13')
  await expect(properties.locator('.linked-row.will-change')).toHaveCount(0)
  await expect(properties.locator('.linked-row.changed')).toHaveCount(0)
  expect((await saved(page)).nodes.stair.props).toEqual({ tread: 300 })
  // One more step: lower and shallower, the stair as long as it was.
  await field('Number').fill('14')
  await field('Number').press('Enter')
  await expect(field('Length')).toHaveValue('3600')
  await expect(field('Depth')).toHaveValue('277')
  await expect(high).toHaveText('207 mm high')

  // Its nosing is a share of a step, from nothing to half, as it is drawn: more is kept to that, typed twice too.
  for (const [typed, kept] of [['30', '30'], ['80', '50'], ['60', '50'], ['-20', '0'], ['80', '50']]) {
    await field('Nosing').fill(typed)
    await field('Nosing').press('Enter')
    await expect(field('Nosing')).toHaveValue(kept)
  }
  // Shallower steps are more of them, in the same length; its nosing is the same share of them.
  await field('Depth').click()
  await expect(said.filter({ hasText: 'Sets the number of steps, to the nearest whole one, and so the step height. The height and the length stay.' })).toBeVisible()
  await field('Depth').fill('200')
  await field('Depth').press('Enter')
  await expect(field('Number')).toHaveValue('19')
  await expect(field('Length')).toHaveValue('3600')
  // As near as whole steps come, which may be what it was.
  await field('Depth').fill('203')
  await field('Depth').press('Enter')
  await expect(field('Depth')).toHaveValue('200')
  await expect(field('Nosing')).toHaveValue('50')
  expect((await saved(page)).nodes.stair.props).toMatchObject({ tread: 200, nosing: 100 })
})

test('a number is dragged on while the mark beside it comes and goes, or while it stops following its level; the mark has its card alone', async ({ page }) => {
  const d = building()
  const [ground, first] = d.levels(2, { slab: 200 })
  for (const parent of [ground, first]) d.box(0, 0, 8000, 6000, { parent })
  d.node('parametric', { id: 'stair', parent: ground, kind: 'arch.stair', x: 4000, y: 4800, props: {} })
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', d.json())
  await page.locator('.rail-tab[title="Pages"]').click()
  await levelRows(page).filter({ hasText: 'Level 0' }).click()
  await objectRows(page).filter({ hasText: 'Stair, straight' }).click()
  const properties = page.locator('[data-panel="properties"]')
  const field = (name: string) => properties.getByRole('textbox', { name, exact: true })
  const warning = properties.locator('.field-warning')
  // On the row of its field, after it.
  const [mark, number] = [(await warning.boundingBox())!, (await field('Number').boundingBox())!]
  expect(Math.abs(mark.y + mark.height / 2 - number.y - number.height / 2)).toBeLessThan(2)
  expect(mark.x).toBeGreaterThanOrEqual(number.x + number.width)
  // Both cards at once: what the field changes, and what is wrong with it.
  await field('Number').click()
  const said = page.getByRole('status').filter({ hasText: 'Changes the step height' })
  await expect(said).toBeVisible()
  await warning.hover()
  await expect(page.locator('.tip-card', { hasText: 'not comfortable to climb' })).toBeVisible()
  await expect(said).toHaveCount(0)
  await expect(page.locator('.tip-card:visible')).toHaveCount(1)
  await page.mouse.move(5, 5)
  await expect(said).toBeVisible()
  // Not with Escape, which lets go of the stair too once no card is left for it to close.
  await field('Number').blur()

  const box = (await field('Number').boundingBox())!
  const [x, y] = [box.x + 20, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.keyboard.down('Alt')
  await page.mouse.down()
  for (const [by, steps, marks] of [[2, '15', 1], [4, '17', 0], [8, '21', 1], [5, '18', 0], [1, '14', 1], [4, '17', 0]] as const) {
    await page.mouse.move(x + by, y)
    await expect(field('Number')).toHaveValue(steps)
    await expect(warning).toHaveCount(marks)
  }
  await page.mouse.up()
  // Its height, which followed its levels until now.
  const high = properties.locator('.linked-row', { has: page.getByText('Height', { exact: true }) }).locator('input')
  const at = (await high.boundingBox())!
  await page.mouse.move(at.x + 20, at.y + at.height / 2)
  await page.mouse.down()
  for (const [by, height] of [[10, '3000'], [20, '3100'], [30, '3200']] as const) {
    await page.mouse.move(at.x + 20 + by, at.y + at.height / 2)
    await expect(high).toHaveValue(height)
  }
  await page.mouse.up()
  await page.keyboard.up('Alt')
})

test('an L-shaped stair given steps one after another, then its own number again, is as it was', async ({ page }) => {
  const d = building()
  const [ground, first] = d.levels(2, { slab: 200 })
  for (const parent of [ground, first]) d.box(0, 0, 9000, 8000, { parent })
  d.node('parametric', { id: 'stair', parent: ground, kind: 'arch.stair.l', x: 2000, y: 6000, props: { before: 2 } })
  await recordSaves(page)
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', d.json())
  await page.locator('.rail-tab[title="Pages"]').click()
  await levelRows(page).filter({ hasText: 'Level 0' }).click()
  await objectRows(page).filter({ hasText: 'Stair, L-shaped' }).click()
  const properties = page.locator('[data-panel="properties"]')
  const field = (name: string) => properties.getByRole('textbox', { name, exact: true })
  await expect(field('Number')).toHaveValue('16')
  const type = async (n: number) => {
    await field('Number').fill(String(n))
    await field('Number').press('Enter')
    await expect(field('Number')).toHaveValue(String(n))
  }
  for (const n of [17, 18, 19, 20, 21, 22, 23, 24]) await type(n)
  // A seventh of its treads before the turn, as it had.
  await expect(field('Before turn')).toHaveValue('3')
  for (const n of [23, 22, 21, 20, 19, 18, 17, 16]) await type(n)
  await expect(field('Before turn')).toHaveValue('2')
  await expect(field('Depth')).toHaveValue('270')
  // So is it after its depth is set in between, which sets its steps too.
  await type(24)
  await field('Depth').fill('200')
  await field('Depth').press('Enter')
  await type(16)
  expect((await saved(page)).nodes.stair.props).toEqual({ steps: 14, before: 2, tread: 270 })
})

test('what the sizes of a stair measure is drawn beside its properties, on an example of four steps', async ({ page }) => {
  const d = building()
  const [ground, first] = d.levels(2, { slab: 200 })
  for (const parent of [ground, first]) d.box(0, 0, 8000, 6000, { parent })
  d.node('parametric', { id: 'straight', parent: ground, kind: 'arch.stair', x: 2000, y: 4800, props: { steps: 9, nosing: 20 } })
  d.node('parametric', { id: 'l', parent: ground, kind: 'arch.stair.l', x: 4000, y: 4800, props: { steps: 14 } })
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', d.json())
  await page.locator('.rail-tab[title="Pages"]').click()
  await levelRows(page).filter({ hasText: 'Level 0' }).click()
  const properties = page.locator('[data-panel="properties"]')
  const about = properties.getByRole('button', { name: 'What the sizes of a stair measure' })
  const card = page.locator('.tip-card.tip-wide')
  await objectRows(page).filter({ hasText: 'Stair, straight' }).click()
  await about.hover()
  for (const said of ['Step 1', 'Step 4', 'Step height', 'Tread depth', 'Nosing', 'Width', 'Length', 'Upper floor']) await expect(card.getByText(said, { exact: true })).toBeVisible()
  await expect(card).toContainText('Each thick line is a step, one rise to climb: there are 4 here, the last up to the upper floor.')
  await expect(card).toContainText('Height = number of steps × step height')
  // What it is on the stair selected is in its fields, and not here.
  await expect(card).not.toContainText('mm')
  // Beside the panel, not over the fields it is about.
  const [over, panel] = [await card.boundingBox(), await properties.boundingBox()]
  expect(over!.x + over!.width).toBeLessThanOrEqual(panel!.x)
  // One that turns counts its landing too.
  await objectRows(page).filter({ hasText: 'Stair, L-shaped' }).click()
  await expect(card).toHaveCount(0)
  await about.hover()
  await expect(card.getByText('Steps before turn', { exact: true })).toBeVisible()
  await expect(card).toContainText('the one onto the landing counted')
  // How it is drawn on the plan is apart from what it measures.
  const plan = properties.locator('.section').filter({ has: page.getByRole('button', { name: 'On the plan', exact: true }) })
  await expect(plan.locator('.field')).toHaveCount(2)
  await expect(plan).toContainText('Number the steps')
  await expect(plan).toContainText('Break line after step')
  // Nothing of the kind for a wall.
  await objectRows(page).filter({ hasText: 'Wall' }).first().click()
  await expect(about).toHaveCount(0)
})

test('the 3D goes from one level to the next without drawing the building where it is not, while it is raised again', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'house.opencalque', house())
  await page.keyboard.press('F3')
  const view = page.locator('.stage-3d')
  await expect(view.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
  await expect.poll(() => inked(page, '.stage-3d canvas'), { timeout: 15000 }).toBeGreaterThan(50)
  await page.waitForTimeout(1000)
  // Every picture drawn as it goes up a level and back, a small copy of each: none but the one it
  // left and the one it came to (drawn from the new level before the building was raised for it,
  // the building jumped by the height between the floors for as long as that took).
  for (const key of ['PageUp', 'PageDown']) {
    await page.evaluate(() => {
      const w = window as any
      w.shots = []
      w.recording = true
      const canvas = document.querySelector<HTMLCanvasElement>('.stage-3d > canvas')!
      const step = () => {
        if (!w.recording) return
        const copy = document.createElement('canvas')
        ;[copy.width, copy.height] = [160, Math.round((160 * canvas.height) / Math.max(1, canvas.width))]
        copy.getContext('2d')!.drawImage(canvas, 0, 0, copy.width, copy.height)
        const url = copy.toDataURL()
        if (w.shots.at(-1) !== url) w.shots.push(url)
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
    await page.keyboard.press(key)
    await expect(view.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
    await page.waitForTimeout(1200)
    const shots = await page.evaluate(() => {
      const w = window as any
      w.recording = false
      return w.shots as string[]
    })
    expect(new Set(shots).size, key).toBeLessThanOrEqual(2)
  }
})

test('the 3D of a plan with nothing that stands up says so in its middle, and its button goes back to draw walls', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await page.locator('.mode-switch').getByRole('button', { name: '3D', exact: true }).click()
  const stage = page.locator('.stage-3d')
  await expect(stage).toBeVisible()
  await expect(stage.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
  const empty = stage.locator('.stage-empty')
  await expect(empty).toContainText('Nothing to see in 3D yet')
  await page.screenshot({ path: test.info().outputPath('3d-empty.png') })
  await empty.getByRole('button', { name: 'Draw walls' }).click()
  await expect(stage).toBeHidden()
  await expect(page.locator('.mode-switch').getByRole('button', { name: '2D', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.toolbar .icon-button.active').first()).toHaveAttribute('title', /^Wall/)
})

test('the 3D gone into again frames the plan when its eye sees none of it, and leaves an eye that sees some of it where it was', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const mode = (name: string) => page.locator('.mode-switch').getByRole('button', { name, exact: true }).click()
  const stage = page.locator('.stage-3d')
  const view = stage.locator('canvas')
  // Moved about while the plan is empty, as one looks for something there: its eye is kept, looking at nothing.
  await mode('3D')
  await expect(stage.locator('.stage-empty')).toBeVisible({ timeout: 15000 })
  const b = (await view.boundingBox())!
  await page.mouse.move(b.x + 200, b.y + 200)
  await page.mouse.wheel(0, -300)
  await page.mouse.down()
  await page.mouse.move(b.x + 300, b.y + 250, { steps: 2 })
  await page.mouse.up()
  // A room drawn, the 3D gone into again shows it all, not the empty ground that eye looked at.
  await mode('2D')
  const box = (await canvas(page).boundingBox())!
  await page.keyboard.press('w')
  for (const [x, y] of [[300, 200], [700, 200], [700, 500], [300, 500], [300, 200]]) await page.mouse.click(box.x + x, box.y + y)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await mode('3D')
  await expect(stage.locator('.stage-loader')).toHaveCount(0, { timeout: 15000 })
  await expect(stage.locator('.stage-empty')).toHaveCount(0)
  await page.waitForTimeout(1000)
  // As far as See it all puts it: the picture the same once the pointer has left the button it lights.
  const entered = await view.screenshot()
  await stage.getByRole('button', { name: 'See it all' }).click()
  await page.mouse.move(b.x - 100, b.y + 100)
  await page.waitForTimeout(1000)
  expect((await view.screenshot()).equals(entered)).toBe(true)
  // Turned round it, the room still in sight: gone into again, it is seen as it was left, not framed again.
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + 150, b.y + b.height / 2, { steps: 2 })
  await page.mouse.up()
  await page.waitForTimeout(1000)
  const turned = await view.screenshot()
  await mode('2D')
  await mode('3D')
  await page.waitForTimeout(1000)
  expect((await view.screenshot()).equals(turned)).toBe(true)
})
