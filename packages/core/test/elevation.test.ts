import { describe, expect, it } from 'vitest'
import { applyEdit, applyOps, createDocument, depthPatch, elevationWall, farSide, sideViews, elevationHeightOps, elevationItemAt, elevationMovePatch, elevationPrimitives, FORMAT_VERSION, NewerFormatError, parseDocument, Registry, serializeDocument, shownInElevations, splitWallOps, transformOps, wallFaceAt, roomFaces, roomViews, outerSide, outerFaces, markerPrimitives, markerOf, MARKER, buildScene, printedScene, type Document, type NodeOf, type Op, type Primitive } from '../src'
import { viewNodes, viewOps, type ViewSpec } from './view-nodes'

/*
 * Elevations (elevation.ts): the face of a wall seen from in front, drawn from the plan each time.
 * A door that cuts the wall it is in, with a front drawing; a socket fixed on walls with none, drawn
 * as a small square; and a window that says nothing of its front, drawn as the box of its opening.
 */
const registry = new Registry().use({
  id: 'test.house',
  name: 'House',
  version: '1.0.0',
  activate(api) {
    api.registerParametric({
      kind: 'test.door',
      label: 'Door',
      params: [
        { key: 'width', label: 'Width', type: 'number', default: 900 },
        { key: 'height', label: 'Height', type: 'number', default: 2000 },
      ],
      opening: ({ width }) => ({ from: 0, to: width }),
      build: ({ width }) => [{ kind: 'path', points: [{ x: 0, y: 0 }, { x: width, y: 0 }] }],
      front: ({ width, height }) => [{ kind: 'path', points: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: -height }, { x: 0, y: -height }], closed: true }],
    })
    api.registerParametric({ kind: 'test.window', label: 'Window', params: [{ key: 'height', label: 'Height', type: 'number', default: 1200 }], opening: () => ({ from: 0, to: 1000 }), build: () => [] })
    api.registerParametric({ kind: 'test.socket', label: 'Socket', params: [], mount: { on: 'wall', height: 300 }, build: () => [{ kind: 'path', points: [{ x: -100, y: 0 }, { x: 100, y: 0 }] }] })
  },
})

/**
 * A wall 6 m long and 200 thick along y = 0, its lower face at y = 100; a wall across its start,
 * down from (0, 0); a door 1 m from its start, a socket on its lower face at 3 m, 450 high, and a
 * window 4.5 m along; and an elevation of that lower face as the tool makes it: its line 1 m in
 * front of the face, at y = 1100, from across the corner of the room at x = 100 to across the
 * wall's end, its far side on the face; drawn with its floor at (100, 10 000), so that a point of
 * the face is drawn at the x it has on the plan.
 */
const plan = (extra: Record<string, unknown>[] = []): Document =>
  applyOps(
    createDocument('Plan'),
    [
      { type: 'wall', id: 'w', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 },
      { type: 'wall', id: 'side', a: { x: 0, y: 0 }, b: { x: 0, y: 4000 }, thickness: 200 },
      { type: 'parametric', id: 'door', kind: 'test.door', props: {}, x: 1000, y: 0 },
      { type: 'parametric', id: 'socket', kind: 'test.socket', props: {}, x: 3000, y: 100, z: 450 },
      { type: 'parametric', id: 'window', kind: 'test.window', props: {}, x: 4500, y: 0 },
      { type: 'elevation', id: 'e', a: { x: 100, y: 1100 }, b: { x: 6000, y: 1100 }, depth: 1000, x: 100, y: 10000, name: 'Kitchen, north wall' },
      ...extra,
    ]
      .flatMap((node) => (node.type === 'elevation' ? viewNodes(node as never as ViewSpec) : [node]))
      .map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })),
  )

const view = (doc: Document) => elevationPrimitives(doc.nodes.ev as NodeOf<'elevation'>, doc, registry)
const boxes = (prims: Primitive[]) =>
  prims.flatMap((p) => {
    if (p.kind !== 'path' || !p.closed || p.texture) return []
    const xs = p.points.map((q) => Math.round(q.x))
    const ys = p.points.map((q) => Math.round(q.y))
    return [[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]]
  })
const line = (doc: Document) => {
  const { a, b } = doc.nodes.ev as NodeOf<'elevation'>
  return [a, b].map((p) => [Math.round(p.x), Math.round(p.y)])
}
const edited = (doc: Document, ops: Op[]) => applyEdit(doc, ops, registry).doc

