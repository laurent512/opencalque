import { afterEach, describe, expect, it } from 'vitest'
import { applyOps, createDocument, Database, query, setProfiling, takeMeasures, type Document, type Op, type Reader } from '../src'

/*
 * The engine of what is worked out from the drawing (docs/INCREMENTAL.md): a query is worked out
 * again only when something it read changed, a result equal to the one before keeps what was worked
 * out from it, and, checked, every result equals the one worked out from nothing.
 */

const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
const wall = (id: string, ax: number, ay: number, bx: number, by: number, more: Record<string, unknown> = {}) =>
  add({ type: 'wall', id, a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: 200, ...more })

const plan = (): Document =>
  applyOps(createDocument('Plan'), [
    wall('w1', 0, 0, 4000, 0),
    wall('w2', 4000, 0, 4000, 3000),
    wall('far', 50_000, 0, 54_000, 0),
    add({ type: 'group', id: 'g' }),
    add({ type: 'line', id: 'l1', parent: 'g', a: { x: 0, y: 1000 }, b: { x: 1000, y: 1000 } }),
    add({ type: 'dimension', id: 'd1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, offset: -500 }),
  ])

const update = (doc: Document, id: string, patch: Record<string, unknown>) => applyOps(doc, [{ op: 'update_node', id, patch }])

/** How many times each query was worked out since the last call. */
function workedOut(): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [name, n] of takeMeasures().counts) if (name.endsWith(' worked out')) out[name.slice('derive: '.length, -' worked out'.length)] = n
  return out
}

afterEach(() => setProfiling(false))

const length = (r: Reader, id: string) => {
  const node = r.node(id)
  return node?.type === 'wall' ? Math.hypot(node.b.x - node.a.x, node.b.y - node.a.y) : 0
}
const wallLength = query('wall length', length)
const wallsNear = query('walls near', (r, box: { minX: number; minY: number; maxX: number; maxY: number }) =>
  r.region('page_1', box).filter((id) => r.node(id)?.type === 'wall'),
)
const total = query('total length', (r, parent: string): number =>
  r.childIds(parent).reduce((sum, id) => sum + (r.node(id)?.type === 'group' ? r.get(total, id) : r.get(wallLength, id)), 0),
)

