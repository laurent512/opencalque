import { expect, test, type Page } from '@playwright/test'
import { canvas, choose, drawing, failOnErrors, openEditor, startWith } from './support'

/*
 * Each page is looked at where it was left: going back to a page shows it as it was, and a page not
 * yet seen opens with what it holds in view, not on the place the other page was looked at.
 */
failOnErrors()

const wall = (id: string, parent: string, order: string, a: [number, number], b: [number, number]) => ({ id, type: 'wall', parent, layer: 'layer_1', order, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2700 })
const plan = drawing({
  page_2: { id: 'page_2', type: 'page', name: 'Page 2', parent: null, order: 'a1' },
  w1: wall('w1', 'page_1', 'a0', [0, 0], [4000, 0]),
  w2: wall('w2', 'page_2', 'a0', [100000, 100000], [104000, 100000]),
})

const pageRow = (page: Page, name: string) => page.locator('[data-panel="pages"] .row.page-row', { hasText: name })

test('each page comes back where it was looked at when it was left', async ({ page }) => {
  await startWith(page)
  await openEditor(page)
  await choose(page, () => page.keyboard.press('Control+o'), 'plan.opencalque', plan)
  await page.locator('.rail-tab[title="Pages"]').click()
  const box = (await canvas(page).boundingBox())!
  // The point of the drawing in the middle of the canvas, as the status bar says it.
  const middle = async () => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    const text = (await page.locator('.status span').textContent())!.replaceAll(String.fromCharCode(0x2212), '-').replace(/[^\d.,-]/g, '')
    const [x, y] = text.split(',').map(Number)
    return { x, y }
  }
  // Page 1 moved away from where it opened.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 4; i++) await page.mouse.wheel(10, 30)
  const left = await middle()

  // Page 2, never seen: what it holds in view, far from Page 1's place.
  await pageRow(page, 'Page 2').click()
  const there = await middle()
  expect(Math.abs(there.x - 102000)).toBeLessThan(500)
  expect(Math.abs(there.y - 100000)).toBeLessThan(500)
  await page.mouse.wheel(-20, -30)
  const leftThere = await middle()

  // Back on each, as it was left.
  await pageRow(page, 'Page 1').click()
  const back = await middle()
  expect(back.x).toBeCloseTo(left.x, -1)
  expect(back.y).toBeCloseTo(left.y, -1)
  await pageRow(page, 'Page 2').click()
  const backThere = await middle()
  expect(backThere.x).toBeCloseTo(leftThere.x, -1)
  expect(backThere.y).toBeCloseTo(leftThere.y, -1)
})
