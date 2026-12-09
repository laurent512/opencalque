import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyOps, createDocument, elevationHeightOps, elevationItemsOf, elevationSides, nodePrimitives, Registry, type Document, type NodeOf, type Op, type Primitive } from '../src'
import { elevationEdges, joinRuns, levelsOf } from '../src/elevation'
import { drawingsOf } from '../src/massing'
import { viewNodes } from './view-nodes'

/*
 * Kitchen units side by side: their worktops one length, with no line where they meet in an
 * elevation nor in 3D; one line to line up with for each gap between two fronts; a tall unit made
 * higher by its top; and the handles of their fronts, of the kind and on the side asked.
 */
const registry = new Registry().use(architecture)
type Path = Extract<Primitive, { kind: 'path' }>
const paths = (prims: Primitive[]) => prims.filter((p): p is Path => p.kind === 'path')
const square = (x0: number, y0: number, x1: number, y1: number, run?: string): Path => ({ kind: 'path', points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], closed: true, ...(run ? { run } : {}) })
/** The upright lines drawn at `x`, as their lowest and highest Y. */
const uprightAt = (prims: Primitive[], x: number) =>
  paths(prims).flatMap((p) => {
    const n = p.points.length
    return Array.from({ length: p.closed ? n : n - 1 }, (_, i) => [p.points[i], p.points[(i + 1) % n]]).flatMap(([a, b]) =>
      Math.abs(a.x - x) < 0.5 && Math.abs(b.x - x) < 0.5 && Math.abs(a.y - b.y) > 0.5 ? [[Math.round(Math.min(a.y, b.y)), Math.round(Math.max(a.y, b.y))]] : [],
    )
  })

/** A wall along y = 0, its face at y = 100, with base units against it from x = 1000, side by side, seen by an elevation drawn with its floor at y = 10 000. */
function kitchen(units: Record<string, unknown>[]): Document {
  let x = 1000
  const placed = units.map((props, i) => {
    const node = { type: 'parametric', id: `u${i}`, kind: props.kind ?? 'arch.baseunit', props: { ...props, kind: undefined }, x, y: 100 }
    x += Number(props.width ?? 600)
    return node
  })
  return applyOps(createDocument('Kitchen'), [
    ...[{ type: 'wall', id: 'w', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 }, ...placed, ...viewNodes({ id: 'e', a: { x: 0, y: 1100 }, b: { x: 5000, y: 1100 }, depth: 1100, x: 0, y: 10000, dimensions: false })].map(
      (node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never }),
    ),
  ])
}
const view = (doc: Document) => nodePrimitives(doc.nodes.ev, { doc, registry, depth: 0 })