describe('elevations', () => {
  it('look at the face of the wall beside the pointer, from that side, so that what is on its left is on the left of the view', () => {
    // Inside the room, from its corner at x = 100, not from inside the wall across the start.
    expect(wallFaceAt(plan(), 'page_1', { x: 3000, y: 400 }, 500)).toMatchObject({ face: 'right', a: { x: 100, y: 100 }, b: { x: 6000, y: 100 } })
    // Outside, round the corner to x = -100.
    expect(wallFaceAt(plan(), 'page_1', { x: 3000, y: -400 }, 500)).toMatchObject({ face: 'left', a: { x: 6000, y: -100 }, b: { x: -100, y: -100 } })
    expect(wallFaceAt(plan(), 'page_1', { x: 3000, y: 2000 }, 500)).toBeNull()
  })

  it('draw the face, its door and window, what is fixed on it at its height, and the floor, nothing past the ends of the line', () => {
    const prims = view(plan())
    // Heights go up the sheet from the floor at y = 10 000: the face 2500 high (no height given),
    // the door's front 2 m, the window as the box of its opening, the socket a square at 450.
    expect(boxes(prims)).toEqual([
      [100, 7500, 6000, 10000],
      [1000, 8000, 1900, 10000],
      [4500, 8800, 5500, 10000],
      [2960, 9510, 3040, 9590],
    ])
    // Its name is not written on the drawing.
    expect(prims.some((p) => p.kind === 'text')).toBe(false)
    // The floor runs from end to end of the line, not under the wall across its start, which the line stops against.
    expect(prims).toContainEqual(expect.objectContaining({ kind: 'path', points: [{ x: 100, y: 10000 }, { x: 6000, y: 10000 }] }))
  })

  it('cut a wall the line goes into as far as it goes, and none it stops short of', () => {
    // From 100 mm inside the wall across the start (its middle, x = 0) to 1 m short of the wall's end.
    const doc = looking(plan(), [0, 1100], [5000, 1100])
    const prims = view(doc)
    expect(boxes(prims)).toContainEqual([100, 7500, 200, 10000])
    const drawn = boxes(prims.filter((p) => !p.clip))
    expect(Math.min(...drawn.map((b) => b[0]))).toBe(100)
    expect(Math.max(...drawn.map((b) => b[2]))).toBe(5100)
    // The window, 4.5 m to 5.5 m along the wall, is drawn clipped at the end of the line, and taken only there.
    const window = prims.find((p) => p.kind === 'path' && p.clip && boxes([p])[0][0] === 4600)!
    expect(window.clip).toEqual([[{ x: 100, y: 1e6 + 10000 }, { x: 5100, y: 1e6 + 10000 }, { x: 5100, y: 10000 - 1e6 }, { x: 100, y: 10000 - 1e6 }]])
    expect(elevationItemAt(doc.nodes.ev as NodeOf<'elevation'>, doc, registry, { x: 5300, y: 9000 })).toBeNull()
    expect(elevationItemAt(doc.nodes.ev as NodeOf<'elevation'>, doc, registry, { x: 4800, y: 9000 })?.node.id).toBe('window')
    // Stopping 1 mm short of it draws nothing of it.
    expect(view(looking(plan(), [101, 1100], [5000, 1100])).some((p) => p.kind === 'path' && p.fill === '#e8ecf1')).toBe(false)
  })

  it('stand as high as the wall or its page says', () => {
    const doc = applyOps(plan(), [
      { op: 'update_node', id: 'page_1', patch: { wallHeight: 2700 } },
      { op: 'update_node', id: 'side', patch: { height: 3000 } },
      // The line taken into the wall across its start, to its middle, so that the view cuts it.
      { op: 'update_node', id: 'ev', patch: { a: { x: 0, y: 1100 } } },
    ])
    expect(boxes(view(doc))).toContainEqual([200, 7300, 6100, 10000])
    expect(boxes(view(doc))).toContainEqual([100, 7000, 200, 10000])
  })

  it('show nothing of the other face, and nothing of a wall away from the line', () => {
    const doc = applyOps(plan(), [{ op: 'update_node', id: 'ev', patch: { a: { x: 6000, y: -1100 }, b: { x: 0, y: -1100 } } }])
    // Seen from above the wall: the door and window go through it, the socket is on the other face.
    expect(boxes(view(doc))).toHaveLength(3)
    const away = applyOps(plan(), [{ op: 'update_node', id: 'ev', patch: { a: { x: 0, y: 3500 }, b: { x: 6000, y: 3500 } } }])
    // The wall across, which it starts in the middle of: from its start to 100 mm after.
    expect(boxes(view(away))).toEqual([[100, 7500, 200, 10000]])
  })

  it('follow their wall moved, made thicker, longer or shorter, and stay whole across a wall cut in two', () => {
    const doc = plan()
    // Moved down 1 m, its start still in the wall across it, which it now stops against: from x = 100 still.
    expect(line(edited(doc, [{ op: 'update_node', id: 'w', patch: { a: { x: 0, y: 1000 }, b: { x: 6000, y: 1000 } } }]))).toEqual([[100, 2100], [6000, 2100]])
    // Moved clear of it, its face runs from its end.
    expect(line(edited(doc, [{ op: 'update_node', id: 'w', patch: { a: { x: 0, y: 5000 }, b: { x: 6000, y: 5000 } } }]))).toEqual([[0, 6100], [6000, 6100]])
    expect(line(edited(doc, [{ op: 'update_node', id: 'w', patch: { thickness: 300 } }]))).toEqual([[100, 1150], [6000, 1150]])
    expect(line(edited(doc, [{ op: 'update_node', id: 'w', patch: { b: { x: 8000, y: 0 } } }]))).toEqual([[100, 1100], [8000, 1100]])
    expect(line(edited(doc, [{ op: 'update_node', id: 'w', patch: { b: { x: 4000, y: 0 } } }]))).toEqual([[100, 1100], [4000, 1100]])
    const split = splitWallOps(doc.nodes.w as never, { x: 3000, y: 0 }, 'w2')!
    expect(edited(doc, split.ops).nodes.ev).toBe(doc.nodes.ev)
    // Turned round, the wall's faces are where they were: the view has not moved.
    expect(edited(doc, [{ op: 'update_node', id: 'w', patch: { a: { x: 6000, y: 0 }, b: { x: 0, y: 0 } } }]).nodes.ev).toBe(doc.nodes.ev)
  })

  it('make a drawing of version 6 (their line in them), which says version 2 while it has none, for the versions before them', () => {
    expect(JSON.parse(serializeDocument(plan())).version).toBe(6)
    const without = applyOps(plan(), [{ op: 'remove_node', id: 'ev' }])
    expect(JSON.parse(serializeDocument(without)).version).toBe(2)
    // Read, it is of the version this one writes.
    expect(parseDocument(JSON.parse(serializeDocument(without))).version).toBe(FORMAT_VERSION)
    expect(parseDocument(JSON.parse(serializeDocument(plan()))).nodes.ev).toEqual(plan().nodes.ev)
  })
})

