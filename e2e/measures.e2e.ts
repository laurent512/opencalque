import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, openEditor, recordSaves, startWith } from './support'

/** Radius and angle dimensions put on what is drawn, and a construction line through two points. */

failOnErrors()

test('a radius dimension on a circle, an angle dimension between two lines and a construction line', async ({ page }) => {
  await startWith(page, { snapToGrid: false })
  await recordSaves(page)
  await openEditor(page)
  const plan = drawing({
    round: { id: 'round', type: 'ellipse', parent: 'page_1', layer: 'layer_1', order: 'a1', cx: 0, cy: 0, rx: 1000, ry: 1000 },
    one: { id: 'one', type: 'line', parent: 'page_1', layer: 'layer_1', order: 'a2', a: { x: 3000, y: 0 }, b: { x: 6000, y: 0 } },
    two: { id: 'two', type: 'line', parent: 'page_1', layer: 'layer_1', order: 'a3', a: { x: 3000, y: 0 }, b: { x: 3000, y: 3000 } },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  const click = async (x: number, y: number) => {
    const [sx, sy] = at(x, y)
    await page.mouse.move(sx, sy, { steps: 3 })
    await page.mouse.click(sx, sy)
  }

  // Radius: on the circle's right side, then out to the right for the words.
  await page.keyboard.press('u')
  await click(1000, 0)
  await click(1600, 0)
  // Angle: the two lines, then inside the corner they make.
  await page.keyboard.press('Shift+U')
  await click(4500, 0)
  await click(3000, 1500)
  await click(3700, 700)
  // A construction line through two points.
  await page.keyboard.press('q')
  await click(500, 2500)
  await click(2000, 2800)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await canvas(page).screenshot({ path: test.info().outputPath('measures.png') })

  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => (window as any).saves.length)).toBe(1)
  const nodes = Object.values(JSON.parse(await page.evaluate(() => (window as any).saves[0])).nodes) as any[]
  const radial = nodes.find((n) => n.type === 'radialDimension')
  expect(radial.centre).toEqual({ x: 0, y: 0 })
  expect(Math.hypot(radial.at.x, radial.at.y)).toBeCloseTo(1000, 0)
  expect(radial.leader).toBeGreaterThan(400)
  const angle = nodes.find((n) => n.type === 'angleDimension')
  expect(angle.centre).toEqual({ x: 3000, y: 0 })
  // From the line going right, clockwise on screen to the one going down: a right angle.
  expect(angle.a.y).toBe(0)
  expect(angle.a.x).toBeGreaterThan(3000)
  expect(angle.b.x).toBe(3000)
  expect(angle.b.y).toBeGreaterThan(0)
  const guide = nodes.find((n) => n.type === 'construction')
  expect(guide).toBeTruthy()
})