describe('worktops side by side', () => {
  it('are one length in an elevation: no line where they meet, their ends drawn', () => {
    const doc = kitchen([{}, { fronts: 'Drawers' }, { top: 'Sink', width: 800 }])
    const prims = view(doc)
    // The worktop, 38 thick on units 900 high: from 9100 to 9138. Where two meet, only their bodies' sides, up to the worktop.
    expect(uprightAt(prims, 1600)).toEqual(expect.arrayContaining([[9138, 10000]]))
    expect(uprightAt(prims, 1600).some(([top]) => top < 9138)).toBe(false)
    expect(uprightAt(prims, 2200).some(([top]) => top < 9138)).toBe(false)
    // At the ends of the run, the worktop's ends.
    expect(uprightAt(prims, 1000).some(([top, bottom]) => top <= 9100 && bottom >= 9138)).toBe(true)
    expect(uprightAt(prims, 3000).some(([top, bottom]) => top <= 9100 && bottom >= 9138)).toBe(true)
  })

  it('meet a worktop on its own as they meet one another, but not what is of another height', () => {
    const doc = kitchen([{}, { kind: 'arch.worktop', width: 600 }, { height: 850 }])
    const prims = view(doc)
    expect(uprightAt(prims, 1600).some(([top]) => top < 9138)).toBe(false)
    // The unit 850 high: its worktop's end stands over its neighbour's, where they do not meet.
    expect(uprightAt(prims, 2200).some(([top, bottom]) => top <= 9100 && bottom > 9100)).toBe(true)
  })

  it('leave out only the stretch of an edge they share, with what is on the other side', () => {
    // Two shapes side by side, the second shorter: the first keeps its edge where the second does not reach.
    const joined = joinRuns([square(0, 0, 100, 40, 'w'), square(100, 0, 200, 30, 'w')])
    expect(uprightAt(joined, 100)).toEqual([[30, 40]])
    // Of another key, or of none, nothing is left out; nor between two one over the other on the same side.
    expect(uprightAt(joinRuns([square(0, 0, 100, 40, 'w'), square(100, 0, 200, 40, 'x')]), 100)).toHaveLength(2)
    expect(uprightAt(joinRuns([square(0, 0, 100, 40, 'w'), square(0, 0, 100, 40, 'w')]), 100)).toHaveLength(2)
  })

  it('are not painted on the faces in 3D, where their solids draw their edges', () => {
    const doc = kitchen([{}, { fronts: 'Dishwasher' }, { top: 'Hob' }])
    const drawings = drawingsOf(doc, doc.nodes.u0 as NodeOf<'parametric'>, registry)
    for (const prims of [drawings.top, drawings.front, drawings.side]) expect(paths(prims ?? []).some((p) => p.run)).toBe(false)
    expect(drawings.front!.length).toBeGreaterThan(0)
    // Its body's sides stop under the worktop.
    expect(uprightAt(drawings.front!, 0).some(([top]) => top < -862)).toBe(false)
    // Nor what the plan shows under the worktop: the line of the fronts, a dishwasher's racks. A hob's glass and rings are on it.
    expect(drawings.top).toEqual([])
    expect(drawingsOf(doc, doc.nodes.u1 as NodeOf<'parametric'>, registry).top).toEqual([])
    expect(drawingsOf(doc, doc.nodes.u2 as NodeOf<'parametric'>, registry).top.length).toBeGreaterThan(0)
    // On its side, not the outline of its body, whose back would stand where another meets it back to
    // back; the line under the worktop, which no edge of its solids draws there, is.
    expect(uprightAt(drawings.side!, 0)).toEqual([])
    expect(paths(drawings.side!).some((p) => p.points.length === 2 && p.points.every((q) => Math.abs(q.y + 862) < 0.5))).toBe(true)
  })

  it('back to back, as an island, are one seen from the side', () => {
    // Two units 600 deep back to back along y = 1000, from y = 400 to 1600, seen from their side by a view along x = 500.
    const doc = applyOps(createDocument('Island'), [
      ...[
        { type: 'parametric', id: 'a', kind: 'arch.baseunit', props: {}, x: 1000, y: 1000 },
        { type: 'parametric', id: 'b', kind: 'arch.baseunit', props: {}, x: 1600, y: 1000, rotation: 180 },
        ...viewNodes({ id: 'e', a: { x: 500, y: 200 }, b: { x: 500, y: 1800 }, depth: 1500, x: 0, y: 10000, dimensions: false }),
      ].map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })),
    ])
    const prims = view(doc)
    // The worktop from 9100 to 9138 across both, and their bodies under it: no line where their backs meet.
    const along = (y: number) => y - 200
    expect(uprightAt(prims, along(1000))).toEqual([])
    for (const end of [400, 1600]) expect(uprightAt(prims, along(end)).some(([top, bottom]) => top <= 9100 && bottom >= 9138)).toBe(true)
  })
})

