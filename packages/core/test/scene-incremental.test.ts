import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { standardRegistry } from '../../warehouse/src'
import { applyEdit, buildScene, childrenOf, equalValues, moveOps, pagesOf, readDocument, sceneAfterViewpoints, setProfiling, setShadeWorker, shadeArrived, shadeOf, takeMeasures, wallFollowOps, type Document, type SceneItem, type ShadeJob } from '../src'
import { groupedPlan, random, randomEdit } from './random-edits'

/*
 * A scene built from the one before (`buildScene`'s `previous`), which keeps the items an edit left
 * alone, is the scene built from nothing: at every step of edits made at random on the drawings of
 * 1.0, as the canvas builds it during a drag. An item kept that should have been drawn again fails,
 * naming it.
 */

const folder = join(import.meta.dirname, 'fixtures/drawings')
const registry = standardRegistry()

/** The first item that differs between two scenes, in words; null when they are the same. */
export function sceneDifference(kept: SceneItem[], fresh: SceneItem[]): string | null {
  if (kept.length !== fresh.length) return `${kept.length} items, not ${fresh.length}`
  for (let i = 0; i < kept.length; i++) {
    const [k, f] = [kept[i], fresh[i]]
    if (k.id !== f.id) return `item ${i} is ${k.id}, not ${f.id}`
    if (!equalValues(k.prims, f.prims) || !equalValues(k.bounds, f.bounds) || k.locked !== f.locked) return `${k.node.type} ${k.id} kept as it was, drawn otherwise now`
  }
  return null
}

describe('a scene built from the one before', () => {
  const drawings: [string, () => Document][] = [
    ...readdirSync(folder)
      .filter((name) => name.endsWith('.opencalque'))
      .map((file): [string, () => Document] => [file.replace(/\.opencalque$/, ''), () => readDocument(JSON.parse(readFileSync(join(folder, file), 'utf8'))).doc]),
    ['a plan of walls in groups', groupedPlan],
  ]
  for (const [name, open] of drawings) {
    for (const seed of [1, 2, 3, 4]) {
      it(`is the scene built from nothing, through random edits of ${name} (seed ${seed})`, () => {
        let doc: Document = open()
        const page = pagesOf(doc)[0].id
        const rand = random(seed)
        let scene = buildScene(doc, page, registry)
        for (let step = 0; step < 40; step++) {
          const ops = randomEdit(doc, page, rand, step, registry)
          if (ops.length === 0) continue
          let next: Document
          try {
            next = applyEdit(doc, ops, registry).doc
          } catch {
            continue
          }
          const kept = buildScene(next, page, registry, { doc, scene })
          expect(sceneDifference(kept, buildScene(next, page, registry)), `step ${step}: ${JSON.stringify(ops).slice(0, 200)}`).toBeNull()
          ;[doc, scene] = [next, kept]
        }
      })
    }
  }
})

describe('a scene built from the one before, a group changed', () => {
  const cases: [string, (doc: Document, id: string) => Record<string, unknown>][] = [
    ['hidden', () => ({ visible: false })],
    ['put at the bottom', () => ({ order: 'Zz' })],
    ['put at the top', () => ({ order: 'b00' })],
  ]
  for (const id of ['north', 'inner', 'living']) {
    for (const [what, patch] of cases) {
      it(`is the scene built from nothing: ${id} ${what}`, () => {
        const doc = groupedPlan()
        const scene = buildScene(doc, 'page_1', registry)
        const next = applyEdit(doc, [{ op: 'update_node', id, patch: patch(doc, id) }], registry).doc
        expect(sceneDifference(buildScene(next, 'page_1', registry, { doc, scene }), buildScene(next, 'page_1', registry))).toBeNull()
      })
    }
  }
})