describe('a query', () => {
  it('is kept while nothing it read changed', () => {
    const doc = plan()
    const db = new Database(doc, { env: null })
    setProfiling(true)
    expect(db.get(wallLength, 'w1')).toBe(4000)
    expect(db.get(wallLength, 'w1')).toBe(4000)
    db.set(update(doc, 'w2', { b: { x: 4000, y: 5000 } }))
    expect(db.get(wallLength, 'w1')).toBe(4000)
    expect(workedOut()).toEqual({ 'wall length': 1 })
  })

  it('is worked out again when what it read changed', () => {
    const doc = plan()
    const db = new Database(doc, { env: null })
    db.get(wallLength, 'w1')
    setProfiling(true)
    db.set(update(doc, 'w1', { b: { x: 6000, y: 0 } }))
    expect(db.get(wallLength, 'w1')).toBe(6000)
    expect(workedOut()).toEqual({ 'wall length': 1 })
  })

  it('reading a region, is worked out again for what moves in it, not for what moves elsewhere', () => {
    const doc = plan()
    const db = new Database(doc, { env: null })
    const here = { minX: -100, minY: -100, maxX: 4100, maxY: 100 }
    expect(db.get(wallsNear, here)).toEqual(['w1', 'w2'])
    setProfiling(true)
    // Far away, on the same page: the region is not looked at again.
    let next = update(doc, 'far', { a: { x: 60_000, y: 0 } })
    db.set(next)
    expect(db.get(wallsNear, here)).toEqual(['w1', 'w2'])
    expect(workedOut()).toEqual({})
    // Its colour, not its place: neither.
    next = update(next, 'far', { style: { stroke: '#ff0000' } })
    db.set(next)
    db.get(wallsNear, here)
    expect(workedOut()).toEqual({})
    // Brought into the region: worked out again, and it is there.
    next = update(next, 'far', { a: { x: 2000, y: 0 }, b: { x: 3000, y: 0 } })
    db.set(next)
    // A region is a place: what is in it comes by id, not in the order of the drawing.
    expect(db.get(wallsNear, here)).toEqual(['far', 'w1', 'w2'])
    expect(workedOut()).toEqual({ 'walls near': 1 })
    // Taken out of it again.
    db.set(update(next, 'far', { a: { x: 50_000, y: 0 }, b: { x: 54_000, y: 0 } }))
    expect(db.get(wallsNear, here)).toEqual(['w1', 'w2'])
  })

  it('reading children, is worked out again when one is added, removed or put in another order', () => {
    const doc = plan()
    const db = new Database(doc, { env: null })
    const ids = query('ids', (r, parent: string) => r.childIds(parent))
    expect(db.get(ids, 'g')).toEqual(['l1'])
    let next = applyOps(doc, [add({ type: 'line', id: 'l2', parent: 'g', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } })])
    db.set(next)
    expect(db.get(ids, 'g')).toEqual(['l1', 'l2'])
    next = update(next, 'l2', { parent: 'page_1' })
    db.set(next)
    expect(db.get(ids, 'g')).toEqual(['l1'])
  })

  it('whose result came out equal keeps what was worked out from it', () => {
    const doc = plan()
    const db = new Database(doc, { env: null })
    const rounded = query('rounded', (r, id: string) => Math.round(r.get(wallLength, id) / 1000))
    const label = query('label', (r, id: string) => `${r.get(rounded, id)} m`)
    expect(db.get(label, 'w1')).toBe('4 m')
    setProfiling(true)
    // 4000 to 4100: the length changes, the rounded length does not, the label is kept.
    db.set(update(doc, 'w1', { b: { x: 4100, y: 0 } }))
    expect(db.get(label, 'w1')).toBe('4 m')
    expect(workedOut()).toEqual({ 'wall length': 1, rounded: 1 })
  })

  it('reading the whole drawing is worked out again after any change', () => {
    const doc = plan()
    const db = new Database(doc, { env: null })
    const nodes = query('count', (r, _: null) => Object.keys(r.document().nodes).length)
    db.get(nodes, null)
    setProfiling(true)
    db.set(update(doc, 'l1', { b: { x: 2000, y: 1000 } }))
    db.get(nodes, null)
    expect(workedOut()).toEqual({ count: 1 })
  })

  it('reading a part is worked out again when that part changes, not when an object does', () => {
    const doc = plan()
    const db = new Database(doc, { env: null })
    const layers = query('layers', (r, _: null) => Object.keys(r.part('layers')).length)
    expect(db.get(layers, null)).toBe(1)
    setProfiling(true)
    let next = update(doc, 'w1', { b: { x: 1, y: 0 } })
    db.set(next)
    db.get(layers, null)
    expect(workedOut()).toEqual({})
    next = applyOps(next, [{ op: 'add_layer', layer: { name: 'Two' } }])
    db.set(next)
    expect(db.get(layers, null)).toBe(2)
  })

  it('reading the objects of a type, is worked out again when one comes or goes, not when one changes', () => {
    const doc = plan()
    const db = new Database(doc, { env: null })
    const walls = query('walls', (r, root: string) => r.ofType(root, 'wall'))
    expect(db.get(walls, 'page_1')).toEqual(['w1', 'w2', 'far'])
    setProfiling(true)
    let next = update(doc, 'w1', { b: { x: 9000, y: 0 } })
    db.set(next)
    db.get(walls, 'page_1')
    expect(workedOut()).toEqual({})
    next = applyOps(next, [wall('w3', 0, 0, 1, 1, { parent: 'g' })])
    db.set(next)
    expect(db.get(walls, 'page_1')).toEqual(['w1', 'w2', 'far', 'w3'])
    expect(workedOut()).toEqual({ walls: 1 })
  })

  it('reading a region, follows a group taken to another page with what it holds', () => {
    const doc = applyOps(plan(), [{ op: 'add_node', node: { type: 'page', id: 'p2', parent: null } } as Op, wall('inside', 0, 1000, 1000, 1000, { parent: 'g' })])
    const db = new Database(doc, { env: null })
    const box = { minX: -500, minY: 600, maxX: 1500, maxY: 1500 }
    const here = query('here', (r, root: string) => r.region(root, box))
    expect(db.get(here, 'page_1')).toEqual(['inside', 'l1'])
    expect(db.get(here, 'p2')).toEqual([])
    db.set(update(doc, 'g', { parent: 'p2' }))
    expect(db.get(here, 'page_1')).toEqual([])
    expect(db.get(here, 'p2')).toEqual(['inside', 'l1'])
  })

  it('stays right when most of the drawing changes at once, and keeps following changes after', () => {
    const many = applyOps(createDocument('Plan'), Array.from({ length: 700 }, (_, i) => wall(`m${i}`, (i % 30) * 2000, Math.floor(i / 30) * 2000, (i % 30) * 2000 + 1500, Math.floor(i / 30) * 2000)))
    const db = new Database(many, { env: null, check: true })
    const box = { minX: 0, minY: 0, maxX: 5000, maxY: 5000 }
    const both = query('near and all', (r, _: null) => [r.region('page_1', box), r.ofType('page_1', 'wall').length])
    db.get(both, null)
    // Everything moved: more than can be followed one by one.
    let next = applyOps(many, Object.values(many.nodes).flatMap((node): Op[] => (node.type === 'wall' ? [{ op: 'update_node', id: node.id, patch: { a: { x: node.a.x + 6000, y: node.a.y }, b: { x: node.b.x + 6000, y: node.b.y } } }] : [])))
    db.set(next)
    db.get(both, null)
    // Then one wall, followed by its place again.
    next = update(next, 'm0', { a: { x: 100_000, y: 0 }, b: { x: 101_000, y: 0 } })
    db.set(next)
    db.get(both, null)
    next = applyOps(next, [wall('late', 100, 100, 900, 100)])
    db.set(next)
    expect((db.get(both, null) as [string[], number])[0]).toContain('late')
  })

  it('reading a region of some types, is worked out again for those types only', () => {
    const doc = applyOps(plan(), [add({ type: 'rect', id: 'box', x: 100, y: -300, width: 300, height: 300 })])
    const db = new Database(doc, { env: null })
    const box = { minX: -100, minY: -400, maxX: 4100, maxY: 100 }
    const walls = query('walls only', (r, _: null) => r.region('page_1', box, ['wall']))
    expect(db.get(walls, null)).toEqual(['w1', 'w2'])
    setProfiling(true)
    // A shape moved there, not a wall: nothing.
    let next = update(doc, 'box', { x: 1500 })
    db.set(next)
    db.get(walls, null)
    expect(workedOut()).toEqual({})
    // A wall brought there: worked out again.
    next = update(next, 'far', { a: { x: 1000, y: 0 }, b: { x: 2000, y: 0 } })
    db.set(next)
    expect(db.get(walls, null)).toEqual(['far', 'w1', 'w2'])
    expect(workedOut()).toEqual({ 'walls only': 1 })
  })

  it('that asks for itself throws', () => {
    const db = new Database(plan(), { env: null })
    const loop: ReturnType<typeof query<string, number>> = query('loop', (r, id: string): number => r.get(loop, id))
    expect(() => db.get(loop, 'w1')).toThrow(/asks for itself/)
  })
})