describe('the lines to line up with in an elevation', () => {
  it('are one for each gap between two fronts: the top of the front under it', () => {
    const box = { minX: 0, maxX: 600, minY: -1000, maxY: 0 }
    const thin = { strokeWidth: 0.5 }
    // A front up to 500, the next from 503, an oven drawn heavier than a door; the plinth's line 3 under the lowest front; and the unit's top 3 over the top front's.
    const plinth: Path = { kind: 'path', points: [{ x: 0, y: -100 }, { x: 600, y: -100 }], ...thin }
    expect(levelsOf([plinth, { ...square(0, -103, 600, -500), ...thin }, square(0, -503, 600, -997)], box)).toEqual([-100, -500])
    // A worktop's underside, the top of the body under it too, over the top of the front 3 under it.
    expect(levelsOf([{ ...square(0, -103, 600, -865), ...thin }, square(0, 0, 600, -862), square(0, -862, 600, -900)], { ...box, minY: -900 })).toEqual([-103, -862])
  })

  it('are where the sections of tall units meet, so that two side by side line up exactly', () => {
    const sections = [{ type: 'Door', height: 700 }, { type: 'Oven', height: 600 }, { type: 'Door', height: 700 }]
    const doc = kitchen([{ kind: 'arch.tallunit', sections }])
    const { item } = elevationItemsOf(doc, registry, 'u0')[0]
    // From the floor at 10 000: the plinth at 100, then 800 and 1400, where the sections meet, not 3 over; the lines of the oven between.
    expect(item.levels).toEqual(expect.arrayContaining([9900, 9200, 8600]))
    expect(item.levels.filter((y) => [9197, 8597].some((gap) => Math.abs(y - gap) < 1))).toEqual([])
  })

  it('are only those in sight, with the part of the drawing on screen', () => {
    // A tall unit from x = 1000, a base unit 850 high from 1600, another 900 high far along from 4000.
    const far: Op = { op: 'add_node', node: { type: 'parametric', id: 'far', parent: 'page_1', kind: 'arch.baseunit', props: {}, x: 4000, y: 100 } as never }
    const doc = applyOps(kitchen([{ kind: 'arch.tallunit' }, { height: 850 }]), [far])
    const view = doc.nodes.ev as NodeOf<'elevation'>
    const all = elevationEdges(view, doc, registry, 'u0')
    // The far unit's top, 900 high, is lined up with when the whole view is on screen…
    expect(all.ys).toContain(9100)
    // …and not when only the first two are, zoomed in on them: nor its sides.
    const seen = elevationEdges(view, doc, registry, 'u0', { minX: 900, maxX: 2300, minY: 7500, maxY: 10100 })
    expect(seen.ys).toContain(9150)
    expect(seen.ys).not.toContain(9100)
    expect(seen.xs).toEqual(expect.arrayContaining([1600, 2200]))
    expect(seen.xs.some((x) => x >= 4000)).toBe(false)
  })
})

describe('a tall unit as high as its sections', () => {
  const sections = [{ type: 'Door', height: 700 }, { type: 'Oven', height: 600 }, { type: 'Door', height: 700 }]

  it('is made higher or lower by its top in an elevation, its top section taking it', () => {
    const doc = kitchen([{ kind: 'arch.tallunit', sections }])
    const { view: ev, item } = elevationItemsOf(doc, registry, 'u0')[0]
    expect(elevationSides(ev, doc, registry, item)).toContain('top')
    const ops = elevationHeightOps(doc, registry, doc.nodes.u0 as NodeOf<'parametric'>, 150)!
    const after = applyOps(doc, ops)
    expect(((after.nodes.u0 as NodeOf<'parametric'>).props.sections as { type: string; height: number }[]).map((row) => [row.type, row.height])).toEqual([['Door', 700], ['Oven', 600], ['Door', 850]])
    // Never less than 50 for its top section.
    expect(elevationHeightOps(doc, registry, doc.nodes.u0 as NodeOf<'parametric'>, -680)).toBeNull()
  })

  it('up to the ceiling with a filler, is not', () => {
    const tall = registry.parametric.get('arch.tallunit')!
    expect(tall.heightSet!({ sections: [...sections, { type: 'Filler' }] }, 2400)).toBeNull()
  })
})

