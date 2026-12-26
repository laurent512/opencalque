import { describe, expect, it } from 'vitest'
import { applyEdit, applyOps, createDocument, type Document, type Op } from '@opencalque/core'
import { standardRegistry } from '@opencalque/warehouse'
import { conflictBetween, conflictsAmong, sharedArea } from './conflicts'
import { proposalOf, type Proposal } from './proposals'

const registry = standardRegistry()

const wallAt = (id: string, y: number, x = 0): Op => ({ op: 'add_node', node: { id, type: 'wall', parent: 'page_1', layer: 'layer_1', a: { x, y }, b: { x: x + 4000, y }, thickness: 200 } })
const unitAt = (id: string, kind: string, x: number, y = 400): Op => ({ op: 'add_node', node: { id, type: 'parametric', kind, parent: 'page_1', layer: 'layer_1', x, y, props: {} } })

/** A room of four walls, as the person has it. */
const start = (): Document => applyOps(createDocument(), [wallAt('w1', 0), wallAt('w2', 3000), { op: 'add_node', node: { id: 'w3', type: 'wall', parent: 'page_1', layer: 'layer_1', a: { x: 0, y: 0 }, b: { x: 0, y: 3000 }, thickness: 200 } }])

let made = 0
/** A card of the operations `ops`, drafted on `base`. */
function card(base: Document, ops: Op[], extra: Partial<Proposal> = {}): Proposal {
  const done = applyEdit(base, ops, registry)
  const proposal = proposalOf({ base, doc: done.doc, ops: done.ops }, { id: `p${++made}`, title: `card ${made}`, page: 'page_1', registry, made })!
  return { ...proposal, ...extra }
}

describe('conflicts between cards', () => {
  it('two cards that change the same wall are in conflict, on both', () => {
    const doc = start()
    const a = card(doc, [{ op: 'update_node', id: 'w1', patch: { thickness: 300 } }])
    const b = card(doc, [{ op: 'update_node', id: 'w1', patch: { thickness: 100 } }])
    const found = conflictsAmong([a, b], doc, registry)
    expect(found[a.id]).toEqual([{ with: b.id, kind: 'same', ids: ['w1'] }])
    expect(found[b.id]?.[0].with).toBe(a.id)
  })

  it('a tall unit where the heating engineer keeps its radiator stands in its way; a socket above a base unit does not', () => {
    const doc = start()
    const tall = card(doc, [unitAt('t1', 'arch.tallunit', 1000)])
    const radiator = card(doc, [unitAt('r1', 'arch.radiator', 1000, 450)])
    expect(conflictBetween(tall, radiator, doc, registry)).toMatchObject({ kind: 'place' })
    // Against the wall's face: the socket is over the unit on the plan, but above the worktop.
    const base = card(doc, [unitAt('b1', 'arch.baseunit', 2000, 100)])
    const above: Op = { op: 'add_node', node: { id: 's1', type: 'parametric', kind: 'elec.socket', parent: 'page_1', layer: 'layer_1', x: 2300, y: 100, z: 1100, props: {} } }
    expect(conflictBetween(base, card(doc, [above]), doc, registry)).toBeNull()
    // At its usual 30 cm, it would be inside the unit.
    expect(conflictBetween(base, card(doc, [unitAt('s2', 'elec.socket', 2300, 100)]), doc, registry)).toMatchObject({ kind: 'place' })
    // Side by side, they only touch.
    const beside = card(doc, [unitAt('b2', 'arch.baseunit', 2600, 100)])
    expect(conflictBetween(base, beside, doc, registry)).toBeNull()
  })

  it('two cards each right alone can make a problem together: two walls laid over one another', () => {
    const doc = start()
    const a = card(doc, [wallAt('n1', 1500, 200)])
    const b = card(doc, [wallAt('n2', 1500, 1200)])
    const conflict = conflictBetween(a, b, doc, registry)
    expect(conflict?.kind).toBe('problems')
    expect(conflict?.problems?.[0].kind).toBe('walls-overlap')
  })

  it('a card that goes on from another is not in conflict with it, nor are cards on other pages or decided', () => {
    const doc = start()
    const a = card(doc, [{ op: 'update_node', id: 'w1', patch: { thickness: 300 } }])
    const b = card(doc, [{ op: 'update_node', id: 'w1', patch: { thickness: 100 } }], { dependsOn: [a.id] })
    expect(conflictBetween(a, b, doc, registry)).toBeNull()
    const elsewhere = card(doc, [{ op: 'update_node', id: 'w1', patch: { thickness: 100 } }], { page: 'page_2' })
    const declined = card(doc, [{ op: 'update_node', id: 'w1', patch: { thickness: 100 } }], { status: 'declined' })
    expect(conflictsAmong([a, elsewhere, declined], doc, registry)).toEqual({})
  })

  it('measures what two outlines share', () => {
    const square = (x: number, y: number, size: number) => [
      { x, y },
      { x: x + size, y },
      { x: x + size, y: y + size },
      { x, y: y + size },
    ]
    expect(sharedArea(square(0, 0, 10), square(5, 5, 10))).toBeCloseTo(25)
    expect(sharedArea(square(0, 0, 10), square(20, 0, 10))).toBe(0)
    expect(sharedArea(square(0, 0, 10), [...square(2, 2, 4)].reverse())).toBeCloseTo(16)
  })
})
