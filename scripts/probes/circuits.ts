import type { Probe } from '../probe'

/*
 * The circuits of a consumer unit (#141): a room of sockets, lights and a washing machine on three
 * circuits under one RCD, one socket on none. Shows the Circuits panel with the plan in the colours
 * of the circuits, a socket's Circuit in Properties, then the table of circuits and the single-line
 * diagram placed on the page. `pnpm probe scripts/probes/circuits.ts --url http://localhost:7141/`.
 */
export default async function ({ open, app, shot, page, building }: Probe) {
  const d = building()
  d.box(0, 0, 6000, 4000)
  d.extra.networks = {
    rcd: { id: 'rcd', domain: 'electrical', kind: 'rcd', type: 'AC' },
    light: { id: 'light', domain: 'electrical', use: 'lighting', name: 'Living room lights', parent: 'rcd' },
    plugs: { id: 'plugs', domain: 'electrical', use: 'sockets', parent: 'rcd' },
    wash: { id: 'wash', domain: 'electrical', use: 'washer', parent: 'rcd' },
  }
  const object = (kind: string, x: number, y: number, more: Record<string, unknown> = {}) => d.node('parametric', { kind, props: {}, x, y, ...more })
  for (let i = 0; i < 9; i++) object('elec.light', 800 + (i % 3) * 1800, 800 + Math.floor(i / 3) * 1200, { networks: ['light'], showCircuit: true })
  const socket = object('elec.socket', 1500, 3900, { rotation: 180, props: { count: 2 }, networks: ['plugs'], showCircuit: true })
  object('elec.socket', 4500, 3900, { rotation: 180, networks: ['plugs'], showCircuit: true })
  object('arch.washer', 5300, 3500, { networks: ['wash'] })
  object('elec.socket', 100, 2000, { rotation: 90 })
  await open(d)
  await app((oc) => oc.run('view.zoomToFit'))
  await app((oc) => oc.run('view.panel.circuits'))
  await page.waitForTimeout(400)
  await shot('circuits panel and plan')
  await shot('panel', '[data-panel="circuits"]')

  await app((oc, id) => oc.store.select([id]), socket)
  await page.waitForTimeout(300)
  await shot('socket properties', '[data-panel="properties"]')

  await app((oc) =>
    oc.store.apply([
      { op: 'add_node', node: { type: 'table', id: 'balance', parent: 'page_1', layer: 'layer_1', x: 7000, y: 0, schedule: 'circuits', title: 'Circuits', size: 120 } },
      { op: 'add_node', node: { type: 'table', id: 'diagram', parent: 'page_1', layer: 'layer_1', x: 7000, y: 2500, schedule: 'diagram', title: 'Single-line diagram', size: 120 } },
    ]),
  )
  await app((oc) => oc.store.select([]))
  await app((oc) => oc.run('view.zoomToFit'))
  await page.waitForTimeout(500)
  await shot('tables')
  await app((oc) => oc.store.select(['diagram']))
  await app((oc) => oc.run('view.zoomToSelection'))
  await page.waitForTimeout(500)
  await shot('diagram')
  await app((oc) => oc.store.select(['balance']))
  await app((oc) => oc.run('view.zoomToSelection'))
  await page.waitForTimeout(500)
  await shot('balance')
  return app((oc) => oc.core.panelOf(oc.state().doc, oc.registry))
}
