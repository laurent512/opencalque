import type { Probe } from '../probe'

/*
 * The three railing styles side by side: solid panel, glass panel, and posts (handrail, lower
 * rail, posts and upright bars), on the plan, in an elevation and in 3D.
 */
export default async function ({ open, app, shot, page, building }: Probe) {
  const d = building()
  d.page('Plan', { id: 'plan' })
  const railing = (id: string, x0: number, x1: number, style?: string) => d.node('wall', { id, a: { x: x0, y: 0 }, b: { x: x1, y: 0 }, thickness: 50, height: 1100, railing: true, ...(style ? { railingStyle: style } : {}), parent: 'plan' })
  d.wall([-400, -1500], [5400, -1500], { thickness: 200, height: 2700, parent: 'plan', name: 'Wall' })
  railing('r-solid', 0, 1500)
  railing('r-glass', 1800, 3300, 'glass')
  railing('r-posts', 3600, 5100, 'posts')
  d.node('elevation', { name: 'Elevation', parent: 'plan', a: { x: 0, y: 1200 }, b: { x: 5100, y: 1200 }, depth: 3000, x: 0, y: 6000, scale: 2 })
  await open(d)
  await app((oc) => oc.show('Plan'))
  await app((oc) => oc.run('view.zoomToFit'))
  await page.waitForTimeout(300)
  await shot('plan')

  // The elevation drawing the railings from the side.
  await app((oc) => oc.select(oc.ids('Elevation')[0]))
  await app((oc) => oc.run('view.zoomToLine'))
  await app((oc) => oc.run('view.zoomOut'))
  await app((oc) => oc.run('view.zoomOut'))
  await app((oc) => oc.run('view.zoomOut'))
  await page.waitForTimeout(400)
  await shot('elevation')

  // 3D from in front.
  await app((oc) => {
    oc.store.select([])
    oc.show('Plan')
    oc.actions.setEye('plan', { a: { x: 2600, y: 3200 }, b: { x: 2600, y: 0 }, eyeHeight: 1700 })
    oc.run('view.toggle3d')
  })
  await page.waitForTimeout(1500)
  await shot('3d')
  await app((oc) => oc.run('view.toggle3d'))
  return app((oc) => oc.summary())
}