describe('checked', () => {
  it('a query that reads round its reader is caught', () => {
    const db = new Database(plan(), { env: null, check: true })
    // Says it reads w2, and reads w1 from the drawing directly: kept when w1 changes.
    const cheat = query('cheat', (r, _: null) => {
      r.node('w2')
      return (db.current.nodes.w1 as { b: { x: number } }).b.x
    })
    expect(db.get(cheat, null)).toBe(4000)
    db.set(update(db.current, 'w1', { b: { x: 5000, y: 0 } }))
    expect(() => db.get(cheat, null)).toThrow(/cheat \(null\) kept a result that differs from the one worked out from nothing/)
  })
})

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

describe('random edits', () => {
  // Queries of every kind of read, built on each other.
  const near = query('near', (r, box: { minX: number; minY: number; maxX: number; maxY: number }) =>
    r
      .region('page_1', box)
      .map((id) => r.node(id))
      .filter((node) => node?.type === 'wall')
      .map((node) => node!.id),
  )
  const nearLength = query('near length', (r, box: { minX: number; minY: number; maxX: number; maxY: number }) => r.get(near, box).reduce((sum, id) => sum + r.get(wallLength, id), 0))
  const layered = query('layered', (r, _: null) => Object.keys(r.part('layers')).length + r.get(total, 'page_1'))
  const types = query('types', (r, _: null) => Object.values(r.document().nodes).map((node) => node.type).sort())
  const walls = query('walls of a page', (r, root: string) => r.ofType(root, 'wall').map((id) => `${id} ${r.get(wallLength, id)}`))
  const there = query('near on page 2', (r, box: { minX: number; minY: number; maxX: number; maxY: number }) => r.region('p2', box))
  const boxes = [
    { minX: -1000, minY: -1000, maxX: 5000, maxY: 5000 },
    { minX: 10_000, minY: 10_000, maxX: 20_000, maxY: 20_000 },
    { minX: 3000, minY: -500, maxX: 3500, maxY: 500 },
  ]

  for (const seed of [1, 2, 3, 4, 5]) {
    it(`give what is worked out from nothing (seed ${seed})`, () => {
      const rand = random(seed)
      const at = () => ({ x: Math.round(rand() * 25_000) - 2000, y: Math.round(rand() * 25_000) - 2000 })
      let doc = applyOps(plan(), [{ op: 'add_node', node: { type: 'page', id: 'p2', parent: null } } as Op])
      const db = new Database(doc, { env: null, check: true })
      let made = 0
      for (let step = 0; step < 150; step++) {
        const nodes = Object.values(doc.nodes).filter((node) => node.type !== 'page')
        const some = nodes[Math.floor(rand() * nodes.length)]
        const choice = rand()
        const ops: Op[] = []
        if (choice < 0.35 && some && 'a' in some) ops.push({ op: 'update_node', id: some.id, patch: { a: at(), b: at() } })
        else if (choice < 0.5) ops.push(wall(`n${made++}`, at().x, at().y, at().x, at().y, rand() < 0.5 ? { parent: 'g' } : {}))
        else if (choice < 0.6 && some && some.id !== 'g') ops.push({ op: 'remove_node', id: some.id })
        else if (choice < 0.7 && some && some.type !== 'group') ops.push({ op: 'update_node', id: some.id, patch: { parent: some.parent === 'g' ? 'page_1' : 'g' } })
        else if (choice < 0.75) ops.push({ op: 'add_layer', layer: { name: `L${step}` } })
        else if (choice < 0.85 && some) ops.push({ op: 'update_node', id: some.id, patch: { name: `n${step}` } })
        else if (choice < 0.9 && doc.nodes.g) ops.push({ op: 'update_node', id: 'g', patch: { parent: doc.nodes.g.parent === 'p2' ? 'page_1' : 'p2' } })
        else if (doc.nodes.g) ops.push({ op: 'update_node', id: 'g', patch: { visible: rand() < 0.5 } })
        if (ops.length === 0) continue
        try {
          doc = applyOps(doc, ops)
        } catch {
          continue
        }
        db.set(doc)
        // Not every query at every step, so that some are checked after many revisions.
        if (rand() < 0.7) for (const box of boxes) db.get(nearLength, box)
        if (rand() < 0.5) db.get(layered, null)
        if (rand() < 0.3) db.get(types, null)
        if (rand() < 0.5) for (const root of ['page_1', 'p2']) db.get(walls, root)
        if (rand() < 0.5) for (const box of boxes) db.get(there, box)
        if (rand() < 0.1) db.forget(3)
      }
      for (const box of boxes) db.get(nearLength, box)
      db.get(layered, null)
    })
  }
})
