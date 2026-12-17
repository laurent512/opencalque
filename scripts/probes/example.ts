import type { Probe } from '../probe'

/*
 * An example for `pnpm probe scripts/probes/example.ts`: a two-storey house with a sheet holding a
 * plan view, opened, its kitchen selected, then a look at the Properties panel and at the sheet.
 * Copy it to start a probe of your own (probes you keep for yourself need not be committed).
 */
export default async function ({ open, app, shot, page, building }: Probe) {
  const d = building()
  const [ground, first] = d.levels(2)
  d.box(0, 0, 6000, 4000, { parent: ground })
  d.wall([3000, 0], [3000, 4000], { parent: ground })
  d.room('Kitchen', 1500, 2000, { parent: ground })
  d.room('Living room', 4500, 2000, { parent: ground })
  d.box(0, 0, 6000, 4000, { parent: first })
  const sheet = d.page('Sheet')
  d.sheet('A3', 0, 0, { parent: sheet })
  d.planView('Ground floor', { x: -500, y: -500, width: 7000, height: 5000 }, { at: [2000, 2000], parent: sheet, page: ground, scale: 4 })
  await open(d)

  await app((oc) => oc.select('Kitchen'))
  await shot('kitchen selected')
  await shot('properties', '[data-panel="properties"]')

  await app((oc) => oc.show('Sheet'))
  await page.waitForTimeout(300)
  await shot('sheet')
  return app((oc) => oc.summary())
}