describe('a scene built while a gesture is under way', () => {
  const withSun = () => applyEdit(groupedPlan(), [{ op: 'add_node', node: { type: 'sun', id: 'sun', parent: 'page_1', x: -5000, y: -5000, date: '2026-03-21', time: '15:00' } as never }], registry).doc
  const sunOf = (scene: SceneItem[]) => scene.find((item) => item.id === 'sun')!

  it('keeps the shade as it was, marked stale, and draws it again once the gesture ends', () => {
    const doc = withSun()
    const scene = buildScene(doc, 'page_1', registry)
    // The sofa, which casts a shade, dragged.
    const moved = applyEdit(doc, moveOps(doc, doc.nodes.sofa, { x: 600, y: 0 }), registry).doc
    const during = buildScene(moved, 'page_1', registry, { doc, scene }, { settling: true })
    expect(sunOf(during).stale).toBe(true)
    expect(sunOf(during).prims).toBe(sunOf(scene).prims)
    // Released: the same drawing as the last step showed, built without the gesture.
    expect(sceneAfterViewpoints(moved, during, moved, 'page_1', registry)).toBeNull()
    const after = buildScene(moved, 'page_1', registry, { doc: moved, scene: during })
    expect(sunOf(after).stale).toBeUndefined()
    expect(sceneDifference(after, buildScene(moved, 'page_1', registry))).toBeNull()
  })

  it('counts nothing again in a table of quantities while a gesture is under way, and does at its end', () => {
    const doc = applyEdit(withSun(), [{ op: 'add_node', node: { type: 'table', id: 'quantities', parent: 'page_1', x: 20_000, y: 0, schedule: 'walls' } as never }], registry).doc
    const scene = buildScene(doc, 'page_1', registry)
    const moved = applyEdit(doc, moveOps(doc, doc.nodes.n2, { x: 500, y: 0 }), registry).doc
    const during = buildScene(moved, 'page_1', registry, { doc, scene }, { settling: true })
    const table = (items: SceneItem[]) => items.find((item) => item.id === 'quantities')!
    expect(table(during).stale).toBe(true)
    expect(sceneDifference(buildScene(moved, 'page_1', registry, { doc: moved, scene: during }), buildScene(moved, 'page_1', registry))).toBeNull()
  })

  it('works out no shade while everything is dragged, the sun with it, and the right one at the end', () => {
    const doc = withSun()
    const scene = buildScene(doc, 'page_1', registry)
    const top = childrenOf(doc, 'page_1')
    let previous = { doc, scene }
    setProfiling(true)
    takeMeasures()
    for (let step = 1; step <= 3; step++) {
      const d = { x: step * 300, y: step * 100 }
      const next = applyEdit(doc, [...top.flatMap((node) => moveOps(doc, node, d)), ...wallFollowOps(doc, top, d, registry)], registry).doc
      previous = { doc: next, scene: buildScene(next, 'page_1', registry, previous, { settling: true }) }
      expect(sunOf(previous.scene).stale).toBe(true)
    }
    const during = takeMeasures().counts.get('sun: shade worked out') ?? 0
    const after = buildScene(previous.doc, 'page_1', registry, previous)
    setProfiling(false)
    expect(during).toBe(0)
    expect(sceneDifference(after, buildScene(previous.doc, 'page_1', registry))).toBeNull()
  })

  it('is the scene built from nothing once the gesture ends, through random gestures', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      let doc = withSun()
      const rand = random(seed)
      let scene = buildScene(doc, 'page_1', registry)
      for (let gesture = 0; gesture < 6; gesture++) {
        // A few steps with the gesture under way, each from the one before, as the canvas builds them.
        for (let step = 0; step < 4; step++) {
          const ops = randomEdit(doc, 'page_1', rand, gesture * 10 + step, registry)
          if (ops.length === 0) continue
          try {
            const next = applyEdit(doc, ops, registry).doc
            scene = buildScene(next, 'page_1', registry, { doc, scene }, { settling: true })
            doc = next
          } catch {
            continue
          }
        }
        scene = buildScene(doc, 'page_1', registry, { doc, scene })
        expect(sceneDifference(scene, buildScene(doc, 'page_1', registry)), `seed ${seed}, gesture ${gesture}`).toBeNull()
      }
    }
  })
})

