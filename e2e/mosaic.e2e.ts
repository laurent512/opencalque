import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

/** A mosaic: pictures laid out in its cells, arranged to suit them, one dragged in from the plan, put elsewhere in it, and one dropped on it from outside. */

failOnErrors()

/** A picture of `width` × `height` pixels, of one colour with its name in the middle, as an SVG asset. */
const picture = (id: string, width: number, height: number, colour: string) => ({
  id,
  mime: 'image/svg+xml',
  width,
  height,
  data: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${colour}"/><circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 3}" fill="white" opacity="0.6"/><text x="${width / 2}" y="${height / 2}" font-size="${Math.min(width, height) / 4}" text-anchor="middle" dominant-baseline="middle">${id}</text></svg>`,
  ).toString('base64'),
})

/** The drawing as it is saved now. */
async function saved(page: Page): Promise<any> {
  const count = await page.evaluate(() => (window as any).saves.length)
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(count + 1)
  return JSON.parse(await page.evaluate(() => (window as any).saves.at(-1)))
}

const piecesOf = (doc: any, mosaic: string) =>
  Object.values(doc.nodes)
    .filter((node: any) => node.parent === mosaic)
    .sort((a: any, b: any) => (a.order < b.order ? -1 : 1))
    .map((node: any) => node.id)

test('lays out pictures in a mosaic, arranges them, takes one in from the plan and one dropped on it', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const image = (id: string, order: string, parent = 'm', place = { x: 0, y: 0, width: 100, height: 100 }) => ({ id, type: 'image', parent, layer: 'layer_1', order, asset: `a-${id}`, ...place })
  const board = drawing(
    {
      m: { id: 'm', type: 'mosaic', parent: 'page_1', layer: 'layer_1', order: 'a1', name: 'Board', x: 0, y: 0, width: 6000, height: 4000, columns: 3, gap: 100, padding: 100 },
      wide: image('wide', 'a0'),
      tall: image('tall', 'a1'),
      square: image('square', 'a2'),
      loose: image('loose', 'a2', 'page_1', { x: 0, y: 5000, width: 2000, height: 1000 }),
    },
    {
      version: 15,
      assets: Object.fromEntries([picture('wide', 400, 200, '#e07a5f'), picture('tall', 200, 400, '#3d405b'), picture('square', 300, 300, '#81b29a'), picture('loose', 400, 200, '#f2cc8f')].map((a) => [`a-${a.id}`, { ...a, id: `a-${a.id}` }])),
    },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'board.opencalque', board)
  const at = await drawingOnScreen(page)
  // Opened, each picture is in its cell, one after the other, inside the margin.
  expect((await saved(page)).nodes.wide).toMatchObject({ x: 100, y: 100 })
  await page.mouse.click(...at(3000, 3900))
  await expect(page.locator('[data-panel="properties"]').getByText(/3 pictures and views/)).toBeVisible()
  await canvas(page).screenshot({ path: test.info().outputPath('1-opened.png') })
  await page.locator('[data-panel="properties"]').getByRole('button', { name: 'Auto', exact: true }).click()
  let doc = await saved(page)
  expect(doc.nodes.wide.cell).toEqual({ columns: 2 })
  expect(doc.nodes.tall.cell).toEqual({ rows: 2 })
  // The square one takes the two places under the wide one.
  expect(doc.nodes.square.cell).toEqual({ columns: 2 })
  // The wide one across two columns at the top left, cropped to its cell.
  expect(doc.nodes.wide).toMatchObject({ x: 100, y: 100 })
  await canvas(page).screenshot({ path: test.info().outputPath('2-auto.png') })

  // Nothing selected, a first click on a picture of it picks the mosaic, a second the picture.
  const properties = page.locator('[data-panel="properties"]')
  const tall = doc.nodes.tall
  const middle = at(tall.x + tall.width / 2, tall.y + tall.height / 2)
  await page.keyboard.press('Escape')
  await page.mouse.click(...middle)
  await expect(properties.getByText('Rows', { exact: true })).toBeVisible()
  await expect(properties.getByText('Cell', { exact: true })).toHaveCount(0)
  await page.mouse.click(...middle)
  await expect(properties.getByText('Cell', { exact: true })).toBeVisible()
  // Its whole shows past its cell: a corner of it dragged out shows less of it, the same part of its cell.
  const crop = tall.crop ?? { x: 0, y: 0, width: 1, height: 1 }
  const [W, H] = [tall.width / crop.width, tall.height / crop.height]
  const [X, Y] = [tall.x - crop.x * W, tall.y - crop.y * H]
  await page.mouse.move(...at(X + W, Y + H))
  await page.mouse.down()
  await page.mouse.move(...at(X + W * 1.5, Y + H * 1.5), { steps: 6 })
  await canvas(page).screenshot({ path: test.info().outputPath('2-framing.png') })
  await page.mouse.up()
  doc = await saved(page)
  expect(doc.nodes.tall.crop.width).toBeLessThan(crop.width - 0.1)
  expect(doc.nodes.tall).toMatchObject({ x: tall.x, y: tall.y, width: tall.width, height: tall.height })
  // With Alt, a corner dragged out makes it larger about its middle, which stays where it is.
  const extentOf = (node: any) => {
    const c = node.crop ?? { x: 0, y: 0, width: 1, height: 1 }
    const [w, h] = [node.width / c.width, node.height / c.height]
    return { x: node.x - c.x * w, y: node.y - c.y * h, width: w, height: h }
  }
  const before = extentOf(doc.nodes.tall)
  const centre = { x: before.x + before.width / 2, y: before.y + before.height / 2 }
  await page.mouse.move(...at(before.x, before.y))
  await page.keyboard.down('Alt')
  await page.mouse.down()
  await page.mouse.move(...at(before.x - before.width * 0.2, before.y - before.height * 0.2), { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  doc = await saved(page)
  const larger = extentOf(doc.nodes.tall)
  expect(larger.width).toBeGreaterThan(before.width * 1.2)
  expect(larger.x + larger.width / 2).toBeCloseTo(centre.x, 0)
  expect(larger.y + larger.height / 2).toBeCloseTo(centre.y, 0)
  // Its + and − on its sides: shorter from the bottom, it covers one row.
  expect(doc.nodes.tall.cell).toEqual({ rows: 2 })
  await canvas(page).screenshot({ path: test.info().outputPath('2-buttons.png') })
  await page.getByRole('button', { name: 'Shorter, from the bottom' }).click()
  doc = await saved(page)
  expect(doc.nodes.tall.cell?.rows ?? 1).toBe(1)
  await page.keyboard.press('Escape')

  // The picture on the plan, dragged onto the wide one, takes its place; the wide one goes to the first place free.
  const wide = doc.nodes.wide
  await page.mouse.click(...at(1000, 5500))
  await page.mouse.move(...at(1000, 5500))
  await page.mouse.down()
  await page.mouse.move(...at(1500, 4500), { steps: 4 })
  await page.mouse.move(...at(wide.x + 200, wide.y + 200), { steps: 6 })
  await page.mouse.up()
  doc = await saved(page)
  expect(doc.nodes.loose.parent).toBe('m')
  expect(doc.nodes.loose).toMatchObject({ x: wide.x, y: wide.y })
  expect(doc.nodes.wide.y).toBeGreaterThan(wide.y)
  await canvas(page).screenshot({ path: test.info().outputPath('3-dragged-in.png') })

  // Picked on its own (it is selected), dragged onto another: the two swap.
  const [loose, square] = [doc.nodes.loose, doc.nodes.square]
  await page.mouse.move(...at(loose.x + 200, loose.y + 200))
  await page.mouse.down()
  await page.mouse.move(...at(square.x + square.width / 2, square.y + square.height / 2), { steps: 8 })
  await page.mouse.up()
  doc = await saved(page)
  expect(doc.nodes.loose).toMatchObject({ x: square.x, y: square.y })
  expect(doc.nodes.square).toMatchObject({ x: loose.x, y: loose.y })
  await canvas(page).screenshot({ path: test.info().outputPath('4-swapped.png') })

  // Dragged onto an empty place, not the first: it goes there, the places before it left empty.
  const target = { x: doc.nodes.tall.x + doc.nodes.tall.width / 2, y: doc.nodes.wide.y + doc.nodes.wide.height / 2 }
  const now = doc.nodes.loose
  await page.mouse.move(...at(now.x + 200, now.y + 200))
  await page.mouse.down()
  await page.mouse.move(...at(target.x, target.y), { steps: 8 })
  await page.mouse.up()
  doc = await saved(page)
  expect(doc.nodes.loose).toMatchObject({ x: doc.nodes.tall.x, y: doc.nodes.wide.y })
  expect(doc.nodes.square).toMatchObject({ x: loose.x, y: loose.y })
  await canvas(page).screenshot({ path: test.info().outputPath('4-in-an-empty-place.png') })

  // A picture file dropped on the mosaic is one of its pictures.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const [dx, dy] = at(5000, 3500)
  await page.evaluate(
    async ({ x, y }) => {
      const sheet = document.createElement('canvas')
      sheet.width = 300
      sheet.height = 200
      const ctx = sheet.getContext('2d')!
      ctx.fillStyle = '#6d597a'
      ctx.fillRect(0, 0, 300, 200)
      const blob: Blob = await new Promise((done) => sheet.toBlob((b) => done(b!), 'image/png'))
      const data = new DataTransfer()
      data.items.add(new File([blob], 'dropped.png', { type: 'image/png' }))
      const target = document.querySelector('.stage canvas')!
      for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x, clientY: y }))
    },
    { x: dx, y: dy },
  )
  await expect.poll(async () => piecesOf(await saved(page), 'm').length).toBe(5)
  doc = await saved(page)
  const dropped: any = Object.values(doc.nodes).find((node: any) => node.name === 'dropped.png')
  expect(dropped.parent).toBe('m')
  await canvas(page).screenshot({ path: test.info().outputPath('5-dropped.png') })

  // Dragged out of the mosaic, it is whole again, at its own proportions.
  const placed = doc.nodes[dropped.id]
  await page.mouse.click(...at(placed.x + placed.width / 2, placed.y + placed.height / 2))
  await page.mouse.move(...at(placed.x + placed.width / 2, placed.y + placed.height / 2))
  await page.mouse.down()
  await page.mouse.move(...at(9000, 2000), { steps: 8 })
  await page.mouse.up()
  doc = await saved(page)
  const out = doc.nodes[dropped.id]
  expect(out.parent).toBe('page_1')
  expect(out.crop).toBeUndefined()
  expect(out.width / out.height).toBeCloseTo(1.5, 2)
  await canvas(page).screenshot({ path: test.info().outputPath('6-taken-out.png') })
})

test('lays out a 3D view and a section in a mosaic, the section as large as its cell holds', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2500 })
  const plan = drawing(
    {
      w1: wall('w1', 'a0', [0, 0], [4000, 0]),
      w2: wall('w2', 'a1', [4000, 0], [4000, 3000]),
      w3: wall('w3', 'a2', [4000, 3000], [0, 3000]),
      w4: wall('w4', 'a3', [0, 3000], [0, 0]),
      m: { id: 'm', type: 'mosaic', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Views', x: 0, y: 5000, width: 8000, height: 3000, columns: 2, gap: 200 },
      eye: { id: 'eye', type: 'camera', parent: 'm', layer: 'layer_1', order: 'a0', name: 'Living room', a: { x: 3500, y: 2500 }, b: { x: 500, y: 500 } },
      cut: { id: 'cut', type: 'elevation', parent: 'm', layer: 'layer_1', order: 'a1', name: 'Section A', a: { x: -500, y: 1500 }, b: { x: 4500, y: 1500 }, x: 0, y: 0 },
    },
    { version: 15 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'views.opencalque', plan)
  const doc = await saved(page)
  // The 3D view takes the shape of its cell, the first of two side by side.
  expect(doc.nodes.eye.frame).toEqual({ x: 0, y: 5000, width: 3900, height: 3000 })
  // The section, whole in the second, as large as it holds: no longer rounded down to 1:150 (0.667 on a sheet at 1:100), which left a quarter of it empty.
  expect(doc.nodes.cut.scale).toBeGreaterThan(0.7)
  expect(doc.nodes.cut.scale).toBeLessThan(1)
  // Here as wide as its cell: from its left side.
  expect(doc.nodes.cut.x).toBeCloseTo(4100, 0)
  // Its 3D view painted.
  await page.waitForTimeout(1000)
  await canvas(page).screenshot({ path: test.info().outputPath('views.png') })
})

test('takes in a section dragged by its name and a 3D view dragged by its picture, and fits them again when it is resized', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2500 })
  const plan = drawing(
    {
      w1: wall('w1', 'a0', [0, 0], [4000, 0]),
      w2: wall('w2', 'a1', [4000, 0], [4000, 3000]),
      w3: wall('w3', 'a2', [4000, 3000], [0, 3000]),
      w4: wall('w4', 'a3', [0, 3000], [0, 0]),
      m: { id: 'm', type: 'mosaic', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Views', x: 6000, y: 0, width: 8000, height: 3000, columns: 2, gap: 200 },
      // On the page, beside it: a 3D view, and a section drawn under the plan, made larger by hand.
      eye: { id: 'eye', type: 'camera', parent: 'page_1', layer: 'layer_1', order: 'a6', name: 'Living room', a: { x: 3500, y: 2500 }, b: { x: 500, y: 500 }, frame: { x: 6000, y: 4000, width: 3000, height: 2000 } },
      cut: { id: 'cut', type: 'elevation', parent: 'page_1', layer: 'layer_1', order: 'a7', name: 'Section A', a: { x: -500, y: 1500 }, b: { x: 4500, y: 1500 }, x: 0, y: 4500, scale: 1.5 },
    },
    { version: 15 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'views.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
  const at = await drawingOnScreen(page)

  // The section, dragged by its name onto the first place of the mosaic: it goes in, whole in its cell.
  const name = page.locator('.view-label .view-frame-name', { hasText: 'Section A' })
  const from = (await name.boundingBox())!
  await page.mouse.move(from.x + 10, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(...at(7000, 1000), { steps: 4 })
  await page.mouse.move(...at(8000, 1500), { steps: 6 })
  await page.mouse.up()
  let doc = await saved(page)
  expect(doc.nodes.cut.parent).toBe('m')
  expect(doc.nodes.cut.x).toBeGreaterThanOrEqual(6000)
  expect(doc.nodes.cut.x).toBeLessThan(9900)

  // The 3D view, dragged by its picture onto the second place: its frame is that cell.
  await page.mouse.move(...at(7500, 5000))
  await page.mouse.down()
  await page.mouse.move(...at(9000, 3500), { steps: 4 })
  await page.mouse.move(...at(12000, 1500), { steps: 6 })
  await page.mouse.up()
  doc = await saved(page)
  expect(doc.nodes.eye.parent).toBe('m')
  expect(doc.nodes.eye.frame).toEqual({ x: 10100, y: 0, width: 3900, height: 3000 })
  // In the mosaic, neither has grips to size it: its cell does.
  await expect(page.locator('.view-frame .view-frame-grip')).toHaveCount(0)
  await canvas(page).screenshot({ path: test.info().outputPath('1-views-in.png') })

  // The mosaic selected by its margin and made wider by its bottom right corner: both fitted again.
  await page.mouse.click(...at(10000, 3000 - 50))
  await page.mouse.move(...at(14000, 3000))
  await page.mouse.down()
  await page.mouse.move(...at(16000, 4000), { steps: 8 })
  await page.mouse.up()
  doc = await saved(page)
  expect(doc.nodes.m.width).toBeGreaterThan(9000)
  const cell = (doc.nodes.m.width - 200) / 2
  expect(doc.nodes.eye.frame.width).toBeCloseTo(cell, 0)
  expect(doc.nodes.eye.frame.height).toBeCloseTo(doc.nodes.m.height, 0)
  await page.waitForTimeout(800)
  await canvas(page).screenshot({ path: test.info().outputPath('2-resized.png') })

  // A first click on its name takes the mosaic, a second the 3D view, which dragged by its name then leaves the mosaic.
  await page.keyboard.press('Escape')
  const eyeName = page.locator('.view-frame .view-frame-name', { hasText: 'Living room' })
  await eyeName.click()
  await expect(page.locator('[data-panel="properties"]').getByText('Rows', { exact: true })).toBeVisible()
  await eyeName.click()
  await expect(page.locator('[data-panel="properties"]').getByText('Rows', { exact: true })).toHaveCount(0)
  const box = (await eyeName.boundingBox())!
  await page.mouse.move(box.x + 10, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(...at(8000, 8000), { steps: 8 })
  await page.mouse.up()
  doc = await saved(page)
  expect(doc.nodes.eye.parent).toBe('page_1')
})

test('moves a 3D view just dropped in a mosaic again when it is dragged, rather than turning its camera', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2500 })
  const plan = drawing(
    {
      w1: wall('w1', 'a0', [0, 0], [4000, 0]),
      w2: wall('w2', 'a1', [4000, 0], [4000, 3000]),
      w3: wall('w3', 'a2', [4000, 3000], [0, 3000]),
      w4: wall('w4', 'a3', [0, 3000], [0, 0]),
      m: { id: 'm', type: 'mosaic', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Views', x: 6000, y: 0, width: 8000, height: 3000, columns: 2, gap: 200 },
      eye: { id: 'eye', type: 'camera', parent: 'page_1', layer: 'layer_1', order: 'a6', name: 'Living room', a: { x: 3500, y: 2500 }, b: { x: 500, y: 500 }, frame: { x: 6000, y: 4000, width: 3000, height: 2000 } },
    },
    { version: 15 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'views.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
  const at = await drawingOnScreen(page)
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(...at(...from))
    await page.mouse.down()
    await page.mouse.move(...at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 4 })
    await page.mouse.move(...at(...to), { steps: 6 })
    await page.mouse.up()
  }

  // Dragged by its picture into the second place, it is in the mosaic, selected.
  await drag([7500, 5000], [12000, 1500])
  let doc = await saved(page)
  expect(doc.nodes.eye.parent).toBe('m')
  expect(doc.nodes.eye.frame.x).toBe(10100)
  // Dragged again at once, it goes to the first place: its camera stays where it was, looking the same way.
  await drag([12000, 1500], [8000, 1500])
  doc = await saved(page)
  expect(doc.nodes.eye.frame.x).toBe(6000)
  expect(doc.nodes.eye).toMatchObject({ a: { x: 3500, y: 2500 }, b: { x: 500, y: 500 } })
  expect(doc.nodes.eye.pitch ?? 0).toBe(0)
  // And out of it again, onto the page.
  await drag([8000, 1500], [8000, 7000])
  doc = await saved(page)
  expect(doc.nodes.eye.parent).toBe('page_1')
  expect(doc.nodes.eye).toMatchObject({ a: { x: 3500, y: 2500 }, b: { x: 500, y: 500 } })

  // Clicked, it is only selected: a drag moves it again. Clicked again, selected, it is gone into: a drag in it then looks around.
  const box = doc.nodes.eye.frame
  const middle: [number, number] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.keyboard.press('Escape')
  await page.mouse.click(...at(...middle))
  await expect(page.locator('.view-frame')).not.toHaveClass(/in-hand/)
  await page.waitForTimeout(600)
  await page.mouse.click(...at(...middle))
  await expect(page.locator('.view-frame')).toHaveClass(/in-hand/)
  await drag(middle, [middle[0] + 800, middle[1]])
  doc = await saved(page)
  expect(doc.nodes.eye.b).not.toEqual({ x: 500, y: 500 })
  expect(doc.nodes.eye.frame).toEqual(box)
})

test('moves nothing of a mosaic while a view is dragged over it, shows where it would go, and lays it out once let go', async ({ page }) => {
  await startWith(page)
  await recordSaves(page)
  await openEditor(page)
  const wall = (id: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent: 'page_1', layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2500 })
  const plan = drawing(
    {
      w1: wall('w1', 'a0', [0, 0], [4000, 0]),
      w2: wall('w2', 'a1', [4000, 0], [4000, 3000]),
      w3: wall('w3', 'a2', [4000, 3000], [0, 3000]),
      w4: wall('w4', 'a3', [0, 3000], [0, 0]),
      // Full: a section and a plan view side by side; a third piece needs a row more.
      m: { id: 'm', type: 'mosaic', parent: 'page_1', layer: 'layer_1', order: 'a5', name: 'Views', x: 6000, y: 0, width: 8000, height: 3000, columns: 2, gap: 200 },
      cut: { id: 'cut', type: 'elevation', parent: 'm', layer: 'layer_1', order: 'a0', name: 'Section A', a: { x: -500, y: 1500 }, b: { x: 4500, y: 1500 }, x: 0, y: 0 },
      pv: { id: 'pv', type: 'planview', parent: 'm', layer: 'layer_1', order: 'a1', name: 'Kitchen', area: { x: -500, y: -500, width: 3000, height: 2000 }, x: 0, y: 0 },
      eye: { id: 'eye', type: 'camera', parent: 'page_1', layer: 'layer_1', order: 'a6', name: 'Living room', a: { x: 3500, y: 2500 }, b: { x: 500, y: 500 }, frame: { x: 0, y: 9000, width: 3000, height: 2000 } },
    },
    { version: 16 },
  )
  await choose(page, () => page.keyboard.press('Control+o'), 'views.opencalque', plan)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(300)
  const at = await drawingOnScreen(page)
  const names = () => Promise.all(['Section A', 'Kitchen'].map((name) => page.locator('.view-label .view-frame-name', { hasText: name }).boundingBox()))
  const before = await names()
  // The 3D view taken by its picture and held over the second place of the mosaic.
  await page.mouse.move(...at(1500, 10000))
  await page.mouse.down()
  await page.mouse.move(...at(7000, 5000), { steps: 6 })
  await page.mouse.move(...at(12000, 2500), { steps: 6 })
  await page.mouse.move(...at(8000, 2000), { steps: 6 })
  await page.waitForTimeout(200)
  // Nothing of the mosaic has moved: its pieces are where they were, not laid out again at each step.
  const during = await names()
  for (const [i, box] of during.entries()) {
    expect(Math.abs(box!.x - before[i]!.x)).toBeLessThan(1)
    expect(Math.abs(box!.y - before[i]!.y)).toBeLessThan(1)
  }
  await canvas(page).screenshot({ path: test.info().outputPath('1-over.png') })
  await page.mouse.up()
  // Let go: in the mosaic, which makes a row for it, and lays the others out again once.
  const doc = await saved(page)
  expect(doc.nodes.eye.parent).toBe('m')
  expect(doc.nodes.m.rows ?? 2).toBeGreaterThanOrEqual(2)
  const after = await names()
  expect(after.some((box, i) => Math.abs(box!.y - before[i]!.y) > 1 || Math.abs(box!.x - before[i]!.x) > 1)).toBe(true)
  await canvas(page).screenshot({ path: test.info().outputPath('2-dropped.png') })
})
