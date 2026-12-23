import type { Probe } from '../probe'

/*
 * The Opening tool in its Wall mode: its sizes in the bar above the tools, an opening placed in a
 * wall and selected to show its numbered caption.
 */
export default async function ({ open, app, shot, page, building }: Probe) {
  const d = building()
  d.page('Plan', { id: 'plan' })
  d.wall([0, 0], [6000, 0], { thickness: 200, height: 2700, parent: 'plan', name: 'Wall' })
  await open(d)
  await app((oc) => oc.show('Plan'))
  await app((oc) => oc.run('view.zoomToFit'))
  await page.waitForTimeout(300)

  await app((oc) => oc.run('tool.breakthrough'))
  await page.locator('.quickbar').getByRole('radio', { name: /^Through a wall/ }).click()
  await page.waitForTimeout(300)
  await shot('wall-opening-tool')

  const at = await app((oc) => oc.onScreen(3000, 0))
  await page.mouse.move(at.x, at.y)
  await page.waitForTimeout(200)
  await shot('wall-opening-hover')
  await page.mouse.click(at.x, at.y)
  await page.keyboard.press('Escape')
  await page.keyboard.press('v')
  await app((oc) => oc.select(oc.ids('1')[0]))
  await page.waitForTimeout(300)
  await shot('wall-opening-selected')

  await app((oc) => {
    oc.store.select([])
    oc.actions.setEye('plan', { a: { x: 4200, y: -1900 }, b: { x: 2800, y: 0 }, eyeHeight: 1800 })
    oc.run('view.toggle3d')
  })
  await page.waitForTimeout(1500)
  await shot('wall-opening-3d')
  await app((oc) => oc.run('view.toggle3d'))
  return app((oc) => oc.summary())
}
