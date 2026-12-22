import { describe, expect, it } from 'vitest'
import { applyEdit, applyOps, createDocument, planDimensions, Registry, type Document, type NodeOf, type Op } from '../src'

/*
 * Dimensions follow what they measure, by position (`dimensionFollowOps`, in `applyEdit`): the end
 * of a dimension on a point of a wall, of a door or of anything drawn moves with that point.
 */
const registry = new Registry().use({
  id: 'test.house',
  name: 'House',
  version: '1.0.0',
  activate(api) {
    api.registerParametric({ kind: 'test.door', label: 'Door', params: [], opening: () => ({ from: 0, to: 900 }), build: () => [] })
  },
})

/** A room of 5 by 3 m, its walls 200 thick on their lines, a door 900 wide in the bottom wall from 600 along. */
const house = (more: Record<string, unknown>[] = []): Document =>
  applyOps(
    createDocument('Plan'),
    [
      { type: 'wall', id: 'top', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 },
      { type: 'wall', id: 'right', a: { x: 5000, y: 0 }, b: { x: 5000, y: 3000 }, thickness: 200 },
      { type: 'wall', id: 'bottom', a: { x: 0, y: 3000 }, b: { x: 5000, y: 3000 }, thickness: 200 },
      { type: 'wall', id: 'left', a: { x: 0, y: 0 }, b: { x: 0, y: 3000 }, thickness: 200 },
      { type: 'parametric', id: 'door', kind: 'test.door', props: {}, x: 600, y: 3000 },
      ...more,
    ].map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })),
  )
const dim = (id: string, a: [number, number], b: [number, number]) => ({ type: 'dimension', id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, offset: -800 })
const ends = (doc: Document, id: string) => {
  const d = doc.nodes[id] as NodeOf<'dimension'>
  return [d.a, d.b]
}