const elevation = (doc: Document) => doc.nodes.ev as NodeOf<'elevation'>
const socket = (doc: Document) => doc.nodes.socket as NodeOf<'parametric'>
/** The elevation of `doc` looking from another line, drawn at the same place. */
const looking = (doc: Document, a: [number, number], b: [number, number]) => applyOps(doc, [{ op: 'update_node', id: 'ev', patch: { a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } } }])

describe('what an elevation shows is the plan', () => {
  it('finds the object under a point of the view, what is fixed on the face before the door around it', () => {
    const doc = plan()
    // The socket at 3 m along, 450 high: (3000, 9550) in the view.
    expect(elevationItemAt(elevation(doc), doc, registry, { x: 3000, y: 9550 })).toMatchObject({ role: 'fixed', node: { id: 'socket' } })
    expect(elevationItemAt(elevation(doc), doc, registry, { x: 1400, y: 9000 })).toMatchObject({ role: 'opening', node: { id: 'door' } })
    expect(elevationItemAt(elevation(doc), doc, registry, { x: 2500, y: 9000 })).toBeNull()
    // A socket put inside the door's box, 300 high at 1.2 m: it is the one taken.
    const inDoor = applyOps(doc, [{ op: 'update_node', id: 'socket', patch: { x: 1200, z: 300 } }])
    expect(elevationItemAt(elevation(inDoor), inDoor, registry, { x: 1200, y: 9700 })).toMatchObject({ node: { id: 'socket' } })
    // A little way off its box, within the margin given.
    expect(elevationItemAt(elevation(doc), doc, registry, { x: 3045, y: 9550 })).toBeNull()
    expect(elevationItemAt(elevation(doc), doc, registry, { x: 3045, y: 9550 }, 10)).toMatchObject({ node: { id: 'socket' } })
  })

  it('moves what is dragged in it on the plan: along the wall and up, within the wall and never below the floor', () => {
    const doc = plan()
    expect(elevationMovePatch(elevation(doc), doc, registry, socket(doc), 500, 200)).toEqual({ x: 3500, y: 100, rotation: 0, z: 650 })
    expect(elevationMovePatch(elevation(doc), doc, registry, socket(doc), 9000, -1000)).toEqual({ x: 6000, y: 100, rotation: 0, z: 0 })
    // A door goes along its wall only.
    expect(elevationMovePatch(elevation(doc), doc, registry, doc.nodes.door as NodeOf<'parametric'>, -300, 500)).toEqual({ x: 700, y: 0 })
  })

  it('moves the right way along a wall seen from its other side, where its start is on the right', () => {
    // A socket on the upper face, seen from above: across the view to the right is towards x = 0.
    const doc = looking(applyOps(plan(), [{ op: 'update_node', id: 'socket', patch: { y: -100, rotation: 180 } }]), [6000, -100], [0, -100])
    expect(elevationMovePatch(elevation(doc), doc, registry, socket(doc), 500, 0)).toEqual({ x: 2500, y: -100, rotation: 180, z: 450 })
    // In the view, the socket 3 m from x = 6000, drawn from x = 100.
    expect(elevationItemAt(elevation(doc), doc, registry, { x: 3100, y: 9550 })).toMatchObject({ node: { id: 'socket' } })
  })

  it('makes what is pulled up by its top taller, its bottom where it is, and a component taller for all its placements', () => {
    const cabinets = new Registry().use({
      id: 'test.cabinets',
      name: 'Cabinets',
      version: '1.0.0',
      activate(api) {
        const height = { key: 'height', label: 'Height', type: 'number' as const, default: 700 }
        api.registerParametric({ kind: 'test.hung', label: 'Hung', params: [height], mount: { on: 'wall', height: 1450, measured: 'bottom' }, build: () => [] })
        api.registerParametric({ kind: 'test.mirror', label: 'Mirror', params: [height], mount: { on: 'wall', height: 1500 }, build: () => [] })
      },
    })
    const doc = plan()
    const grown = (id: string, dh: number, reg = registry, at = doc) => elevationHeightOps(at, reg, at.nodes[id] as NodeOf<'parametric'>, dh)
    // A door from the floor, a window above its sill: taller by as much; never less than 1 mm.
    expect(grown('door', 300)).toEqual([{ op: 'update_node', id: 'door', patch: { props: { height: 2300 } } }])
    expect(grown('window', -5000)).toEqual([{ op: 'update_node', id: 'window', patch: { props: { height: 1 } } }])
    // A socket has no height to change.
    expect(grown('socket', 300)).toBeNull()
    // Hung by its underside, it stays there; hung by its middle, that goes up half as much.
    const hung = applyOps(doc, [
      { op: 'add_node', node: { type: 'parametric', id: 'hung', parent: 'page_1', kind: 'test.hung', props: {}, x: 2000, y: 100 } },
      { op: 'add_node', node: { type: 'parametric', id: 'mirror', parent: 'page_1', kind: 'test.mirror', props: {}, x: 4000, y: 100 } },
    ])
    expect(grown('hung', 100, cabinets, hung)).toEqual([{ op: 'update_node', id: 'hung', patch: { props: { height: 800 } } }])
    expect(grown('mirror', 100, cabinets, hung)).toEqual([{ op: 'update_node', id: 'mirror', patch: { props: { height: 800 }, z: 1550 } }])
    // A placement drawn at half size: its component is made 2 × 100 taller, for every placement of it.
    const placed = applyOps(doc, [
      { op: 'add_node', node: { type: 'component', id: 'cupboard', parent: null, height: 2000 } as never },
      { op: 'add_node', node: { type: 'instance', id: 'i', parent: 'page_1', component: 'cupboard', x: 2000, y: 400, scale: 0.5 } as never },
    ])
    expect(elevationHeightOps(placed, registry, placed.nodes.i as NodeOf<'instance'>, 100)).toEqual([{ op: 'update_node', id: 'cupboard', patch: { height: 2200 } }])
  })

  it('draws what stands in view at its height above the floor, raised and lowered back to the floor by dragging it', () => {
    const units = new Registry().use({
      id: 'test.units',
      name: 'Units',
      version: '1.0.0',
      activate(api) {
        api.registerParametric({
          kind: 'test.unit',
          label: 'Unit',
          params: [{ key: 'height', label: 'Height', type: 'number', default: 900 }],
          mount: { on: 'floor' },
          height: ({ height }) => height,
          build: () => [{ kind: 'path', points: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 500 }, { x: 0, y: 500 }], closed: true }],
        })
      },
    })
    const doc = applyOps(plan(), [
      { op: 'add_node', node: { type: 'parametric', id: 'u', parent: 'page_1', kind: 'test.unit', props: {}, x: 2000, y: 100 } },
      { op: 'add_node', node: { type: 'component', id: 'mirror', parent: null, height: 800 } as never },
      { op: 'add_node', node: { type: 'instance', id: 'm', parent: 'page_1', component: 'mirror', x: 3500, y: 200, z: 1200 } as never },
      { op: 'add_node', node: { type: 'rect', id: 'glass', parent: 'mirror', x: 0, y: 0, width: 600, height: 50 } as never },
    ])
    // The floor of the view is at y = 10 000: on it, 900 high; the mirror's underside 1200 above it.
    expect(shownInElevations(doc, units, ['u'])[0].box).toMatchObject({ minY: 9100, maxY: 10000 })
    expect(shownInElevations(doc, units, ['m'])[0].box).toMatchObject({ minY: 8000, maxY: 8800 })
    const unit = doc.nodes.u as NodeOf<'parametric'>
    expect(elevationMovePatch(elevation(doc), doc, units, unit, 0, 300)).toEqual({ x: 2000, y: 100, z: 300 })
    const raised = applyOps(doc, [{ op: 'update_node', id: 'u', patch: { z: 300 } }])
    expect(shownInElevations(raised, units, ['u'])[0].box).toMatchObject({ minY: 8800, maxY: 9700 })
    // Pulled down past the floor: on it again, with no height of its own.
    expect(elevationMovePatch(elevation(raised), raised, units, raised.nodes.u as NodeOf<'parametric'>, 0, -500)).toEqual({ x: 2000, y: 100, z: null })
    expect(elevationMovePatch(elevation(doc), doc, units, doc.nodes.m as NodeOf<'instance'>, 100, -200)).toEqual({ x: 3600, y: 200, z: 1000 })
  })

  it('draws an object whose kind an extension brings after the view was drawn, the drawing unchanged (#110)', () => {
    // The editor's registry is one object, refilled when an extension is added (apps/web/src/extensions.ts).
    const known = new Registry().use({ id: 'test.house', name: 'House', version: '1.0.0', activate: () => {} })
    const doc = applyOps(plan(), [{ op: 'add_node', node: { type: 'parametric', id: 'fridge', parent: 'page_1', kind: 'test.fridge', props: {}, x: 2000, y: 100 } }])
    expect(shownInElevations(doc, known, ['fridge'])).toEqual([])
    known.use({
      id: 'test.appliances',
      name: 'Appliances',
      version: '1.0.0',
      activate(api) {
        api.registerParametric({
          kind: 'test.fridge',
          label: 'Fridge',
          params: [],
          height: () => 1800,
          build: () => [{ kind: 'path', points: [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 700 }, { x: 0, y: 700 }], closed: true }],
        })
      },
    })
    expect(shownInElevations(doc, known, ['fridge'])[0]?.box).toMatchObject({ minX: 2000, maxX: 2900, minY: 8200, maxY: 10000 })
  })

  it('says where the elevations show what is selected, and nothing for what they do not show', () => {
    const doc = plan()
    expect(shownInElevations(doc, registry, ['socket'])).toEqual([{ view: elevation(doc), box: { minX: 2960, minY: 9510, maxX: 3040, maxY: 9590 } }])
    // A selected wall is outlined by the face the view sees of it; one it neither sees nor cuts is not.
    expect(shownInElevations(doc, registry, ['w'])).toEqual([{ view: elevation(doc), box: { minX: 100, minY: 7500, maxX: 6000, maxY: 10000 } }])
    expect(shownInElevations(doc, registry, ['side'])).toEqual([])
    expect(shownInElevations(doc, registry, [])).toEqual([])
  })

  it('still shows what is taken off the face into what it sees, and stops showing it out of it', () => {
    // 300 off the face into the room: still in view, between the face and the line at y = 1100.
    const off = applyOps(plan(), [{ op: 'update_node', id: 'socket', patch: { y: 400 } }])
    expect(shownInElevations(off, registry, ['socket'])).toHaveLength(1)
    // Past the line, behind whoever looks: not in view.
    const behind = applyOps(plan(), [{ op: 'update_node', id: 'socket', patch: { y: 2000 } }])
    expect(shownInElevations(behind, registry, ['socket'])).toEqual([])
    const back = applyOps(behind, [{ op: 'update_node', id: 'socket', patch: { y: 100 } }])
    expect(shownInElevations(back, registry, ['socket'])).toHaveLength(1)
  })
})

