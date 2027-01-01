import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, drawWall, failOnErrors, librarySection, objectRows, openEditor, pickIn, recordSaves, startWith } from './support'

/**
 * Materials, the walls made of them, and tables of quantities, as people use them
 * in the editor. What a test checks is read back from the saved drawing.
 */

failOnErrors()

/** The drawing as it was saved last. */
async function saved(page: Page) {
  await page.keyboard.press('Control+s')
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
}

test('gives walls a material picked from the list, those that ship among them, each with its swatch, or a new one made from it, several at once', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  await drawWall(page, [300, 300], [700, 300])
  await objectRows(page).first().click()
  const material = page.locator('.field', { has: page.locator('span:text-is("Material")') }).locator('.material-choice > button')
  const thickness = page.locator('.field', { has: page.locator('span:text-is("Thickness")') }).locator('input')
  const list = page.locator('.material-menu')
  await thickness.fill('300')
  await thickness.press('Enter')
  // Not specified to begin with. A name no material has: the + makes one, and gives it to the wall.
  await expect(material).toHaveText('Not specified')
  await material.click()
  await page.getByPlaceholder('Find a material…').fill('Wattle')
  await expect(list.locator('.hint')).toHaveText('No material by that name: the + makes one.')
  await list.getByRole('button', { name: 'New material “Wattle”' }).click()
  let doc = await saved(page)
  const wattle = Object.values(doc.materials).find((m: any) => m.name === 'Wattle') as { id: string }
  let walls = Object.values(doc.nodes).filter((n: any) => n.type === 'wall') as { material?: string; thickness: number }[]
  expect(walls[0]).toMatchObject({ material: wattle.id, thickness: 300 })

  // Another wall, of the default material: selected with the first, both are given one that ships, found by part of its name.
  await drawWall(page, [300, 450], [700, 450])
  await page.keyboard.press('Control+a')
  await expect(material).toHaveText('Mixed')
  await material.click()
  // Not specified first, then the drawing's own, then those that ship, each with its swatch.
  await expect(list.locator('.color-option').nth(0)).toHaveText('Not specified')
  await expect(list.locator('.color-option').nth(1)).toHaveText('Wattle')
  await expect(list.locator('.color-option').nth(2)).toHaveText('Concrete')
  await page.getByPlaceholder('Find a material…').fill('bri')
  await page.keyboard.press('Enter')
  await expect(list).toHaveCount(0)
  doc = await saved(page)
  walls = Object.values(doc.nodes).filter((n: any) => n.type === 'wall') as typeof walls
  // Picked, it came into the drawing, under its own id, as it ships.
  expect(walls.map((wall) => wall.material)).toEqual(['brick', 'brick'])
  expect(doc.materials.brick).toMatchObject({ name: 'Brick', pattern: { kind: 'Lines' } })

  // In the Materials panel: the drawing's own materials of no family (Custom) first, then each family, the drawing's own first in it, then those that ship.
  const panel = page.locator('[data-panel="materials"]')
  const rows = panel.locator('.row.material')
  const row = (name: string) => rows.filter({ has: page.locator('.material-name', { hasText: new RegExp(`^${name}$`) }) })
  const heads = panel.locator('.material-group-head')
  await expect(heads.nth(0)).toContainText('Custom')
  await expect(rows.nth(0)).toContainText('Wattle')
  await expect(heads.nth(1)).toContainText('Masonry')
  // Neither how many walls and floors are made of each, nor how many a family holds, nor a bin on each row: deleting one is in its settings.
  await expect(row('Brick').locator('.uses')).toHaveCount(0)
  await expect(heads.nth(1)).toHaveText('Masonry')
  await expect(rows.getByRole('button', { name: 'Delete this material' })).toHaveCount(0)
  await expect(rows.nth(1)).toContainText('Brick')
  await expect(rows.nth(2)).toContainText('Concrete')
  // A family folds.
  await heads.nth(1).click()
  await expect(row('Brick')).toHaveCount(0)
  await heads.nth(1).click()
  await expect(row('Brick')).toHaveCount(1)
  // Only those something is made of: the two walls are of brick, nothing of the default or of wattle any more.
  await panel.getByRole('tab', { name: 'In use' }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Brick')
  await panel.getByRole('tab', { name: 'All' }).click()
  const all = await rows.count()
  // Searched by name, in a field its magnifier opens.
  await panel.getByRole('button', { name: 'Search the materials…' }).click()
  await panel.locator('.panel-search').fill('bri')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Brick')
  await panel.locator('.panel-search').press('Escape')
  await panel.locator('.panel-search').press('Escape')
  await expect(rows).toHaveCount(all)
  // A click anywhere on a material's row shows its settings in the panel, in place of the list.
  await row('Wattle').click()
  await expect(panel.locator('.drill-title')).toHaveText('Wattle')
  // Drawn as it is, above its settings.
  await expect(panel.locator('.material-preview .hatch-preview')).toBeVisible()
  await expect(rows).toHaveCount(0)
  await panel.locator('.field', { hasText: 'Name' }).locator('input').fill('Wattle and daub')
  await panel.locator('.field', { hasText: 'Name' }).locator('input').press('Enter')
  await expect(panel.locator('.drill-title')).toHaveText('Wattle and daub')
  // Its fill and its hatch, each under its heading: the opacity is the hatch's.
  await expect(panel.locator('.settings-heading')).toHaveText(['Fill', 'Hatch'])
  // Its pattern is chosen from a list showing each by its picture and its name, which says what it looks like; None takes it away.
  const pattern = panel.locator('.field', { hasText: 'Pattern' }).locator('.select')
  await pickIn(page, pattern, 'Pebbles')
  await expect(pattern).toContainText('Pebbles')
  // How see-through its strokes are is in their colour: no opacity apart.
  await expect(panel.locator('.field', { hasText: 'Weight' })).toHaveCount(1)
  await expect(panel.locator('.field', { hasText: 'Opacity' })).toHaveCount(0)
  await pickIn(page, pattern, 'None')
  await expect(panel.locator('.field', { hasText: 'Weight' })).toHaveCount(0)
  // No family to choose: made in the drawing, it is among the custom ones.
  await expect(panel.locator('.field', { hasText: 'Family' })).toHaveCount(0)
  // The arrow at the top goes back to the list.
  await panel.locator('.drill-back').click()
  const custom = panel.locator('.material-group', { has: page.locator('.material-group-head', { hasText: 'Custom' }) })
  await expect(custom.locator('.row.material').first()).toContainText('Wattle and daub')

  // One of the library is not changed: duplicated, the copy is the drawing's own, to change.
  await row('Glass').click()
  await expect(panel.locator('.field', { hasText: 'Name' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Duplicate to edit' }).click()
  await panel.locator('.field', { hasText: 'Name' }).locator('input').fill('Float glass')
  await panel.locator('.field', { hasText: 'Name' }).locator('input').press('Enter')
  doc = await saved(page)
  expect(doc.materials.glass).toBeUndefined()
  expect(Object.values<any>(doc.materials).find((material) => material.name === 'Float glass')).toMatchObject({ pattern: { kind: 'Glass' } })
})

test('lists the shapes marked in a table of areas, added or taken away, with what is left', async ({ page }) => {
  await startWith(page, { snapToGrid: false, snapToObjects: false })
  await recordSaves(page)
  await openEditor(page)
  const shape = (id: string, name: string, order: string, more: object) => ({ id, name, order, parent: 'page_1', layer: 'layer_1', ...more })
  const plan = drawing({
    a: shape('a', 'Building', 'a1', { type: 'rect', x: 0, y: 0, width: 5800, height: 3500 }),
    b: shape('b', 'Shaft', 'a2', { type: 'rect', x: 1000, y: 1000, width: 1200, height: 750 }),
    c: shape('c', 'Edge', 'a3', { type: 'line', a: { x: 0, y: 4000 }, b: { x: 5800, y: 4000 } }),
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(3)
  const counted = page.locator('[data-panel="properties"] .field', { has: page.locator('span:text-is("Area table")') })
  const count = async (row: string, how: string) => {
    await objectRows(page).filter({ hasText: row }).click()
    await counted.getByRole('combobox').click()
    await page.getByRole('option', { name: how }).click()
    await expect(counted).toContainText(how)
  }
  // A line closes nothing: there is no area of it to count.
  await objectRows(page).filter({ hasText: 'Edge' }).click()
  await expect(counted).toHaveCount(0)
  await count('Building', 'Add it')
  await count('Shaft', 'Take it away')
  await page.screenshot({ path: test.info().outputPath('area-marked.png') })

  await page.getByTitle('Object library: stairs, furniture and every other object').click()
  await librarySection(page, 'Tables of quantities').click()
  await page.screenshot({ path: test.info().outputPath('area-library.png') })
  await page.locator('.warehouse-card', { has: page.locator('strong', { hasText: 'Areas added and taken away' }) }).click()
  const box = (await canvas(page).boundingBox())!
  await page.mouse.move(box.x + 450, box.y + 120, { steps: 4 })
  await page.mouse.click(box.x + 450, box.y + 120)
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Table of quantities/)
  await page.screenshot({ path: test.info().outputPath('area-table.png') })
  const doc = await saved(page)
  expect([doc.nodes.a.counted, doc.nodes.b.counted, doc.nodes.c.counted]).toEqual(['add', 'less', undefined])
  const table = Object.values<any>(doc.nodes).find((n) => n.type === 'table')
  expect(table).toMatchObject({ schedule: 'areas', title: 'Areas added and taken away' })
  // Not counted again, it is no longer said to be anything.
  await count('Shaft', 'Not counted')
  expect((await saved(page)).nodes.b.counted).toBeUndefined()
})

test('gives a floor a material, and places a table of quantities that counts the floors and follows the drawing', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const wall = (id: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order: `a${id}`, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 })
  const plan = drawing(
    {
      ...Object.fromEntries(
        [wall('1', [0, 0], [5000, 0]), wall('2', [5000, 0], [5000, 4000]), wall('3', [5000, 4000], [0, 4000]), wall('4', [0, 4000], [0, 0])].map((w) => [w.id, w]),
      ),
      // Given a fill of its own before, as rooms could be.
      r: { id: 'r', type: 'room', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Living room', x: 2500, y: 2000, style: { fill: '#ff0000', stroke: '#333333' } },
    },
    { version: 2, materials: { oak: { id: 'oak', name: 'Oak', fill: '#d9b98c' } } },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(5)
  await objectRows(page).filter({ hasText: 'Living room' }).click()
  await expect(page.locator('[data-panel="properties"] .fill-field')).toHaveCount(1)
  await page.locator('.field', { has: page.locator('span:text-is("Floor")') }).locator('.material-choice > button').click()
  // Every material there is, the library's too, in a list no taller than a long list of choices, which scrolls.
  expect((await page.locator('.material-menu').boundingBox())!.height).toBeLessThanOrEqual(362)
  await page.locator('.material-menu .color-option').filter({ hasText: /^Oak$/ }).click()
  // Its look is now the material's, as a wall's is: its own fill went, and there is none to set.
  await expect(page.locator('[data-panel="properties"] .fill-field')).toHaveCount(0)

  await page.getByTitle('Object library: stairs, furniture and every other object').click()
  await librarySection(page, 'Tables of quantities').click()
  await expect(page.locator('.warehouse-card strong')).toHaveText(['Objects placed', 'Floor areas by material', 'Rooms', 'Walls by material', 'Doors and windows', 'Openings', 'Areas added and taken away', 'What controls what', 'Circuits and power balance', 'Single-line diagram'])
  await page.locator('.warehouse-card', { has: page.locator('strong', { hasText: 'Floor areas by material' }) }).click()
  const box = (await canvas(page).boundingBox())!
  await page.mouse.move(box.x + 650, box.y + 150, { steps: 4 })
  await page.mouse.click(box.x + 650, box.y + 150)
  // Put down once, and selected to be set up.
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Table of quantities/)
  await page.locator('.table-columns').getByRole('radiogroup', { name: 'Rooms' }).getByRole('radio', { name: 'Yes' }).click()

  const doc = await saved(page)
  const table = Object.values(doc.nodes).find((n: any) => n.type === 'table') as Record<string, any>
  // Its numbers are written as the drawing writes them, and its words leave the unit to it.
  expect(table).toMatchObject({ schedule: 'floors', title: 'Floor areas by material', columns: ['material', 'rooms', 'area'], language: 'en' })
  expect(table.system).toBeUndefined()
  expect(table.labels).toMatchObject({ material: 'Material', area: 'Area ({unit})', total: 'Total' })
  expect(doc.nodes.r.material).toBe('oak')
  expect(doc.nodes.r.style).toEqual({ stroke: '#333333' })
  // Not specified again: a floor has no hatch of its own to set either.
  await objectRows(page).filter({ hasText: 'Living room' }).click()
  await page.locator('.field', { has: page.locator('span:text-is("Floor")') }).locator('.material-choice > button').click()
  await page.locator('.material-menu .color-option').filter({ hasText: /^Not specified$/ }).click()
  await expect(page.locator('[data-panel="properties"] .field', { has: page.locator('span:text-is("Floor")') })).toContainText('Not specified')
  await expect(page.locator('[data-panel="properties"] .fill-field')).toHaveCount(0)

  const after = await saved(page)
  expect(after.nodes.r.material).toBeUndefined()
  // No default material: the wall tool draws walls of the material last chosen in its bar, those drawn before keeping theirs.
  await expect(page.locator('[data-panel="materials"]').getByRole('radiogroup')).toHaveCount(0)
  const before = Object.values<any>(after.nodes).filter((n) => n.type === 'wall').map((n) => n.material)
  await page.keyboard.press('w')
  await page.locator('.quickbar .material-choice > button').click()
  await page.locator('.material-menu .color-option').filter({ hasText: /^Oak$/ }).click()
  const stage = (await canvas(page).boundingBox())!
  await page.mouse.click(stage.x + 150, stage.y + 650)
  await page.mouse.click(stage.x + 450, stage.y + 650)
  await page.keyboard.press('Escape')
  const drawn = await saved(page)
  expect(drawn.settings?.defaults).toBeUndefined()
  const walls = Object.values<any>(drawn.nodes).filter((n) => n.type === 'wall')
  expect(walls.slice(0, before.length).map((n) => n.material)).toEqual(before)
  expect(walls.at(-1).material).toBe('oak')
})

test('writes the numbers of a drawing opened as the preferences say, the rooms and tables placed before following them', async ({ page }) => {
  await startWith(page, { unit: 'ft', decimal: ',' })
  await recordSaves(page)
  await openEditor(page)
  const wall = (id: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order: `a${id}`, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 })
  // A room and a table placed by 1.3, each writing its numbers its own way, and the unit in the table's words.
  const plan = drawing({
    ...Object.fromEntries([wall('1', [0, 0], [5000, 0]), wall('2', [5000, 0], [5000, 4000]), wall('3', [5000, 4000], [0, 4000]), wall('4', [0, 4000], [0, 0])].map((w) => [w.id, w])),
    r: { id: 'r', type: 'room', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Living room', x: 2500, y: 2000, system: 'metric', decimal: '.' },
    t: { id: 't', type: 'table', parent: 'page_1', layer: 'layer_1', order: 'a6', x: 7000, y: 0, schedule: 'rooms', system: 'metric', labels: { name: 'Name', area: 'Area (m²)' } },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const save = async () => {
    const count: number = await page.evaluate(() => (window as any).saves.length)
    await page.keyboard.press('Control+s')
    await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(count + 1)
    return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
  }
  const doc = await save()
  expect(doc.settings).toEqual({ system: 'imperial', decimal: ',' })
  expect(doc.nodes.r.system).toBeUndefined()
  expect(doc.nodes.r.decimal).toBeUndefined()
  expect(doc.nodes.t.system).toBeUndefined()
  expect(doc.nodes.t.labels).toEqual({ name: 'Name', area: 'Area ({unit})' })
  // Units are no setting of the drawing's, nor of a room's.
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Drawing settings')
  await page.keyboard.press('Enter')
  const window = page.getByRole('dialog', { name: 'Drawing settings' })
  await expect(window.locator('.pref-field', { hasText: 'Decimal mark' })).toHaveCount(0)
  await window.getByRole('button', { name: 'Done' }).click()
  await objectRows(page).filter({ hasText: 'Living room' }).click()
  await expect(page.locator('.field', { has: page.locator('span:text-is("Area in")') })).toHaveCount(0)
  // Lengths in metres, it is written in m² again.
  await page.keyboard.press('Control+,')
  await pickIn(page, page.getByRole('combobox', { name: 'Unit' }), 'Metres (m)')
  await page.keyboard.press('Escape')
  expect((await save()).settings).toEqual({ decimal: ',' })
})

test('selects the walls of one material and thickness, then every wall of that material', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  const wall = (id: string, a: [number, number], b: [number, number], thickness: number, material?: string) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order: `a${id}`, name: `Wall ${id}`, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness, ...(material ? { material } : {}) })
  const plan = drawing(
    Object.fromEntries([wall('1', [0, 0], [5000, 0], 200, 'brick'), wall('2', [5000, 0], [5000, 4000], 200, 'brick'), wall('3', [5000, 4000], [0, 4000], 300, 'brick'), wall('4', [0, 4000], [0, 0], 200)].map((w) => [w.id, w])),
    { version: 2, materials: { brick: { id: 'brick', name: 'Brick', fill: '#efc7b4' } } },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const selected = page.locator('[data-panel="objects"] .row.selected')
  await objectRows(page).filter({ hasText: 'Wall 1' }).click()
  await page.keyboard.press('Control+Shift+a')
  // The list shows what is on top first.
  await expect(selected).toHaveText([/Wall 2/, /Wall 1/])
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Select all of the same material')
  await page.keyboard.press('Enter')
  await expect(selected).toHaveText([/Wall 3/, /Wall 2/, /Wall 1/])
})

test('shows a material of a drawing made before, whose pattern was scaled and turned, at the sizes it is drawn at', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  // Made before patterns carried their sizes: planks 120 mm wide, turned.
  const plan = drawing({}, { version: 8, materials: { oak: { id: 'oak', name: 'Oak', fill: '#d9b98c', pattern: { kind: 'Planks', spacing: 120, angle: 90 } } } })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await page.locator('.rail-tab[title="Materials"]').click()
  const panel = page.locator('[data-panel="materials"]')
  await panel.locator('.row.material').filter({ has: page.locator('.material-name', { hasText: /^Oak$/ }) }).click()
  // Planks of 1200 by 150 drawn 120 mm wide: 960 long, and turned a quarter.
  await expect(panel.locator('.pattern-choice')).toContainText('Staggered rows')
  await expect(panel.locator('.field', { hasText: 'Length' }).locator('input')).toHaveValue(/960/)
  await expect(panel.locator('.field', { hasText: 'Course' }).locator('input')).toHaveValue(/120/)
  await expect(panel.locator('.field', { hasText: 'Angle' }).locator('input')).toHaveValue(/90/)
  // Changed, it carries its sizes, and the scale and the turn of before go.
  await panel.locator('.field', { hasText: 'Length' }).locator('input').fill('1000')
  await panel.locator('.field', { hasText: 'Length' }).locator('input').press('Enter')
  const doc = await saved(page)
  expect(doc.materials.oak.pattern).toEqual({ kind: 'Planks', family: { type: 'bond', length: 1000, height: 120, offset: 1 / 3, angle: 90 } })
})

test('shows a material of the library without changing it, and duplicates it to make one to change', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  // Oak parquet, made red by a file.
  const plan = drawing({}, { materials: { 'oak-parquet': { id: 'oak-parquet', name: 'Oak parquet', fill: '#ff0000', pattern: { kind: 'Planks' } } } })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await page.locator('.rail-tab[title="Materials"]').click()
  const panel = page.locator('[data-panel="materials"]')
  await panel.locator('.row.material').filter({ has: page.locator('.material-name', { hasText: /^Oak parquet$/ }) }).click()
  // Of the library: its look is shown, nothing to change it with, not even its name.
  await expect(panel.locator('.field', { hasText: 'Pattern' })).toContainText('Staggered rows')
  await expect(panel.locator('input')).toHaveCount(0)
  await expect(panel.locator('.pattern-choice')).toHaveCount(0)
  // Changed by the file, it is put back as it comes.
  await panel.getByRole('button', { name: 'Reset' }).click()
  await expect(panel.getByRole('button', { name: 'Reset' })).toHaveCount(0)
  await expect(panel.locator('.field', { hasText: 'Color' })).toContainText('#dcc095')
  // In the drawing, it is still the library's: nothing to delete, which would read as deleting it from the library.
  await expect(panel.getByRole('button', { name: 'Delete' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Duplicate to edit' }).click()
  // The copy is the drawing's own: changed, and deleted, as any of its own.
  await expect(panel.locator('.drill-title')).toHaveText('Oak parquet (copy)')
  await expect(panel.locator('.field', { hasText: 'Name' }).locator('input')).toHaveValue('Oak parquet (copy)')
  await expect(panel.locator('.pattern-choice')).toContainText('Staggered rows')
  await expect(panel.getByRole('button', { name: 'Reset' })).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Delete' })).toHaveCount(1)
  const doc = await saved(page)
  expect(doc.materials['oak-parquet']).toMatchObject({ fill: '#dcc095', pattern: { kind: 'Planks' } })
  const copy = Object.values<any>(doc.materials).find((material) => material.name === 'Oak parquet (copy)')
  expect(copy).toMatchObject({ fill: '#dcc095', pattern: { kind: 'Planks' } })
})

test('lays a picture as the pattern of a material, sized, its rows moved along, kept in the file', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  await page.locator('.rail-tab[title="Materials"]').click()
  const panel = page.locator('[data-panel="materials"]')
  await panel.getByRole('button', { name: 'Add a material' }).click()
  // A picture is the last choice of the list of patterns: it asks for the file.
  const chooser = page.waitForEvent('filechooser')
  await pickIn(page, panel.locator('.pattern-choice'), 'Picture…')
  const red = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
  await (await chooser).setFiles({ name: 'marble.png', mimeType: 'image/png', buffer: Buffer.from(red, 'base64') })
  await expect(panel.locator('.pattern-choice')).toContainText('Picture')
  // No colour nor weight of strokes: its size, kept in proportion, its rows, its angle, how see-through it is.
  await expect(panel.locator('.field', { hasText: 'Weight' })).toHaveCount(0)
  await panel.locator('.field', { hasText: 'Width' }).locator('input').fill('500')
  await panel.locator('.field', { hasText: 'Width' }).locator('input').press('Enter')
  await expect(panel.locator('.field', { hasText: 'Height' }).locator('input')).toHaveValue(/500/)
  await pickIn(page, panel.locator('.field', { hasText: 'Offset' }).locator('.select'), 'Half')
  const doc = await saved(page)
  const material = Object.values<any>(doc.materials).find((one) => one.pattern?.family?.type === 'picture')
  expect(material.pattern).toMatchObject({ kind: 'Picture', family: { type: 'picture', width: 500, height: 500, offset: 0.5, angle: 0 } })
  // Its picture goes in the file with it, which says the version that knows pictures as patterns.
  expect(doc.assets[material.pattern.family.asset]).toMatchObject({ mime: expect.stringMatching(/^image\//) })
  expect(doc.version).toBe(9)
})

test('takes a material for a floor from a wall with the eyedropper beside its choice, and deletes a material for another', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const wall = (id: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order: `a${id}`, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 300, material: 'clay' })
  const plan = drawing(
    {
      ...Object.fromEntries([wall('1', [0, 0], [5000, 0]), wall('2', [5000, 0], [5000, 4000]), wall('3', [5000, 4000], [0, 4000]), wall('4', [0, 4000], [0, 0])].map((w) => [w.id, w])),
      r: { id: 'r', type: 'room', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Living room', x: 2500, y: 2000 },
    },
    { materials: { clay: { id: 'clay', name: 'Clay', fill: '#c98f6d' }, lime: { id: 'lime', name: 'Lime', fill: '#eeeedd' } } },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await objectRows(page).filter({ hasText: 'Living room' }).click()
  const choice = page.locator('[data-panel="properties"] .field', { has: page.locator('span:text-is("Floor")') })
  // Its list hangs against its field, not at the top of the window.
  await choice.locator('.material-choice > button').click()
  const field = (await choice.locator('.material-choice > button').boundingBox())!
  const list = (await page.locator('.material-menu').boundingBox())!
  expect(Math.min(Math.abs(list.y - (field.y + field.height)), Math.abs(list.y + list.height - field.y))).toBeLessThan(12)
  await page.keyboard.press('Escape')
  // The eyedropper beside it takes the material of the wall clicked.
  await choice.getByRole('button', { name: /Take the material of another wall or floor/ }).click()
  const at = await drawingOnScreen(page)
  const [x, y] = at(2500, 0)
  // Over a wall, it says which material it would take, above the pointer; over nothing, nothing.
  await page.mouse.move(x, y)
  await expect(page.locator('.eyedropped')).toHaveText('Clay')
  expect((await page.locator('.eyedropped').boundingBox())!.y).toBeLessThan(y)
  const stage = (await page.locator('.stage canvas.canvas').boundingBox())!
  await page.mouse.move(stage.x + 12, stage.y + stage.height - 120)
  await expect(page.locator('.eyedropped')).toHaveCount(0)
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
  // Gone with the tool.
  await expect(page.locator('.eyedropped')).toHaveCount(0)
  let doc = await saved(page)
  expect(doc.nodes.r.material).toBe('clay')
  // Deleting Clay asks what is made of it is made of instead: Lime, and nothing keeps a copy of Clay.
  await page.locator('.rail-tab[title="Materials"]').click()
  const panel = page.locator('[data-panel="materials"]')
  await panel.locator('.row.material').filter({ has: page.locator('.material-name', { hasText: /^Clay$/ }) }).click()
  await panel.getByRole('button', { name: 'Delete' }).click()
  const question = page.getByRole('alertdialog')
  await expect(question).toContainText('4 walls are made of it. One floor is made of it.')
  await pickIn(page, question.locator('.select'), 'Lime')
  await question.getByRole('button', { name: 'Delete' }).click()
  doc = await saved(page)
  expect(doc.materials.clay).toBeUndefined()
  expect(Object.values<any>(doc.nodes).filter((n) => n.type === 'wall').map((n) => n.material)).toEqual(['lime', 'lime', 'lime', 'lime'])
  expect(doc.nodes.r.material).toBe('lime')
  expect(doc.nodes.r.style).toBeUndefined()
})

test('drags a material from its panel onto a wall or a shape, showing it there while it is dragged', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const box = (await canvas(page).boundingBox())!
  await drawWall(page, [300, 300], [700, 300])
  await page.keyboard.press('r')
  await page.mouse.click(box.x + 300, box.y + 450)
  await page.mouse.click(box.x + 500, box.y + 550)
  await page.keyboard.press('Escape')
  await page.keyboard.press('v')
  await page.locator('.rail-tab[title="Materials"]').click()
  const panel = page.locator('[data-panel="materials"]')
  const row = (name: string) => panel.locator('.row.material').filter({ has: page.locator('.material-name', { hasText: new RegExp(`^${name}$`) }) })
  const drag = async (name: string, to: [number, number], end: 'drop' | 'escape' = 'drop') => {
    await row(name).scrollIntoViewIfNeeded()
    const from = (await row(name).boundingBox())!
    await page.mouse.move(from.x + 40, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 10 })
    // Its thumbnail and its name go with the pointer.
    await expect(page.locator('.carried-material')).toContainText(name)
    if (end === 'escape') await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(page.locator('.carried-material')).toHaveCount(0)
  }

  // On a wall: it is made of it, the material coming into the drawing as it ships.
  await drag('Concrete', [500, 300])
  let doc = await saved(page)
  const wall = () => Object.values<any>(doc.nodes).find((n) => n.type === 'wall')
  const rect = () => Object.values<any>(doc.nodes).find((n) => n.type === 'rect')
  expect(wall().material).toBe('concrete')
  expect(doc.materials.concrete).toMatchObject({ name: 'Concrete', pattern: { kind: 'Concrete' } })
  // On a shape: it takes its look, a fill and a pattern.
  await drag('Glass', [300, 500])
  doc = await saved(page)
  expect(rect().style).toMatchObject({ fill: '#e4f1f6', pattern: { kind: 'Glass' } })
  // Let go on nothing, or Escape on the way: nothing changes.
  await drag('Brick', [150, 150])
  await drag('Brick', [500, 300], 'escape')
  doc = await saved(page)
  expect(wall().material).toBe('concrete')
  expect(doc.materials.brick).toBeUndefined()
  // One step to undo.
  await page.keyboard.press('Control+z')
  doc = await saved(page)
  expect(rect().style?.pattern).toBeUndefined()
  // Through a group: grouped, the wall under the pointer still takes it.
  await objectRows(page).filter({ hasText: 'Wall' }).click()
  await page.keyboard.press('Control+g')
  await page.keyboard.press('Escape')
  await drag('Steel', [500, 300])
  doc = await saved(page)
  expect(Object.values<any>(doc.nodes).some((n) => n.type === 'group')).toBe(true)
  expect(wall().material).toBe('steel')
  // On a room, anywhere on its floor, not only on its name.
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await drawWall(page, [300, 200], [700, 200])
  await drawWall(page, [700, 200], [700, 500])
  await drawWall(page, [700, 500], [300, 500])
  await drawWall(page, [300, 500], [300, 200])
  await expect(objectRows(page).filter({ hasText: /Room/ })).toHaveCount(1)
  await drag('Oak parquet', [400, 260])
  doc = await saved(page)
  expect(Object.values<any>(doc.nodes).find((n) => n.type === 'room').material).toBe('oak-parquet')
  // A click without moving still shows its settings.
  await row('Brick').click()
  await expect(panel.locator('.drill-title')).toHaveText('Brick')
  // Its picture there is dragged as its row is.
  const preview = (await panel.locator('.material-preview').boundingBox())!
  await page.mouse.move(preview.x + 40, preview.y + 30)
  await page.mouse.down()
  await page.mouse.move(box.x + 400, box.y + 260, { steps: 10 })
  await expect(page.locator('.carried-material')).toContainText('Brick')
  await page.mouse.up()
  doc = await saved(page)
  expect(Object.values<any>(doc.nodes).find((n) => n.type === 'room').material).toBe('brick')
  // The click that ends the drag leaves the settings shown.
  await expect(panel.locator('.drill-title')).toHaveText('Brick')
})

test('takes off the hatch a floor drew of its own when a material is dropped on it, as drawings made before materials hatched floors', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const wall = (id: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order: `a${id}`, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 })
  const plan = drawing({
    ...Object.fromEntries([wall('1', [0, 0], [5000, 0]), wall('2', [5000, 0], [5000, 4000]), wall('3', [5000, 4000], [0, 4000]), wall('4', [0, 4000], [0, 0])].map((w) => [w.id, w])),
    // Its floor hatched with planks by a modifier of its own.
    r: { id: 'r', type: 'room', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Living room', x: 2500, y: 2000, modifiers: [{ type: 'hatch', frame: { x: 0, y: 0 }, params: { pattern: 'Planks', spacing: 180 } }] },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const box = (await canvas(page).boundingBox())!
  await page.locator('.rail-tab[title="Materials"]').click()
  const row = page.locator('[data-panel="materials"] .row.material').filter({ has: page.locator('.material-name', { hasText: /^Tiles$/ }) })
  await row.scrollIntoViewIfNeeded()
  const from = (await row.boundingBox())!
  // On the floor, away from the room's name: the middle of the window, where the plan opens, is on it.
  await page.mouse.move(from.x + 40, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 60, { steps: 10 })
  await page.mouse.up()
  const doc = await saved(page)
  expect(doc.nodes.r.material).toBe('tiles')
  expect(doc.nodes.r.modifiers).toBeUndefined()
})

test('puts down a column, a tool beside Wall and Lintel, of the material the wall tool draws walls of, which its Properties change as a wall\'s', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const material = page.locator('.field', { has: page.locator('span:text-is("Material")') }).locator('.material-choice > button')
  // The wall tool's material: Concrete, which ships.
  await page.keyboard.press('w')
  await material.click()
  await page.getByPlaceholder('Find a material…').fill('concr')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  // Column, in the list of the Wall button beside Lintel: a click puts one down where it is.
  await page.locator('.toolbar').getByRole('button', { name: /^Wall, Lintel, Railing, Column/ }).click()
  await page.getByRole('menuitem', { name: /^Column/ }).click()
  await expect(page.locator('.hint-bar')).toContainText('Click where the column goes')
  const box = (await canvas(page).boundingBox())!
  await page.mouse.move(box.x + 400, box.y + 300)
  await page.mouse.click(box.x + 420, box.y + 320)
  await page.keyboard.press('Escape')
  let doc = await saved(page)
  const columns = () => Object.values(doc.nodes).filter((n: any) => n.type === 'parametric' && n.kind === 'arch.column') as { id: string; material?: string }[]
  expect(columns()).toHaveLength(1)
  expect(columns()[0].material).toBe('concrete')
  // Selected, its Material is the wall's field, and changes it.
  await objectRows(page).filter({ hasText: 'Column' }).first().click()
  await expect(material).toHaveText('Concrete')
  await material.click()
  await page.getByPlaceholder('Find a material…').fill('bri')
  await page.keyboard.press('Enter')
  doc = await saved(page)
  expect(columns()[0].material).toBe('brick')
})
