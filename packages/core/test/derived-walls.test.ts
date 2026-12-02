import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateKeyBetween } from 'fractional-indexing'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { standardRegistry } from '../../warehouse/src'
import { applyEdit, applyOps, checkDerived, createDocument, leavesOf, openingSpan, pagesOf, placedFootprint, primitiveBounds, readDocument, transformPrimitive, unionBounds, wallPolygons, type Bounds, type Document, type Node, type Op } from '../src'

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

/** A generator of numbers from a seed, so that a failure can be run again. */
function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function edit(doc: Document, page: string, rand: () => number, step: number): Op[] {
  const leaves = leavesOf(doc, page)
  const pick = <T,>(list: T[]): T | undefined => list[Math.floor(rand() * list.length)]
  const walls = leaves.filter((node): node is Node & { type: 'wall' } => node.type === 'wall')
  const openings = leaves.filter((node) => openingSpan(node, registry) !== null)
  const wall = pick(walls)
  const shift = () => Math.round((rand() - 0.5) * 1200)
  const choice = rand()
  if (wall && choice < 0.25) return [{ op: 'update_node', id: wall.id, patch: { a: { x: wall.a.x + shift(), y: wall.a.y + shift() } } }]
  if (wall && choice < 0.4) {
    const [dx, dy] = [shift(), shift()]
    return [{ op: 'update_node', id: wall.id, patch: { a: { x: wall.a.x + dx, y: wall.a.y + dy }, b: { x: wall.b.x + dx, y: wall.b.y + dy } } }]
  }
  const opening = pick(openings)
  if (opening && 'x' in opening && choice < 0.55) return [{ op: 'update_node', id: opening.id, patch: { x: opening.x + shift() } }]
  const any = pick(leaves)
  if (any && choice < 0.65) return [{ op: 'update_node', id: any.id, patch: { visible: any.visible === false } }]
  const layer = pick(Object.values(doc.layers))
  if (layer && choice < 0.72) return [{ op: 'update_layer', id: layer.id, patch: { visible: layer.visible === false } }]
  if (wall && choice < 0.8) {
    const top = leaves.reduce((most, node) => (node.parent === wall.parent && node.order > most ? node.order : most), wall.order)
    return [{ op: 'update_node', id: wall.id, patch: { order: generateKeyBetween(top, null) } }]
  }
  if (wall && choice < 0.9) return [{ op: 'add_node', node: { ...wall, id: `copy-${step}`, order: undefined, a: { x: wall.a.x + shift(), y: wall.a.y }, b: { x: wall.b.x, y: wall.b.y + shift() } } as never }]
  if (wall && walls.length > 2) return [{ op: 'remove_node', id: wall.id }]
  return []
}

describe('the outlines of walls kept', () => {
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.opencalque'))) {
    for (const seed of [1, 2]) {
      it(`stay right through random edits of ${file.replace(/\.opencalque$/, '')} (seed ${seed})`, () => {
        let { doc } = readDocument(JSON.parse(readFileSync(join(folder, file), 'utf8')))
        const page = pagesOf(doc)[0].id
        const rand = random(seed)
        const outlines = () => {
          for (const node of leavesOf(doc, page)) if (node.type === 'wall') wallPolygons(node, doc, registry)
        }
        outlines()
        for (let step = 0; step < 40; step++) {
          const ops = edit(doc, page, rand, step)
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