describe('elevations of every kind of wall', () => {
  it('draw the faces of both halves of a wall cut in two as one face', () => {
    const doc = plan()
    const halves = applyOps(doc, splitWallOps(doc.nodes.w as never, { x: 3000, y: 0 }, 'w2')!.ops)
    // Each half its own face, with what is on it drawn after it.
    expect(boxes(view(halves))).toContainEqual([100, 7500, 3000, 10000])
    expect(boxes(view(halves))).toContainEqual([3000, 7500, 6000, 10000])
  })

  it('look at a wall at an angle, as long as it is', () => {
    const doc = applyOps(createDocument('Plan'), [
      { op: 'add_node', node: { type: 'wall', id: 'w', parent: 'page_1', a: { x: 0, y: 0 }, b: { x: 3000, y: 4000 }, thickness: 200 } },
    ])
    const face = wallFaceAt(doc, 'page_1', { x: 2000, y: 2000 }, 500)!
    const viewed = applyOps(doc, viewOps({ id: 'e', a: face.a, b: face.b, x: 0, y: 10000 }))
    expect(boxes(view(viewed))).toEqual([[0, 7500, 5000, 10000]])
  })

  it('look at the face of a wall drawn by its face, and at the lining laid on it rather than the wall under it', () => {
    const doc = applyOps(createDocument('Plan'), [
      { op: 'add_node', node: { type: 'wall', id: 'w', parent: 'page_1', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200, justify: 'left' } },
      { op: 'add_node', node: { type: 'wall', id: 'lining', parent: 'page_1', a: { x: 0, y: 200 }, b: { x: 6000, y: 200 }, thickness: 20, justify: 'left' } },
    ])
    expect(wallFaceAt(doc, 'page_1', { x: 2000, y: 600 }, 500)).toMatchObject({ wall: { id: 'lining' }, a: { x: 0, y: 220 }, b: { x: 6000, y: 220 } })
  })

  it('cut a wall the line runs into plain grey, whatever it is made of', () => {
    const doc = applyOps(plan(), [
      { op: 'add_material', material: { id: 'brick', name: 'Brick', fill: '#efc7b4', pattern: { kind: 'Lines', spacing: 60 } } },
      { op: 'update_node', id: 'side', patch: { material: 'brick' } },
      { op: 'update_node', id: 'ev', patch: { a: { x: 0, y: 1100 } } },
    ])
    const prims = view(doc)
    expect(prims).toContainEqual(expect.objectContaining({ kind: 'path', fill: '#e8ecf1', closed: true }))
    expect(prims.some((p) => p.kind === 'path' && (p.texture || p.fill === '#efc7b4'))).toBe(false)
  })

  it('keep their face where it is when given another depth, their line moving; a section keeps its line', () => {
    const doc = plan()
    const line = doc.nodes.ev as NodeOf<'elevation'>
    expect(depthPatch(doc, line, 500)).toEqual({ depth: 500, a: { x: 100, y: 600 }, b: { x: 6000, y: 600 } })
    // Back to the default depth, 6 m in front of the face.
    expect(depthPatch(doc, line, undefined)).toEqual({ depth: null, a: { x: 100, y: 6100 }, b: { x: 6000, y: 6100 } })
    const section = looking(doc, [0, 3500], [6000, 3500])
    expect(depthPatch(section, section.nodes.ev as NodeOf<'elevation'>, 500)).toEqual({ depth: 500 })
  })

  it('show nothing of a curved wall, and nothing at all for a line of no length', () => {
    const curved = applyOps(plan(), [{ op: 'update_node', id: 'w', patch: { bulge: 400 } }])
    expect(wallFaceAt(curved, 'page_1', { x: 3000, y: -2000 }, 3000)?.wall.id).not.toBe('w')
    expect(view(looking(plan(), [100, 100], [100, 100]))).toEqual([])
  })

  it('see walls in groups', () => {
    const doc = applyOps(plan(), [
      { op: 'add_node', node: { type: 'group', id: 'g', parent: 'page_1' } },
      { op: 'update_node', id: 'w', patch: { parent: 'g' } },
    ])
    expect(boxes(view(doc))[0]).toEqual([100, 7500, 6000, 10000])
  })
})