describe('dimensions that follow what they measure', () => {
  it('keep their ends on the corners of a wall moved, and of the walls meeting it', () => {
    const doc = house([dim('overall', [-100, -100], [5100, -100]), dim('loose', [1000, -500], [2000, -500])])
    // The right wall moved 1 m out, the walls meeting it stretched as dragging it does.
    const moved = applyEdit(
      doc,
      [
        { op: 'update_node', id: 'right', patch: { a: { x: 6000, y: 0 }, b: { x: 6000, y: 3000 } } },
        { op: 'update_node', id: 'top', patch: { b: { x: 6000, y: 0 } } },
        { op: 'update_node', id: 'bottom', patch: { b: { x: 6000, y: 3000 } } },
      ],
      registry,
    ).doc
    expect(ends(moved, 'overall')).toEqual([{ x: -100, y: -100 }, { x: 6100, y: -100 }])
    // One on no point of a wall stays where it is.
    expect(ends(moved, 'loose')).toEqual([{ x: 1000, y: -500 }, { x: 2000, y: -500 }])
  })

  it('keep their ends on the sides of a door slid along its wall', () => {
    const doc = house([dim('jambs', [600, 3100], [1500, 3100])])
    const slid = applyEdit(doc, [{ op: 'update_node', id: 'door', patch: { x: 1600 } }], registry).doc
    expect(ends(slid, 'jambs')).toEqual([{ x: 1600, y: 3100 }, { x: 2500, y: 3100 }])
  })

  it('leave a dimension moved in the same edit where the edit puts it', () => {
    const doc = house([dim('overall', [-100, -100], [5100, -100])])
    const both = applyEdit(
      doc,
      [
        { op: 'update_node', id: 'top', patch: { a: { x: 0, y: -1000 }, b: { x: 5000, y: -1000 } } },
        { op: 'update_node', id: 'overall', patch: { offset: -900 } },
      ],
      registry,
    ).doc
    expect(ends(both, 'overall')).toEqual([{ x: -100, y: -100 }, { x: 5100, y: -100 }])
  })

  it('follow only edits on their own level, leaving the other floors unchanged', () => {
    // Three floors stacked at the same coordinates, each with walls, a door, and dimensions (one in a group).
    const floor = (level: string): Op[] =>
      [
        { type: 'level', id: level, parent: 'page_1', height: 2500 },
        { type: 'wall', id: `${level}_top`, parent: level, a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 },
        { type: 'wall', id: `${level}_right`, parent: level, a: { x: 5000, y: 0 }, b: { x: 5000, y: 3000 }, thickness: 200 },
        { type: 'wall', id: `${level}_bottom`, parent: level, a: { x: 0, y: 3000 }, b: { x: 5000, y: 3000 }, thickness: 200 },
        { type: 'wall', id: `${level}_left`, parent: level, a: { x: 0, y: 0 }, b: { x: 0, y: 3000 }, thickness: 200 },
        { type: 'parametric', id: `${level}_door`, parent: level, kind: 'test.door', props: {}, x: 600, y: 3000 },
        { type: 'group', id: `${level}_dims`, parent: level },
        { ...dim(`${level}_overall`, [-100, -100], [5100, -100]), parent: `${level}_dims` },
        { ...dim(`${level}_jambs`, [600, 3100], [1500, 3100]), parent: level },
      ].map((node): Op => ({ op: 'add_node', node: node as never }))
    const doc = applyOps(createDocument('Building'), [...floor('l0'), ...floor('l1'), ...floor('l2')])

    // Editing walls and a door on the third floor updates only the third floor's dimensions.
    const edited = applyEdit(
      doc,
      [
        { op: 'update_node', id: 'l2_right', patch: { a: { x: 6000, y: 0 }, b: { x: 6000, y: 3000 } } },
        { op: 'update_node', id: 'l2_top', patch: { b: { x: 6000, y: 0 } } },
        { op: 'update_node', id: 'l2_bottom', patch: { b: { x: 6000, y: 3000 } } },
        { op: 'update_node', id: 'l2_door', patch: { x: 1600 } },
      ],
      registry,
    ).doc
    expect(ends(edited, 'l2_overall')).toEqual([{ x: -100, y: -100 }, { x: 6100, y: -100 }])
    expect(ends(edited, 'l2_jambs')).toEqual([{ x: 1600, y: 3100 }, { x: 2500, y: 3100 }])
    for (const other of ['l0', 'l1']) {
      expect(ends(edited, `${other}_overall`)).toEqual([{ x: -100, y: -100 }, { x: 5100, y: -100 }])
      expect(ends(edited, `${other}_jambs`)).toEqual([{ x: 600, y: 3100 }, { x: 1500, y: 3100 }])
    }

    // Two levels changed in one batch each update only their own dimensions.
    const both = applyEdit(
      doc,
      [
        { op: 'update_node', id: 'l0_door', patch: { x: 1200 } },
        { op: 'update_node', id: 'l2_door', patch: { x: 2000 } },
      ],
      registry,
    ).doc
    expect(ends(both, 'l0_jambs')).toEqual([{ x: 1200, y: 3100 }, { x: 2100, y: 3100 }])
    expect(ends(both, 'l1_jambs')).toEqual([{ x: 600, y: 3100 }, { x: 1500, y: 3100 }])
    expect(ends(both, 'l2_jambs')).toEqual([{ x: 2000, y: 3100 }, { x: 2900, y: 3100 }])
  })

  it('stay within their own page or component, and ignore nodes moved to another plan', () => {
    const doc = applyOps(house([dim('d1', [0, 0], [5000, 0])]), [
      { op: 'add_node', node: { type: 'page', id: 'page_2', name: 'Page 2' } as never },
      { op: 'add_node', node: { type: 'wall', id: 'p2_top', parent: 'page_2', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 } as never },
      { op: 'add_node', node: { ...dim('d2', [0, 0], [5000, 0]), parent: 'page_2' } as never },
      { op: 'add_node', node: { type: 'component', id: 'comp_1', name: 'Comp' } as never },
      { op: 'add_node', node: { type: 'line', id: 'c_line', parent: 'comp_1', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 } } as never },
      { op: 'add_node', node: { ...dim('dc', [0, 0], [5000, 0]), parent: 'comp_1' } as never },
    ])
    const movedPage2 = applyEdit(doc, [{ op: 'update_node', id: 'p2_top', patch: { b: { x: 6000, y: 0 } } }], registry).doc
    expect(ends(movedPage2, 'd2')).toEqual([{ x: 0, y: 0 }, { x: 6000, y: 0 }])
    expect(ends(movedPage2, 'd1')).toEqual([{ x: 0, y: 0 }, { x: 5000, y: 0 }])
    expect(ends(movedPage2, 'dc')).toEqual([{ x: 0, y: 0 }, { x: 5000, y: 0 }])

    const movedComp = applyEdit(doc, [{ op: 'update_node', id: 'c_line', patch: { b: { x: 4000, y: 0 } } }], registry).doc
    expect(ends(movedComp, 'dc')).toEqual([{ x: 0, y: 0 }, { x: 4000, y: 0 }])
    expect(ends(movedComp, 'd1')).toEqual([{ x: 0, y: 0 }, { x: 5000, y: 0 }])

    // Moving a wall into a component (shifted into its local coordinates) leaves the plan's dimensions where they were.
    const extracted = applyEdit(
      doc,
      [{ op: 'update_node', id: 'top', patch: { parent: 'comp_1', layer: null, a: { x: 0, y: 500 }, b: { x: 5000, y: 500 } } }],
      registry,
    ).doc
    expect(ends(extracted, 'd1')).toEqual([{ x: 0, y: 0 }, { x: 5000, y: 0 }])
  })

  it('follow the plan a plan view looks at, and ignore shapes moved inside an elevation or plan view from the plan', () => {
    const doc = applyOps(createDocument('Views'), [
      { op: 'add_node', node: { type: 'level', id: 'l0', parent: 'page_1', height: 2500 } as never },
      { op: 'add_node', node: { type: 'level', id: 'l1', parent: 'page_1', height: 2500 } as never },
      { op: 'add_node', node: { type: 'wall', id: 'w0', parent: 'l0', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 } as never },
      { op: 'add_node', node: { type: 'wall', id: 'w1', parent: 'l1', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 } as never },
      { op: 'add_node', node: { ...dim('plan_dim', [0, 0], [5000, 0]), parent: 'l0' } as never },
      { op: 'add_node', node: { type: 'page', id: 'sheet', name: 'Sheet' } as never },
      { op: 'add_node', node: { type: 'planview', id: 'pv', parent: 'sheet', page: 'l0', area: { x: -500, y: -500, width: 6000, height: 2000 }, x: 0, y: 0 } as never },
      { op: 'add_node', node: { ...dim('pv_dim', [0, 0], [5000, 0]), parent: 'pv' } as never },
      { op: 'add_node', node: { type: 'line', id: 'pv_line', parent: 'pv', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 } } as never },
      { op: 'add_node', node: { type: 'elevation', id: 'elev', parent: 'l0', a: { x: 0, y: 1000 }, b: { x: 5000, y: 1000 }, depth: 1500, x: 0, y: 8000 } as never },
      { op: 'add_node', node: { type: 'line', id: 'elev_line', parent: 'elev', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 } } as never },
    ])

    // Moving the wall on l0 updates the dimension inside the plan view looking at l0.
    const movedL0 = applyEdit(doc, [{ op: 'update_node', id: 'w0', patch: { b: { x: 6000, y: 0 } } }], registry).doc
    expect(ends(movedL0, 'pv_dim')).toEqual([{ x: 0, y: 0 }, { x: 6000, y: 0 }])

    // Moving the wall on l1 leaves the plan view looking at l0 untouched.
    const movedL1 = applyEdit(doc, [{ op: 'update_node', id: 'w1', patch: { b: { x: 6000, y: 0 } } }], registry).doc
    expect(ends(movedL1, 'pv_dim')).toEqual([{ x: 0, y: 0 }, { x: 5000, y: 0 }])

    // Moving a line drawn inside the plan view updates the plan view's dimension, not the plan's.
    const movedPvLine = applyEdit(doc, [{ op: 'update_node', id: 'pv_line', patch: { b: { x: 4000, y: 0 } } }], registry).doc
    expect(ends(movedPvLine, 'pv_dim')).toEqual([{ x: 0, y: 0 }, { x: 4000, y: 0 }])
    expect(ends(movedPvLine, 'plan_dim')).toEqual([{ x: 0, y: 0 }, { x: 5000, y: 0 }])

    // Moving a line drawn inside an elevation does not move a dimension on the plan.
    const movedElevLine = applyEdit(doc, [{ op: 'update_node', id: 'elev_line', patch: { b: { x: 4000, y: 0 } } }], registry).doc
    expect(ends(movedElevLine, 'plan_dim')).toEqual([{ x: 0, y: 0 }, { x: 5000, y: 0 }])
  })
})

