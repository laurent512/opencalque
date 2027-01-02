import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { standardRegistry } from '../../warehouse/src'
import { applyEdit, buildScene, childrenOf, equalValues, moveOps, pagesOf, readDocument, sceneAfterViewpoints, setProfiling, takeMeasures, wallFollowOps, type Document, type Op, type SceneItem } from '../src'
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

/** The first item not marked stale that differs from the scene built from nothing: what a gesture keeps or draws exactly. */
function freshDifference(kept: SceneItem[], fresh: SceneItem[]): string | null {
  if (kept.length !== fresh.length) return `${kept.length} items, not ${fresh.length}`
  for (let i = 0; i < kept.length; i++) {
    if (kept[i].stale) continue
    const one = sceneDifference([kept[i]], [fresh[i]])
    if (one) return one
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

  it('draws the shade for the screen again at every step, following what moved, and never works out the exact one', () => {
    const doc = withSun()
    let previous = { doc, scene: buildScene(doc, 'page_1', registry, undefined, { live: true }) }
    setProfiling(true)
    takeMeasures()
    for (let step = 1; step <= 3; step++) {
      // The sofa, which casts a shade, dragged.
      const next = applyEdit(doc, moveOps(doc, doc.nodes.sofa, { x: step * 300, y: 0 }), registry).doc
      const scene = buildScene(next, 'page_1', registry, previous, { settling: true, live: true })
      expect(sunOf(scene).stale).toBeUndefined()
      expect(sunOf(scene).prims).not.toEqual(sunOf(previous.scene).prims)
      expect(sceneDifference(scene, buildScene(next, 'page_1', registry, undefined, { live: true }))).toBeNull()
      previous = { doc: next, scene }
    }
    // Let go: the same.
    buildScene(previous.doc, 'page_1', registry, previous, { live: true })
    expect(takeMeasures().counts.get('sun: shade worked out') ?? 0).toBe(0)
    setProfiling(false)
  })

  it('gives up the shade while much is moved at once, and draws it again once the gesture ends', () => {
    // Twenty-five sofas besides the plan: more than the sun follows at once.
    const sofas = Array.from({ length: 25 }, (_, i): Op => ({ op: 'add_node', node: { type: 'parametric', id: `sofa-${i}`, parent: 'page_1', kind: 'arch.sofa', props: {}, x: 10_000 + (i % 5) * 2500, y: Math.floor(i / 5) * 2000 } as never }))
    const doc = applyEdit(withSun(), sofas, registry).doc
    const veiled = (item: SceneItem) => item.prims.some((prim) => prim.veil)
    let previous = { doc, scene: buildScene(doc, 'page_1', registry, undefined, { live: true }) }
    expect(veiled(sunOf(previous.scene))).toBe(true)
    // One sofa: the shade follows it.
    const one = applyEdit(doc, moveOps(doc, doc.nodes['sofa-0'], { x: 300, y: 0 }), registry).doc
    expect(veiled(sunOf(buildScene(one, 'page_1', registry, previous, { settling: true, live: true })))).toBe(true)
    // All of them: no shade while they move.
    const all = Object.values(doc.nodes).filter((node) => node.type === 'parametric' && node.id.startsWith('sofa-'))
    const moved = applyEdit(doc, all.flatMap((node) => moveOps(doc, node, { x: 300, y: 0 })), registry).doc
    const during = buildScene(moved, 'page_1', registry, previous, { settling: true, live: true })
    expect(veiled(sunOf(during))).toBe(false)
    expect(sunOf(during).stale).toBe(true)
    // Let go: the shade, as built from nothing.
    previous = { doc: moved, scene: during }
    const after = buildScene(moved, 'page_1', registry, previous, { live: true })
    expect(veiled(sunOf(after))).toBe(true)
    expect(sceneDifference(after, buildScene(moved, 'page_1', registry, undefined, { live: true }))).toBeNull()
  })

  it('moves the drawing of what moved whole while much is moved at once, and draws it again once the gesture ends', () => {
    // The drawing of every kind, hatches and all, every part of it dragged together.
    let doc = readDocument(JSON.parse(readFileSync(join(folder, 'every-kind.opencalque'), 'utf8'))).doc
    const page = pagesOf(doc)[0].id
    const top = childrenOf(doc, page).filter((node) => node.type !== 'paper')
    expect(top.length).toBeGreaterThan(20)
    let previous = { doc, scene: buildScene(doc, page, registry, undefined, { live: true }) }
    setProfiling(true)
    takeMeasures()
    for (let step = 1; step <= 3; step++) {
      const d = { x: step * 250, y: step * 100 }
      const next = applyEdit(doc, [...top.flatMap((node) => moveOps(doc, node, d)), ...wallFollowOps(doc, top, d, registry)], registry).doc
      previous = { doc: next, scene: buildScene(next, page, registry, previous, { settling: true, live: true }) }
      // What is not drawn moved is drawn as from nothing, even while the gesture goes on.
      expect(freshDifference(previous.scene, buildScene(next, page, registry, undefined, { live: true }))).toBeNull()
    }
    expect(takeMeasures().counts.get('scene: moved whole') ?? 0).toBeGreaterThan(20)
    setProfiling(false)
    expect(previous.scene.filter((item) => item.stale).length).toBeGreaterThan(20)
    // Let go: everything drawn again, as from nothing.
    const after = buildScene(previous.doc, page, registry, previous, { live: true })
    expect(after.some((item) => item.stale)).toBe(false)
    expect(sceneDifference(after, buildScene(previous.doc, page, registry, undefined, { live: true }))).toBeNull()
  })

  it('keeps what lies away from a large group dragged, and draws exactly what is near it', () => {
    // A floor of a hundred and twenty walls in a group, far from the plan, and dragged towards it.
    const floor: Op[] = [{ op: 'add_node', node: { type: 'group', id: 'floor', parent: 'page_1' } as never }]
    for (let i = 0; i < 120; i++) floor.push({ op: 'add_node', node: { type: 'wall', id: `f${i}`, parent: 'floor', a: { x: 40_000 + (i % 12) * 1000, y: Math.floor(i / 12) * 1000 }, b: { x: 40_500 + (i % 12) * 1000, y: Math.floor(i / 12) * 1000 }, thickness: 100 } as never })
    // A wall left where it is, ending against the side of one of the floor's: its end changes as the floor moves away.
    floor.push({ op: 'add_node', node: { type: 'wall', id: 'tee', parent: 'page_1', a: { x: 40_250, y: -3000 }, b: { x: 40_250, y: 0 }, thickness: 100 } as never })
    const doc = applyEdit(withSun(), floor, registry).doc
    let previous = { doc, scene: buildScene(doc, 'page_1', registry, undefined, { live: true }) }
    for (let step = 1; step <= 4; step++) {
      const d = { x: -step * 7000, y: step * 300 }
      const next = applyEdit(doc, [...moveOps(doc, doc.nodes.floor, d), ...wallFollowOps(doc, [doc.nodes.floor], d, registry)], registry).doc
      previous = { doc: next, scene: buildScene(next, 'page_1', registry, previous, { settling: true, live: true }) }
      expect(freshDifference(previous.scene, buildScene(next, 'page_1', registry, undefined, { live: true })), `step ${step}`).toBeNull()
    }
    const after = buildScene(previous.doc, 'page_1', registry, previous, { live: true })
    expect(sceneDifference(after, buildScene(previous.doc, 'page_1', registry, undefined, { live: true }))).toBeNull()
  })

  it('counts nothing again in a table of quantities while a gesture is under way, and does at its end', () => {
    const doc = applyEdit(withSun(), [{ op: 'add_node', node: { type: 'table', id: 'quantities', parent: 'page_1', x: 20_000, y: 0, schedule: 'walls' } as never }], registry).doc
    const scene = buildScene(doc, 'page_1', registry, undefined, { live: true })
    const moved = applyEdit(doc, moveOps(doc, doc.nodes.n2, { x: 500, y: 0 }), registry).doc
    const during = buildScene(moved, 'page_1', registry, { doc, scene }, { settling: true, live: true })
    const table = (items: SceneItem[]) => items.find((item) => item.id === 'quantities')!
    expect(table(during).stale).toBe(true)
    // Released: the same drawing as the last step showed, built without the gesture.
    expect(sceneAfterViewpoints(moved, during, moved, 'page_1', registry)).toBeNull()
    const after = buildScene(moved, 'page_1', registry, { doc: moved, scene: during }, { live: true })
    expect(table(after).stale).toBeUndefined()
    expect(sceneDifference(after, buildScene(moved, 'page_1', registry, undefined, { live: true }))).toBeNull()
  })

  it('draws a table of areas again when a shape it counts changes', () => {
    const doc = applyEdit(withSun(), [
      { op: 'add_node', node: { type: 'rect', id: 'outline', parent: 'page_1', x: 0, y: 20_000, width: 5000, height: 4000, counted: 'add' } as never },
      { op: 'add_node', node: { type: 'table', id: 'areas', parent: 'page_1', x: 20_000, y: 0, schedule: 'areas' } as never },
    ], registry).doc
    const scene = buildScene(doc, 'page_1', registry)
    const wider = applyEdit(doc, [{ op: 'update_node', id: 'outline', patch: { width: 6000 } }], registry).doc
    expect(sceneDifference(buildScene(wider, 'page_1', registry, { doc, scene }), buildScene(wider, 'page_1', registry))).toBeNull()
  })

  it('is the scene built from nothing once the gesture ends, through random gestures', () => {
    const doc0 = applyEdit(withSun(), [{ op: 'add_node', node: { type: 'table', id: 'quantities', parent: 'page_1', x: 20_000, y: 0, schedule: 'walls' } as never }], registry).doc
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      let doc = doc0
      const rand = random(seed)
      let scene = buildScene(doc, 'page_1', registry, undefined, { live: true })
      for (let gesture = 0; gesture < 6; gesture++) {
        // A few steps with the gesture under way, each from the one before, as the canvas builds them.
        for (let step = 0; step < 4; step++) {
          const ops = randomEdit(doc, 'page_1', rand, gesture * 10 + step, registry)
          if (ops.length === 0) continue
          try {
            const next = applyEdit(doc, ops, registry).doc
            scene = buildScene(next, 'page_1', registry, { doc, scene }, { settling: true, live: true })
            doc = next
          } catch {
            continue
          }
        }
        scene = buildScene(doc, 'page_1', registry, { doc, scene }, { live: true })
        expect(sceneDifference(scene, buildScene(doc, 'page_1', registry, undefined, { live: true })), `seed ${seed}, gesture ${gesture}`).toBeNull()
      }
    }
  })
})