describe('elevations follow every edit of their wall', () => {
  it('keep a view of part of a face where it is on a wall made longer, and take it along on a wall moved', () => {
    const part = looking(plan(), [1000, 1100], [4000, 1100])
    expect(edited(part, [{ op: 'update_node', id: 'w', patch: { b: { x: 9000, y: 0 } } }]).nodes.ev).toBe(part.nodes.ev)
    expect(line(edited(part, [{ op: 'update_node', id: 'w', patch: { a: { x: 0, y: 500 }, b: { x: 6000, y: 500 } } }]))).toEqual([[1000, 1600], [4000, 1600]])
  })

  it('keep the start of the view at the start of a wall whose start is dragged in', () => {
    expect(line(edited(plan(), [{ op: 'update_node', id: 'w', patch: { a: { x: 1500, y: 0 } } }]))).toEqual([[1500, 1100], [6000, 1100]])
  })

  it('turn with a wall turned about its start, the view still of the same face', () => {
    // A quarter turn down to (0, 6000): its right face is now at x = -100, the view 1 m off it running down.
    expect(line(edited(plan(), [{ op: 'update_node', id: 'w', patch: { b: { x: 0, y: 6000 } } }]))).toEqual([[-1100, 0], [-1100, 6000]])
  })

  it('leave a line the edit changed itself, and one of a wall taken away', () => {
    const doc = plan()
    const moved = edited(doc, [
      { op: 'update_node', id: 'w', patch: { thickness: 300 } },
      { op: 'update_node', id: 'ev', patch: { depth: 1000 } },
    ])
    expect(line(moved)).toEqual([[100, 1100], [6000, 1100]])
    expect(edited(doc, [{ op: 'remove_node', id: 'w' }]).nodes.ev).toBe(doc.nodes.ev)
  })

  it('stay upright and keep looking at the plan when the drawing is turned round them', () => {
    const doc = plan()
    const ops = transformOps(doc, [doc.nodes.ev], { pivot: { x: 100, y: 10000 }, rotation: 90 }, registry)
    const turned = applyOps(doc, ops)
    // Turned alone, it looks where it did.
    const { a, b } = doc.nodes.ev as NodeOf<'elevation'>
    expect(elevation(turned)).toMatchObject({ x: 100, y: 10000, a, b })
    expect(boxes(view(turned))[0]).toEqual([100, 7500, 6000, 10000])
  })
})

