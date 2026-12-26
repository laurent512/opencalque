import type { Probe } from '../probe'

/*
 * The sheet a trade hands its craftsman, made by the test model of the dev server ("sheet") on a
 * plan of two rooms with sockets, a bench and kitchen units: its card with the sheet small, the
 * sheet large in its window, then approved, opened as a page. Needs a dev server (`--url`).
 */
export default async function ({ app, shot, page }: Probe) {
  await app((oc) => oc.prefs.setState((s) => ({ ai: { ...s.ai, provider: 'test', team: false, apply: 'approve', test: { model: 'quick' } } })))
  // Written out whole: a function named inside what runs in the page breaks there (`__name`).
  await app((oc) =>
    oc.store.apply([
      { op: 'add_node', node: { id: 'top', type: 'wall', parent: 'page_1', a: { x: 0, y: 0 }, b: { x: 10000, y: 0 }, thickness: 200 } },
      { op: 'add_node', node: { id: 'right', type: 'wall', parent: 'page_1', a: { x: 10000, y: 0 }, b: { x: 10000, y: 4000 }, thickness: 200 } },
      { op: 'add_node', node: { id: 'bottom', type: 'wall', parent: 'page_1', a: { x: 10000, y: 4000 }, b: { x: 0, y: 4000 }, thickness: 200 } },
      { op: 'add_node', node: { id: 'left', type: 'wall', parent: 'page_1', a: { x: 0, y: 4000 }, b: { x: 0, y: 0 }, thickness: 200 } },
      { op: 'add_node', node: { id: 'mid', type: 'wall', parent: 'page_1', a: { x: 5000, y: 0 }, b: { x: 5000, y: 4000 }, thickness: 100 } },
      { op: 'add_node', node: { id: 'living', type: 'room', parent: 'page_1', name: 'Living room', x: 2500, y: 2000 } },
      { op: 'add_node', node: { id: 'kitchen', type: 'room', parent: 'page_1', name: 'Kitchen', x: 7500, y: 2000 } },
      { op: 'add_node', node: { id: 's1', type: 'parametric', parent: 'page_1', kind: 'elec.socket', props: {}, x: 1000, y: 100 } },
      { op: 'add_node', node: { id: 's2', type: 'parametric', parent: 'page_1', kind: 'elec.socket', props: {}, x: 3000, y: 100 } },
      { op: 'add_node', node: { id: 's3', type: 'parametric', parent: 'page_1', kind: 'elec.socket', props: {}, x: 7000, y: 100 } },
      { op: 'add_node', node: { id: 'bench', type: 'parametric', parent: 'page_1', kind: 'arch.banquette', props: {}, x: 2500, y: 3900, rotation: 180 } },
      { op: 'add_node', node: { id: 'unit1', type: 'parametric', parent: 'page_1', kind: 'arch.baseunit', props: {}, x: 6500, y: 100 } },
      { op: 'add_node', node: { id: 'unit2', type: 'parametric', parent: 'page_1', kind: 'arch.baseunit', props: {}, x: 7100, y: 100 } },
    ] as never),
  )
  if (!(await page.locator('.assistant-composer').isVisible())) await app((oc) => oc.run('view.panel.assistant'))
  const box = page.locator('.assistant-composer textarea')
  await box.fill('make the electrician sheet')
  await box.press('Enter')
  await page.locator('.sheet-thumbnail img').waitFor()
  await page.waitForTimeout(300)
  await shot('card')
  await page.locator('.proposal-card .proposal-eye').click()
  await page.locator('.sheet-preview img').waitFor()
  await page.waitForTimeout(300)
  await shot('preview')
  await page.keyboard.press('Escape')
  await page.locator('.proposal-card .pill.active').click()
  await page.locator('.proposal-line.applied').waitFor()
  await page.waitForTimeout(200)
  await shot('applied')
  await page.locator('.proposal-sheet-actions .text-button', { hasText: /Open the page/ }).click()
  await page.waitForTimeout(500)
  await shot('page')
  return app((oc) => {
    const { doc, page: shown } = oc.store.useStore.getState()
    return { page: doc.nodes[shown]?.name, layers: Object.values(doc.layers).map((l) => l.name) }
  })
}