describe('the dimensions of a plan', () => {
  const lengths = (list: ReturnType<typeof planDimensions>, where: (d: ReturnType<typeof planDimensions>[number]) => boolean) =>
    list.filter(where).map((d) => Math.round(Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y)))

  it('give the whole above and on the left, the outer walls piece by piece below and on the right, 800 mm out, on the corners and the sides of the doors', () => {
    const list = planDimensions(house(), 'page_1', registry)
    expect(lengths(list, (d) => d.a.y === -100 && d.b.y === -100)).toEqual([5200])
    expect(list.find((d) => d.a.y === -100)!.offset).toBe(-800)
    expect(lengths(list, (d) => d.a.x === -100 && d.b.x === -100)).toEqual([3200])
    expect(lengths(list, (d) => d.a.y === 3100 && d.b.y === 3100)).toEqual([700, 900, 3600])
    expect(list.filter((d) => d.a.y === 3100).map((d) => d.a.x)).toEqual([-100, 600, 1500])
    expect(lengths(list, (d) => d.a.x === 5100 && d.b.x === 5100)).toEqual([3200])
  })

  it('give a side both rows, the detailed one nearer, or nothing, as asked', () => {
    const list = planDimensions(house(), 'page_1', registry, { bottom: 'both', top: 'none', left: 'none', right: 'none' })
    expect(list.map((d) => d.offset)).toEqual([800, 800, 800, 1400])
  })

  it('follow the walls once put down: their ends are on corners and the sides of doors', () => {
    const doc = applyOps(
      house(),
      planDimensions(house(), 'page_1', registry).map((d, i): Op => ({ op: 'add_node', node: { type: 'dimension', id: `d${i}`, parent: 'page_1', ...d } as never })),
    )
    const slid = applyEdit(doc, [{ op: 'update_node', id: 'door', patch: { x: 1600 } }], registry).doc
    const below = Object.values(slid.nodes).filter((n): n is NodeOf<'dimension'> => n.type === 'dimension' && n.a.y === 3100)
    expect(below.map((d) => [d.a.x, d.b.x]).sort((p, q) => p[0] - q[0])).toEqual([
      [-100, 1600],
      [1600, 2500],
      [2500, 5100],
    ])
  })
})
