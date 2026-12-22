import type { Probe } from '../probe'

/*
 * #128: what one step of a scrub costs in the page's 3D. A house of two levels, F3, the level below
 * seen through, then its opacity dragged with Alt (as levels.e2e.ts does): the time each mouse step
 * took, the functions a CPU profile found busiest (`(program)` is the browser's own work: drawing
 * the 3D without a graphics card is counted there), and the performance monitor's spans by name.
 */
export default async function ({ open, app, page, building }: Probe) {
  const d = building()
  const [ground, first] = d.levels(2)
  d.box(0, 0, 4000, 3000, { parent: ground })
  d.box(0, 0, 4000, 3000, { parent: first })
  await open(d)
  await app((oc) => oc.show('Level 1'))
  await page.keyboard.press('F3')
  await page.locator('.stage-3d canvas').waitFor()
  await page.waitForTimeout(2000)
  await page.locator('.view-choice').click()
  const settings = page.getByRole('dialog', { name: '3D settings' })
  await settings.getByRole('button', { name: 'Visibility of other levels' }).click()
  const panel = settings.getByRole('group', { name: 'Visibility of other levels' })
  await panel.locator('.faint-level').filter({ hasText: 'Level 0' }).getByRole('radio', { name: 'See-through', exact: true }).click()
  await page.waitForTimeout(1500)
  const field = (await panel.getByRole('textbox', { name: 'Opacity of the levels seen through' }).boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  await cdp.send('Profiler.start')
  await app((oc) => oc.core.setProfiling(true))
  await app((oc) => void oc.core.takeMeasures())
  await page.keyboard.down('Alt')
  await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2)
  await page.mouse.down()
  const steps: number[] = []
  for (let i = 1; i <= 5; i++) {
    const t = Date.now()
    await page.mouse.move(field.x + field.width / 2 + 4 * i, field.y + field.height / 2)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    steps.push(Date.now() - t)
  }
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await page.waitForTimeout(500)
  const { profile } = await cdp.send('Profiler.stop')
  const self = new Map<string, number>()
  const byId = new Map(profile.nodes.map((n: any) => [n.id, n]))
  const dt = profile.timeDeltas ?? []
  profile.samples?.forEach((id: number, i: number) => {
    const n: any = byId.get(id)
    const f = n.callFrame
    const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber}`
    self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000)
  })
  const hot = [...self].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, ms]) => `${Math.round(ms)} ms ${k}`)
  const totals = await app((oc) => {
    const { spans, counts } = oc.core.takeMeasures()
    const by: Record<string, { n: number; ms: number }> = {}
    for (const s of spans) {
      const one = (by[s.name] ??= { n: 0, ms: 0 })
      one.n++
      one.ms += s.ms
    }
    return { spans: Object.entries(by).sort((a, b) => b[1].ms - a[1].ms).slice(0, 25).map(([name, { n, ms }]) => `${Math.round(ms)} ms  ${n}×  ${name}`), counts: Object.fromEntries(counts) }
  })
  return { steps, hot, ...totals }
}
