import type { Probe } from '../probe'

/*
 * A railing of glass (a railing with `railingStyle: 'glass'`): looked at on the plan, in 3D and
 * from an elevation looking at its face, beside a solid railing and a wall to compare.
 */
export default async function ({ open, app, shot, page, building }: Probe) {
  const d = building()
  d.page('Plan', { id: 'plan' })
  // A wall at the back, and two railings in front of it, along X: the solid one and the glass one.
  d.wall([-400, -1000], [5000, -1000], { thickness: 200, height: 2700, parent: 'plan', name: 'Wall' })
  d.wall([0, 0], [1800, 0], { thickness: 50, height: 1100, railing: true, parent: 'plan', name: 'Solid railing' })
  d.wall([2400, 0], [4200, 0], { thickness: 50, height: 1100, railing: true, railingStyle: 'glass', parent: 'plan', name: 'Glass railing' })
  // An elevation in front of them (its line below them on screen, at Y = 1200), looking at their
  // near faces; its picture is drawn below the plan at (0, 6000), at a scale of 2.
  d.node('elevation', { name: 'Elevation', parent: 'plan', a: { x: 0, y: 1200 }, b: { x: 4200, y: 1200 }, depth: 3000, x: 0, y: 6000, scale: 2 })
  await open(d)
  await app((oc) => oc.show('Plan'))
  await page.waitForTimeout(300)

  // The elevation's picture: select it and zoom in on its line, then on its drawing.
  await app((oc) => oc.select(oc.ids('Elevation')[0]))
  await app((oc) => oc.run('view.zoomToLine'))
  await page.waitForTimeout(500)
  await shot('elevation')
  await app((oc) => oc.run('view.zoomOut'))
  await page.waitForTimeout(200)
  await app((oc) => oc.run('view.zoomOut'))
  await page.waitForTimeout(200)
  await app((oc) => oc.run('view.zoomOut'))
  await page.waitForTimeout(400)
  await shot('elevation-wide')

  // The 3D view of the plan, from a point in front of the railings looking at them: the plan is
  // shown in 3D (F3) with its eye put there (`setEye`).
  await app((oc) => {
    oc.store.useStore.setState({ selection: [] })
    oc.show('Plan')
    oc.actions.setEye('plan', { a: { x: 2100, y: 3400 }, b: { x: 2100, y: 0 }, eyeHeight: 1800 })
    oc.run('view.toggle3d')
  })
  await page.waitForTimeout(1500)
  await shot('3d')
  await app((oc) => oc.run('view.toggle3d'))
  return app((oc) => oc.summary())
}