describe('the handles of kitchen fronts', () => {
  const front = (kind: string, props: Record<string, unknown>) => {
    const found = registry.parametric.get(kind)!
    return found.front!(registry.resolveProps(found, props))
  }
  const bars = (prims: Primitive[]) => paths(prims).filter((p) => p.strokeWidth === 2)
  const knobs = (prims: Primitive[]) => prims.filter((p) => p.kind === 'ellipse' && p.strokeWidth === 1.5)

  it('are bars, knobs or none: on a wall cabinet for all its doors, on a unit of sections section by section', () => {
    expect(bars(front('arch.wallcabinet', { doors: 2 }))).toHaveLength(2)
    expect(knobs(front('arch.wallcabinet', { doors: 2, handles: 'Knob' }))).toHaveLength(2)
    expect(bars(front('arch.wallcabinet', { doors: 2, handles: 'Knob' }))).toEqual([])
    expect([...bars(front('arch.wallcabinet', { doors: 2, handles: 'None' })), ...knobs(front('arch.wallcabinet', { doors: 2, handles: 'None' }))]).toEqual([])
    // A base unit and a tall unit have none of their own: what they once said is not followed.
    const tall = registry.parametric.get('arch.tallunit')!
    const base = registry.parametric.get('arch.baseunit')!
    expect(tall.params.some((p) => p.key === 'handles')).toBe(false)
    expect(base.params.some((p) => p.key === 'handles')).toBe(false)
    expect(knobs(front('arch.tallunit', { contents: 'Doors', width: 900, handles: 'Knob' }))).toEqual([])
    // Their fronts as they come, with bars; an oven keeps its own handle.
    expect(bars(front('arch.baseunit', { fronts: 'Door and drawer' })).length).toBeGreaterThan(0)
    expect(bars(front('arch.baseunit', { fronts: 'Oven' }))).toHaveLength(2)
  })

  it('are of the kind each section says, a bar unless it says otherwise', () => {
    // A tall unit of a drawer with a knob under a door with a bar.
    const mixed = front('arch.tallunit', { width: 600, sections: [{ type: 'Drawer', height: 400, grip: 'Knob' }, { type: 'Door', height: 0 }] })
    expect(knobs(mixed)).toHaveLength(1)
    expect(bars(mixed)).toHaveLength(1)
    // None on every section: no handle, but the oven's.
    const none = front('arch.tallunit', { width: 600, sections: [{ type: 'Drawer', height: 400, grip: 'None' }, { type: 'Oven', height: 595 }, { type: 'Door', height: 0, grip: 'None' }] })
    expect(knobs(none)).toEqual([])
    expect(bars(none)).toHaveLength(1)
    // A base unit's own sections alike, their doors drawn as the unit draws them.
    const base = front('arch.baseunit', { sections: [{ type: 'Door', height: 0, grip: 'None' }, { type: 'Drawer', height: 150 }] })
    expect(bars(base)).toHaveLength(1)
    expect(knobs(front('arch.baseunit', { sections: [{ type: 'Door', height: 0, grip: 'Knob', leaves: 2 }] }))).toHaveLength(2)
    // A section's kind is offered as a bar, a knob or none, a bar till it is changed.
    const grip = (registry.parametric.get('arch.tallunit')!.params.find((p) => p.key === 'sections')!.items ?? []).find((p) => p.key === 'grip')!
    expect(grip.options).toEqual(['Bar', 'Knob', 'None'])
    expect(grip.default).toBe('Bar')
  })

  it('are by the edge a single door opens from, away from its hinge', () => {
    const side = (prims: Primitive[]) => bars(prims)[0].points[0].x
    expect(side(front('arch.wallcabinet', {}))).toBeGreaterThan(300)
    expect(side(front('arch.wallcabinet', { hinge: 'Right' }))).toBeLessThan(300)
    // A tall unit's door of one leaf, and a fridge's, as the row says.
    expect(side(front('arch.tallunit', { sections: [{ type: 'Door', height: 0 }] }))).toBeGreaterThan(300)
    expect(side(front('arch.tallunit', { sections: [{ type: 'Door', height: 0, hinge: 'Right' }] }))).toBeLessThan(300)
    expect(side(front('arch.tallunit', { sections: [{ type: 'Fridge', height: 0, hinge: 'Right' }] }))).toBeLessThan(300)
  })
})
