import type { Probe } from '../probe'

/*
 * What goes through a roof (#94, #112): a house of two storeys, the lower one under a hip roof
 * that the upper one goes up through (a roof opening on the lower level), the upper one under a
 * gable roof with a roof window in each slope. Looked at on the plan of each level and in 3D from
 * outside, then from inside the attic; then without the roof opening, to compare.
 */
export default async function ({ open, app, shot, page, building }: Probe) {
  const d = building()
  const [low, high] = d.levels(2)
  d.box(0, 0, 9000, 7000, { parent: low })
  d.room('Living', 1500, 1500, { parent: low })
  d.node('parametric', { parent: low, kind: 'arch.roof', props: { shape: 'Hip', width: 9200, depth: 7200, overhang: 500, pitch: 30 }, x: -100, y: -100, z: 2700, name: 'Lower roof' })
  d.node('parametric', { parent: low, kind: 'arch.roofopening', props: { width: 4200, length: 4200 }, x: 4500, y: 3500, name: 'Opening' })
  d.box(2500, 1500, 4000, 4000, { parent: high })
  d.room('Attic', 4500, 3500, { parent: high })
  d.node('parametric', { parent: high, kind: 'arch.roof', props: { shape: 'Gable', width: 4200, depth: 4200, overhang: 400, pitch: 40 }, x: 2400, y: 1400, z: 2700, name: 'Upper roof' })
  d.node('parametric', { parent: high, kind: 'arch.roofwindow', props: { width: 780, length: 1180 }, x: 4500, y: 4500, rotation: 0, name: 'South window' })
  d.node('parametric', { parent: high, kind: 'arch.roofwindow', props: { width: 780, length: 980 }, x: 3700, y: 2500, rotation: 180, name: 'North window' })
  await open(d)

  await app((oc) => {
    oc.show('Level 1')
    oc.run('view.zoomToFit')
  })
  await page.waitForTimeout(500)
  await shot('plan-upper')
  await app((oc) => {
    oc.show('Level 0')
    oc.run('view.zoomToFit')
  })
  await page.waitForTimeout(500)
  await shot('plan-lower')

  const outside = async (name: string) => {
    await app((oc) => {
      // From the top level, which shows those under it whole.
      const level = oc.state().doc.nodes[oc.ids('Level 1')[0]]
      oc.show('Level 1')
      oc.actions.setEye(level.parent, { a: { x: 16000, y: 17000 }, b: { x: 4500, y: 3500 }, eyeHeight: 9000 })
      // Closed, with the level under it: the whole house.
      oc.actions.setLook({ closed: true, below3d: [1], others3d: { shows: null, closed: true, plans: false } })
      if (!oc.state().view3d) oc.run('view.toggle3d')
    })
    await page.waitForTimeout(2000)
    await shot(name)
  }
  await outside('3d-outside')
  // From inside the attic, looking up at the south window.
  await app((oc) => {
    const level = oc.state().doc.nodes[oc.ids('Level 1')[0]]
    oc.show('Level 1')
    oc.actions.setEye(level.parent, { a: { x: 4500, y: 2000 }, b: { x: 4500, y: 5200 }, eyeHeight: 4300, pitch: 35 })
  })
  await page.waitForTimeout(2000)
  await shot('3d-attic')
  await app((oc) => oc.run('view.toggle3d'))
  // Without the roof opening: the lower roof runs on through the upper storey.
  await app((oc) => oc.store.apply([{ op: 'remove_node', id: oc.ids('Opening')[0] }]))
  await outside('3d-without-opening')
  return app((oc) => oc.summary())
}
