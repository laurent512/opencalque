import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, openEditor, startWith } from './support'

/** What the pointer is on is outlined: a turned placement by its own box, turned with it, not an upright box round it. */

failOnErrors()

/** Whether the canvas is painted in the accent colour of outlines (#0d99ff) near the point (x, y) of the page. */
async function lit(page: Page, x: number, y: number): Promise<boolean> {
  const box = (await canvas(page).boundingBox())!
  return page.evaluate(
    ({ x, y }) => {
      const canvases = [...document.querySelectorAll('.stage canvas')] as HTMLCanvasElement[]
      return canvases.some((c) => {
        const r = c.getBoundingClientRect()
        const ctx = c.getContext('2d')
        if (!ctx || x < r.left || y < r.top || x > r.right || y > r.bottom) return false
        const k = c.width / r.width
        const data = ctx.getImageData(Math.round((x - r.left) * k) - 3, Math.round((y - r.top) * k) - 3, 7, 7).data
        for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 13) < 30 && Math.abs(data[i + 1] - 153) < 30 && data[i + 2] > 220 && data[i + 3] > 100) return true
        return false
      })
    },
    { x: x + 0 * box.x, y },
  )
}

test('a turned placement is outlined by its own box, turned with it', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  // A component of a 2000 × 1000 rectangle, placed turned by 30° about its corner at (0, 0).
  const plan = drawing({
    comp: { id: 'comp', type: 'component', parent: null, order: 'a1', name: 'Box' },
    r: { id: 'r', type: 'rect', parent: 'comp', order: 'a0', x: 0, y: 0, width: 2000, height: 1000 },
    i: { id: 'i', type: 'instance', parent: 'page_1', layer: 'layer_1', order: 'a0', component: 'comp', x: 0, y: 0, rotation: 30 },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  const at = await drawingOnScreen(page)
  // Inside it, near its middle.
  const middle = { x: 1000 * Math.cos(Math.PI / 6) - 500 * Math.sin(Math.PI / 6), y: 1000 * Math.sin(Math.PI / 6) + 500 * Math.cos(Math.PI / 6) }
  const [mx, my] = at(middle.x, middle.y)
  await page.mouse.move(mx, my, { steps: 4 })
  await canvas(page).screenshot({ path: test.info().outputPath('hover.png') })
  // Its turned corner (2000, 0) is outlined; the corner of the upright box round it, at its left and
  // the far end's bottom (x of its far-left corner, y of its lowest), is not.
  const corner = { x: 2000 * Math.cos(Math.PI / 6), y: 2000 * Math.sin(Math.PI / 6) }
  const [cx, cy] = at(corner.x, corner.y)
  await expect.poll(() => lit(page, cx, cy)).toBe(true)
  const upright = { x: -1000 * Math.sin(Math.PI / 6), y: 0 }
  const [ux, uy] = at(upright.x, upright.y)
  expect(await lit(page, ux, uy)).toBe(false)
})