describe('drawings with elevations from other versions', () => {
  it('are refused by a version that reads only up to version 2, which a drawing without one still is', () => {
    const json = JSON.parse(serializeDocument(plan()))
    expect(() => parseDocument({ ...json, version: FORMAT_VERSION + 1 })).toThrow(NewerFormatError)
    // A drawing of version 2 with no elevation opens, and is of the latest version once read.
    const old = JSON.parse(serializeDocument(applyOps(plan(), [{ op: 'remove_node', id: 'ev' }])))
    expect(old.version).toBe(2)
    expect(parseDocument(old).nodes.door).toBeDefined()
  })
})

describe('elevations look at the face as it is drawn', () => {
  it('keep a socket dragged in them on the face, not inside the wall at the corner', () => {
    const doc = plan()
    // Dragged 5 m to the left from 3 m along: it stops at the corner of the room, x = 100.
    expect(elevationMovePatch(elevation(doc), doc, registry, socket(doc), -5000, 0)).toMatchObject({ x: 100, y: 100 })
  })

  it('show the walls at the corners of a room only where the line goes into them, and none past them', () => {
    // A room 4 m by 3 m of walls 200 thick drawn by their middles, and a wall 1 m past its right side.
    const doc = applyOps(createDocument('Plan'), [
      ...[
        ['n', [0, 0], [4000, 0]],
        ['e2', [4000, 0], [4000, 3000]],
        ['s', [4000, 3000], [0, 3000]],
        ['w2', [0, 3000], [0, 0]],
        ['far', [5000, -1000], [5000, 4000]],
      ].map(([id, a, b]): Op => ({ op: 'add_node', node: { type: 'wall', id, parent: 'page_1', a: { x: (a as number[])[0], y: (a as number[])[1] }, b: { x: (b as number[])[0], y: (b as number[])[1] }, thickness: 200 } as never })),
    ])
    const face = wallFaceAt(doc, 'page_1', { x: 2000, y: 400 }, 500)!
    expect(face).toMatchObject({ a: { x: 100, y: 100 }, b: { x: 3900, y: 100 } })
    const viewed = applyOps(doc, viewOps({ id: 'e', a: face.a, b: face.b, x: 100, y: 10000 }))
    // The face from corner to corner, and nothing of the walls at the corners, which the line stops against; the far wall is not in it.
    expect(boxes(view(viewed))).toEqual([[100, 7500, 3900, 10000]])
    // Taken through both corner walls, it cuts them through, and still nothing of the far wall 1 m past them.
    const through = applyOps(doc, viewOps({ id: 'e', a: { x: -100, y: 100 }, b: { x: 4100, y: 100 }, x: -100, y: 10000 }))
    expect(boxes(view(through))).toEqual([
      [100, 7500, 3900, 10000],
      [3900, 7500, 4100, 10000],
      [-100, 7500, 100, 10000],
    ])
  })

  it('keep the view from corner to corner when a side of the room is moved', () => {
    const doc = plan()
    // The wall across the start moved 500 to the right, the start of the face with it (as when dragged, both ends of a corner follow).
    const moved = edited(doc, [
      { op: 'update_node', id: 'side', patch: { a: { x: 500, y: 0 }, b: { x: 500, y: 4000 } } },
      { op: 'update_node', id: 'w', patch: { a: { x: 500, y: 0 } } },
    ])
    expect(line(moved)).toEqual([[600, 1100], [6000, 1100]])
  })
})

