import { expect, test } from '@playwright/test'
import { canvas, choose, drawing, drawingOnScreen, failOnErrors, objectRows, openEditor, startWith } from './support'

/** A door and a window in a curved wall are drawn along its curve, and picked there. */

failOnErrors()

test('a door and a window in a curved wall follow its curve', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  // A half circle of radius 3 m about (3000, 0), bowing upwards; the door at its top, the window on its side.
  const side = (() => {
    const angle = (-150 * Math.PI) / 180
    const [cx, cy] = [3000 + 3000 * Math.cos(angle), 3000 * Math.sin(angle)]
    // Its chord of 1200 placed about the point of the arc at 150°, square to the radius there.
    const along = { x: -Math.sin(angle), y: Math.cos(angle) }
    const inward = Math.sqrt(3000 ** 2 - 600 ** 2) / 3000
    const [mx, my] = [3000 + (cx - 3000) * inward, (cy - 0) * inward]
    return { x: mx - along.x * 600, y: my - along.y * 600, rotation: (Math.atan2(along.y, along.x) * 180) / Math.PI }
  })()
  const plan = drawing({
    arc: { id: 'arc', type: 'wall', parent: 'page_1', layer: 'layer_1', order: 'a1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, bulge: -3000, thickness: 200 },
    door: { id: 'door', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a2', kind: 'arch.door', props: { width: 900 }, x: 2550, y: -Math.sqrt(3000 ** 2 - 450 ** 2), rotation: 0 },
    window: { id: 'window', type: 'parametric', parent: 'page_1', layer: 'layer_1', order: 'a3', kind: 'arch.window', props: { width: 1200 }, ...side },
  })
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await expect(objectRows(page)).toHaveCount(3)
  await canvas(page).screenshot({ path: test.info().outputPath('curved-openings.png') })
  // The window is picked where it is drawn, on the curve.
  const at = await drawingOnScreen(page)
  const angle = (-150 * Math.PI) / 180
  const [x, y] = at(3000 + 3000 * Math.cos(angle), 3000 * Math.sin(angle))
  await page.mouse.click(x, y)
  await expect(page.locator('[data-panel="objects"] .row.selected')).toHaveText(/Window/)
  // Zoomed in on it, for a look.
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200)
  await canvas(page).screenshot({ path: test.info().outputPath('curved-window.png') })
})
