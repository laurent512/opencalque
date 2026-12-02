import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { standardRegistry } from '../../warehouse/src'
import { groupedPlan, random, randomEdit } from './random-edits'
import { applyEdit, applyOps, checkDerived, createDocument, leavesOf, massing, pagesOf, placedFootprint, primitiveBounds, readDocument, transformPrimitive, unionBounds, wallPolygons, type Bounds, type Document, type Node, type Op } from '../src'

/*
 * What is kept of the walls (their outlines, `wallPolygons`, a query of `derive/`) stays what it
 * would be worked out from nothing, through edits made at random on the drawings of 1.0 as the
 * editor makes them: ends and whole walls moved, doors and windows slid, things and layers hidden,
 * walls put on top, added and deleted. With `checkDerived` on, each outline given is compared with
 * one worked out from nothing, and a difference fails, naming the wall.
 */

const folder = join(import.meta.dirname, 'fixtures/drawings')
const registry = standardRegistry()

beforeAll(() => checkDerived(true))
afterAll(() => checkDerived(false))

describe('the outlines of walls kept', () => {
  const drawings: [string, () => Document][] = [
    ...readdirSync(folder)
      .filter((name) => name.endsWith('.opencalque'))
      .map((file): [string, () => Document] => [file.replace(/\.opencalque$/, ''), () => readDocument(JSON.parse(readFileSync(join(folder, file), 'utf8'))).doc]),
    ['a plan of walls in groups', groupedPlan],
  ]
  for (const [name, open] of drawings) {
    for (const seed of [1, 2, 3]) {
      it(`stay right through random edits of ${name} (seed ${seed})`, () => {
        let doc = open()
        const page = pagesOf(doc)[0].id
        const rand = random(seed)
        const outlines = () => {
          for (const node of leavesOf(doc, page)) if (node.type === 'wall') wallPolygons(node, doc, registry)
          // The plan raised, which keeps the solids of each wall (`solidsOfWall`).
          massing(doc, page, registry)
        }
        outlines()
        for (let step = 0; step < 40; step++) {
          const ops = randomEdit(doc, page, rand, step, registry)
          if (ops.length === 0) continue
          try {
            doc = applyEdit(doc, ops, registry).doc
          } catch {
            continue
          }
          outlines()
        }
      })
    }
  }
})

describe('the outline of a wall kept', () => {
  const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
  const outline = (doc: Document, id: string) => wallPolygons(doc.nodes[id] as Node & { type: 'wall' }, doc, registry)

  it('gets back what a door cut when the layer of the door is hidden', () => {
    const doc = applyOps(createDocument('Plan'), [
      { op: 'add_layer', layer: { id: 'doors', name: 'Doors' } },
      add({ type: 'wall', id: 'w', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 }),
      add({ type: 'parametric', id: 'door', layer: 'doors', kind: 'arch.door', props: { width: 900 }, x: 3000, y: 0, rotation: 0 }),
    ])
    outline(doc, 'w')
    outline(applyOps(doc, [{ op: 'update_layer', id: 'doors', patch: { visible: false } }]), 'w')
  })

  it('changes when it is stacked over a wall of another material it ends in', () => {
    const doc = applyOps(createDocument('Plan'), [
      { op: 'add_material', material: { id: 'brick', name: 'Brick' } },
      { op: 'add_material', material: { id: 'plaster', name: 'Plaster' } },
      add({ type: 'wall', id: 'w', a: { x: 3000, y: 3000 }, b: { x: 3000, y: 0 }, thickness: 100, material: 'plaster', order: 'a0' }),
      add({ type: 'wall', id: 'host', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 300, material: 'brick', order: 'a1' }),
    ])
    outline(doc, 'w')
    outline(applyOps(doc, [{ op: 'update_node', id: 'w', patch: { order: 'a2' } }]), 'w')
  })

  it('changes when the group of the wall it ends in goes under it', () => {
    const doc = applyOps(createDocument('Plan'), [
      { op: 'add_material', material: { id: 'brick', name: 'Brick' } },
      { op: 'add_material', material: { id: 'plaster', name: 'Plaster' } },
      add({ type: 'wall', id: 'w', a: { x: 3000, y: 3000 }, b: { x: 3000, y: 0 }, thickness: 100, material: 'plaster', order: 'a1' }),
      add({ type: 'group', id: 'g', order: 'a2' }),
      add({ type: 'wall', id: 'host', parent: 'g', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 300, material: 'brick', order: 'a0' }),
    ])
    outline(doc, 'w')
    // Neither wall changes: only the group goes under the wall.
    outline(applyOps(doc, [{ op: 'update_node', id: 'g', patch: { order: 'a0' } }]), 'w')
  })

})

describe('the solids of a wall kept', () => {
  it('rise as high as their page says its walls are, when that changes', () => {
    const doc = applyOps(createDocument('Plan'), [{ op: 'add_node', node: { type: 'wall', id: 'w', parent: 'page_1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200 } } as Op])
    massing(doc, 'page_1', registry)
    const higher = applyOps(doc, [{ op: 'update_node', id: 'page_1', patch: { wallHeight: 3200 } }])
    expect(massing(higher, 'page_1', registry).find((solid) => solid.node === 'w')!.top).toBe(3200)
  })
})

describe('the footprint of an object placed', () => {
  it('holds all its kind builds, however it is turned, scaled or mirrored, for every kind that ships', () => {
    const footprint = placedFootprint(registry)
    const rand = random(7)
    for (const [id, kind] of registry.parametric) {
      for (let i = 0; i < 4; i++) {
        const node = { id: 'o', type: 'parametric', parent: 'page_1', order: 'a0', kind: id, props: {}, x: rand() * 10_000 - 5000, y: rand() * 10_000 - 5000, rotation: rand() * 360, scale: 0.5 + rand() * 2, flipX: rand() < 0.5 } as Node & { type: 'parametric' }
        let drawn: Bounds | null = null
        try {
          drawn = kind.build(registry.resolveProps(kind, node.props), {}).reduce<Bounds | null>((sum, p) => unionBounds(sum, primitiveBounds(transformPrimitive(p, node))), null)
        } catch {
          continue
        }
        const box = footprint(node)
        if (!drawn) continue
        expect(box, id).not.toBeNull()
        expect(box!.minX <= drawn.minX + 1e-6 && box!.minY <= drawn.minY + 1e-6 && box!.maxX >= drawn.maxX - 1e-6 && box!.maxY >= drawn.maxY - 1e-6, `${id} turned ${node.rotation}`).toBe(true)
      }
    }
  })
})