describe('a room, and the outside, under the elevation tool', () => {
  /** The house of the four sides: a room of 5 by 3 m cut in two by a wall at 2.5 m, walls 200 thick on their lines, 100 inside. */
  const house = (): Document =>
    applyOps(
      createDocument('Plan'),
      [
        { type: 'wall', id: 'top', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 },
        { type: 'wall', id: 'right', a: { x: 5000, y: 0 }, b: { x: 5000, y: 3000 }, thickness: 200 },
        { type: 'wall', id: 'bottom', a: { x: 0, y: 3000 }, b: { x: 5000, y: 3000 }, thickness: 200 },
        { type: 'wall', id: 'left', a: { x: 0, y: 0 }, b: { x: 0, y: 3000 }, thickness: 200 },
        { type: 'wall', id: 'inside', a: { x: 2500, y: 0 }, b: { x: 2500, y: 3000 }, thickness: 100 },
      ].map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })),
    )
  const length = (f: { a: { x: number; y: number }; b: { x: number; y: number } }) => Math.round(Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y))

  it('gives the faces round a room, seen from inside, each as long as the room is along it', () => {
    const faces = roomFaces(house(), 'page_1', { x: 1000, y: 1500 })
    expect(faces.map((f) => [f.wall.id, length(f)]).sort()).toEqual([
      ['bottom', 2350],
      ['inside', 2800],
      ['left', 2800],
      ['top', 2350],
    ])
    // Each is seen from inside: the room is on its right, where its view stands.
    for (const f of faces) {
      const n = { x: -(f.b.y - f.a.y) / length(f), y: (f.b.x - f.a.x) / length(f) }
      const front = { x: (f.a.x + f.b.x) / 2 + n.x * 500, y: (f.a.y + f.b.y) / 2 + n.y * 500 }
      expect(front.x > 100 && front.x < 2450 && front.y > 100 && front.y < 2900).toBe(true)
    }
    // One after the other round the room.
    for (let i = 0; i < faces.length; i++) expect(Math.hypot(faces[i].b.x - faces[(i + 1) % 4].a.x, faces[i].b.y - faces[(i + 1) % 4].a.y)).toBeLessThan(1)
    expect(roomFaces(house(), 'page_1', { x: -2000, y: 1500 })).toEqual([])
  })

  it('tells an outer face from an inner one, and the side of the building it looks out to', () => {
    const doc = house()
    const at = (x: number, y: number) => outerSide(doc, 'page_1', wallFaceAt(doc, 'page_1', { x, y }, 300)!)
    expect(at(2000, -300)).toBe('top')
    expect(at(5300, 1500)).toBe('right')
    expect(at(1000, 3300)).toBe('bottom')
    expect(at(-300, 1500)).toBe('left')
    expect(at(2000, 300)).toBeNull()
    expect(at(2400, 1500)).toBeNull()
    // A wall alone closes no room: there is no outside of a building yet.
    const lone = applyOps(createDocument('Plan'), [{ op: 'add_node', node: { type: 'wall', id: 'w', parent: 'page_1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200 } as never }])
    expect(outerSide(lone, 'page_1', wallFaceAt(lone, 'page_1', { x: 2000, y: 300 }, 300)!)).toBeNull()
    expect(outerFaces(doc, 'page_1').map((f) => [f.wall.id, f.side]).sort()).toEqual([
      ['bottom', 'bottom'],
      ['left', 'left'],
      ['right', 'right'],
      ['top', 'top'],
    ])
  })

  it('puts the views of a room in a row below the plan and below the views already there', () => {
    const doc = house()
    const views = roomViews(doc, 'page_1', { x: 1000, y: 1500 })
    expect(views).toHaveLength(4)
    // Each an elevation of its wall, its line 1 m in front of the face, inside the room.
    expect(views.map((view) => elevationWall(doc, { ...view, parent: 'page_1' })?.wall.id).sort()).toEqual(['bottom', 'inside', 'left', 'top'])
    // In a row from the left of the plan, below it: its floor under 3.1 m of plan, 1 m, 3 m of room and the height of the walls.
    expect(views.map((view) => view.y)).toEqual(Array(4).fill(views[0].y))
    expect(views[0].x).toBe(-100)
    for (let i = 1; i < 4; i++) expect(views[i].x).toBeGreaterThan(views[i - 1].x + length(views[i - 1]))
    const below = applyOps(doc, [{ op: 'add_node', node: { type: 'elevation', id: 'old', parent: 'page_1', ...views[0] } as never }])
    expect(roomViews(below, 'page_1', { x: 1000, y: 1500 })[0].y).toBeGreaterThan(views[0].y + 1500)
    expect(roomViews(doc, 'page_1', { x: -2000, y: 1500 })).toEqual([])
  })
})

describe('a view kept from one edit to the next', () => {
  it('is laid out again for a change near what it sees, after one far from it', () => {
    const doc = plan()
    const before = boxes(view(doc))
    // A wall far away: nothing it shows changes.
    const far = applyOps(doc, [{ op: 'add_node', node: { type: 'wall', id: 'far', parent: 'page_1', a: { x: 40000, y: 40000 }, b: { x: 45000, y: 40000 }, thickness: 200 } as never }])
    expect(boxes(view(far))).toEqual(before)
    // Then the face it looks at made shorter: it shows the new face.
    const near = applyOps(far, [{ op: 'update_node', id: 'w', patch: { b: { x: 3000, y: 0 } } }])
    expect(boxes(view(near))).not.toEqual(before)
  })
})

describe('the markers of elevations on their plan', () => {
  const house = (): Document =>
    applyOps(
      createDocument('Plan'),
      [
        { type: 'wall', id: 'top', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 },
        { type: 'wall', id: 'right', a: { x: 5000, y: 0 }, b: { x: 5000, y: 3000 }, thickness: 200 },
        { type: 'wall', id: 'bottom', a: { x: 0, y: 3000 }, b: { x: 5000, y: 3000 }, thickness: 200 },
        { type: 'wall', id: 'left', a: { x: 0, y: 0 }, b: { x: 0, y: 3000 }, thickness: 200 },
        { type: 'room', id: 'room', name: 'Living', x: 2500, y: 1500 },
      ].map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })),
    )
  type Line = { a: { x: number; y: number }; b: { x: number; y: number }; depth: number; x: number; y: number }
  const views = (doc: Document, list: Line[], name: string | null = 'Elevation') =>
    applyOps(doc, list.map((view, i): Op => ({ op: 'add_node', node: { type: 'elevation', id: `v${i + 1}`, parent: 'page_1', ...(name ? { name: `${name} ${i + 1}` } : {}), ...view } as never })))
  const view = (doc: Document, id: string) => doc.nodes[id] as NodeOf<'elevation'>
  const front: Line = { a: { x: 1000, y: 1100 }, b: { x: 4000, y: 1100 }, depth: 1000, x: 0, y: 8000 }

  it('is at the middle of an elevation’s line, pointing at the face it looks at, with its number', () => {
    const doc = views(house(), [front])
    const marker = markerOf(doc, view(doc, 'v1'))!
    expect(marker).toMatchObject({ centre: { x: 2500, y: 1100 }, size: MARKER, label: '1' })
    // Its line runs left to right, 1 m below the top wall: it looks up, at the wall.
    expect(marker.way.y).toBeCloseTo(-1)
    // A circle, a triangle and the number, printed but not part of the view's box.
    const prims = markerPrimitives(marker)
    expect(prims).toHaveLength(3)
    expect(prims.every((p) => p.aside)).toBe(true)
  })

  it('gives each elevation of a room’s walls its own, by its wall, rather than one they share', () => {
    const doc = views(house(), roomViews(house(), 'page_1', { x: 2500, y: 1500 }))
    const marks = ['v1', 'v2', 'v3', 'v4'].map((id) => markerOf(doc, view(doc, id))!)
    expect(marks.map((m) => m.label).sort()).toEqual(['1', '2', '3', '4'])
    expect(new Set(marks.map((m) => `${m.centre.x},${m.centre.y}`)).size).toBe(4)
    // Each where its line is, 1 m in front of its face: none under the room's name.
    for (const [i, id] of ['v1', 'v2', 'v3', 'v4'].entries()) {
      const { a, b } = view(doc, id)
      expect(marks[i].centre).toEqual({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
    }
  })

  it('is numbered by its place among the views of the plan when its name ends with no number', () => {
    const doc = views(house(), [front, { a: { x: 4000, y: 2000 }, b: { x: 1000, y: 2000 }, depth: 1000, x: 0, y: 12000 }], null)
    expect(markerOf(doc, view(doc, 'v2'))!.label).toBe('2')
  })

  it('goes where its line goes', () => {
    const doc = views(house(), [front])
    const moved = applyOps(doc, [{ op: 'update_node', id: 'v1', patch: { a: { x: 1000, y: 1600 }, b: { x: 4000, y: 1600 } } }])
    expect(markerOf(moved, view(moved, 'v1'))!.centre).toEqual({ x: 2500, y: 1600 })
  })

  it('is left off the plan by an elevation that says so, and a section has none', () => {
    const one = views(house(), [front])
    const off = applyOps(one, [{ op: 'update_node', id: 'v1', patch: { marker: false } }])
    expect(markerOf(off, view(off, 'v1'))).toBeNull()
    const cut = views(house(), [{ a: { x: -1000, y: 1500 }, b: { x: 6000, y: 1500 }, depth: 3000, x: 0, y: 8000 }], 'Section')
    expect(markerOf(cut, view(cut, 'v1'))).toBeNull()
  })

  it('is printed with the plan, and leaves the view’s box its picture', () => {
    const doc = views(house(), [front])
    const scene = buildScene(doc, 'page_1', registry)
    const item = scene.find((one) => one.id === 'v1')!
    expect(item.bounds!.minY).toBeGreaterThan(5000)
    const printed = printedScene(scene).find((one) => one.id === 'v1')!
    expect(printed.prims.some((p) => p.kind === 'ellipse' && p.cx === 2500 && p.cy === 1100)).toBe(true)
  })
})

describe('the four sides of a building', () => {
  /** A room of 5 by 3 m, its walls 200 thick on their lines, a window in its bottom wall 2 m along, and a wall inside it. */
  const house = (): Document =>
    applyOps(
      createDocument('Plan'),
      [
        { type: 'wall', id: 'top', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 200 },
        { type: 'wall', id: 'right', a: { x: 5000, y: 0 }, b: { x: 5000, y: 3000 }, thickness: 200 },
        { type: 'wall', id: 'bottom', a: { x: 0, y: 3000 }, b: { x: 5000, y: 3000 }, thickness: 200 },
        { type: 'wall', id: 'left', a: { x: 0, y: 0 }, b: { x: 0, y: 3000 }, thickness: 200 },
        { type: 'wall', id: 'inside', a: { x: 2500, y: 0 }, b: { x: 2500, y: 3000 }, thickness: 100 },
        { type: 'parametric', id: 'window', kind: 'test.window', props: {}, x: 2000, y: 3000 },
      ].map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })),
    )
  const withViews = (doc: Document) =>
    applyOps(
      doc,
      sideViews(doc, 'page_1').map(({ side, ...view }): Op => ({ op: 'add_node', node: { type: 'elevation', id: `${side}View`, parent: 'page_1', ...view } as never })),
    )

  it('are seen from outside, 1 m out from the walls, each across the whole building and drawn beyond its line', () => {
    const views = sideViews(house(), 'page_1')
    expect(views).toEqual([
      { side: 'top', a: { x: 5100, y: -1100 }, b: { x: -100, y: -1100 }, depth: 5200, x: -100, y: -4100 },
      { side: 'right', a: { x: 6100, y: 3100 }, b: { x: 6100, y: -100 }, depth: 7200, x: 9100, y: 2750 },
      { side: 'bottom', a: { x: -100, y: 4100 }, b: { x: 5100, y: 4100 }, depth: 5200, x: -100, y: 9600 },
      { side: 'left', a: { x: -1100, y: -100 }, b: { x: -1100, y: 3100 }, depth: 7200, x: -7300, y: 2750 },
    ])
    // Each sees from outside towards the building, and is an elevation of no one face: its far side is past the building.
    for (const view of views) {
      const [far] = farSide(view)
      const middle = { x: 2500, y: 1500 }
      expect(Math.hypot(far.x - middle.x, far.y - middle.y)).toBeGreaterThan(Math.hypot(view.a.x - middle.x, view.a.y - middle.y) - 1)
      expect(elevationWall(house(), { ...view, parent: 'page_1' })).toBeNull()
    }
    expect(sideViews(house(), 'page_1', [])).toEqual([])
  })

  it('draw the outside face of their side from corner to corner, with its window, and hide what is behind it', () => {
    const doc = withViews(house())
    const drawn = (id: string) => boxes(elevationPrimitives(doc.nodes[id] as NodeOf<'elevation'>, doc, registry))
    // Below the plan, its floor at y = 9600: the outside face 5.2 m wide and 2.5 m high, and the window 1.2 m high.
    expect(drawn('bottomView')).toContainEqual([-100, 7100, 5100, 9600])
    expect(drawn('bottomView')).toContainEqual([2000, 8400, 3000, 9600])
    // From above, what is behind the top wall (the room's far wall and its window, the wall inside) is drawn first,
    // and the outside face of the top wall last, filled, over all of it.
    const top = drawn('topView')
    expect(top.at(-1)).toEqual([-100, -6600, 5100, -4100])
    expect(top.every(([x0, y0, x1, y1]) => x0 >= -100 && x1 <= 5100 && y0 >= -6600 && y1 <= -4100)).toBe(true)
  })
})