describe('a sun whose shade is worked out by a worker', () => {
  const withSun = () => applyEdit(groupedPlan(), [{ op: 'add_node', node: { type: 'sun', id: 'sun', parent: 'page_1', x: -5000, y: -5000, date: '2026-03-21', time: '15:00' } as never }], registry).doc
  const sunOf = (scene: SceneItem[]) => scene.find((item) => item.id === 'sun')!
  afterEach(() => setShadeWorker(null))

  it('is drawn pending while it is on its way, asked for once, and as it is once it has arrived', () => {
    const jobs: ShadeJob[] = []
    setShadeWorker({ work: (job) => void jobs.push(job) })
    // Another hour than any test before, so that nothing of it is known yet.
    const doc = applyEdit(withSun(), [{ op: 'update_node', id: 'sun', patch: { time: '10:10' } }], registry).doc
    setProfiling(true)
    takeMeasures()
    let scene = buildScene(doc, 'page_1', registry, undefined, { defer: true })
    expect(sunOf(scene).pending).toBe(true)
    scene = buildScene(doc, 'page_1', registry, { doc, scene }, { defer: true })
    expect(sunOf(scene).pending).toBe(true)
    expect(takeMeasures().counts.get('sun: shade worked out') ?? 0).toBe(0)
    setProfiling(false)
    expect(jobs).toHaveLength(1)
    // The worker answers: worked out from what it was handed alone.
    shadeArrived(jobs[0], shadeOf(jobs[0].input, jobs[0].towards, jobs[0].altitude))
    scene = buildScene(doc, 'page_1', registry, { doc, scene }, { defer: true })
    expect(sunOf(scene).pending).toBeUndefined()
    setShadeWorker(null)
    expect(sceneDifference(scene, buildScene(doc, 'page_1', registry))).toBeNull()
  })

  it('shows its shade as soon as it arrives, while the gesture goes on with the pointer still', () => {
    const jobs: ShadeJob[] = []
    setShadeWorker({ work: (job) => void jobs.push(job) })
    const doc = withSun()
    let scene = buildScene(doc, 'page_1', registry)
    // Turned to another hour during a drag: the new hour's shade is on its way.
    const turned = applyEdit(doc, [{ op: 'update_node', id: 'sun', patch: { time: '10:30' } }], registry).doc
    scene = buildScene(turned, 'page_1', registry, { doc, scene }, { settling: true, defer: true })
    expect(sunOf(scene).pending).toBe(true)
    shadeArrived(jobs[0], shadeOf(jobs[0].input, jobs[0].towards, jobs[0].altitude))
    // The pointer has not moved: the same drawing, the gesture still under way.
    scene = buildScene(turned, 'page_1', registry, { doc: turned, scene }, { settling: true, defer: true })
    expect(sunOf(scene).pending).toBeUndefined()
  })

  it('is worked out at once again when the worker fails', () => {
    const jobs: ShadeJob[] = []
    setShadeWorker({ work: (job) => void jobs.push(job) })
    const doc = applyEdit(withSun(), [{ op: 'update_node', id: 'sun', patch: { time: '10:20' } }], registry).doc
    let scene = buildScene(doc, 'page_1', registry, undefined, { defer: true })
    expect(sunOf(scene).pending).toBe(true)
    // The editor's worker failed: it gives the job back and is taken away.
    shadeArrived(jobs[0], false)
    setShadeWorker(null)
    scene = buildScene(doc, 'page_1', registry, { doc, scene }, { defer: true })
    expect(sunOf(scene).pending).toBeUndefined()
    expect(sceneDifference(scene, buildScene(doc, 'page_1', registry))).toBeNull()
  })
})
