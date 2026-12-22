import type { Probe } from '../probe'

/*
 * The roof fitting itself over the building under the pointer (#94): Roof chosen in the Window
 * button's list, the pointer inside a house of four walls (their outer faces lit, the roof shown
 * fitted over them), then away from them (the roof as it is), then a click inside, which places it.
 */
export default async function ({ open, app, shot, page, building, onScreen }: Probe) {
  const d = building()
  d.box(0, 0, 8000, 5000)
  d.box(12000, 0, 15000, 3000)
  await open(d)
  await app((oc) => {
    oc.run('view.zoomToFit')
    oc.run('place.arch.roof')
  })
  await page.waitForTimeout(300)
  const inside = await onScreen(3000, 2500)
  await page.mouse.move(inside.x, inside.y)
  await page.waitForTimeout(400)
  await shot('hover-inside')
  const wall = await onScreen(15000, 1500)
  await page.mouse.move(wall.x, wall.y)
  await page.waitForTimeout(400)
  await shot('hover-small-wall')
  const away = await onScreen(10000, 7000)
  await page.mouse.move(away.x, away.y)
  await page.waitForTimeout(400)
  await shot('hover-away')
  await page.mouse.move(inside.x, inside.y)
  await page.waitForTimeout(300)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForTimeout(400)
  await shot('placed')
  return app((oc) => Object.values(oc.state().doc.nodes).filter((n: any) => n.kind === 'arch.roof').map((n: any) => ({ x: n.x, y: n.y, z: n.z, rotation: n.rotation, props: n.props })))
}
