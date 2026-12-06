import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { alignables, alignMove, applyOps, buildScene, createDocument, moveAgainstWall, placeAgainstWall, placeBeside, Registry, type Document, type NodeOf, type Op } from '../src'

/*
 * Kitchen units set side by side along a wall, as they are dragged or placed from the library in
 * the editor: at every zoom people work at, with the grid snapping on at the step the editor uses
 * there, on walls thin and thick, a neighbour standing at an odd place, units of
 * every usual width and of other kinds, on either side of the neighbour, come short of it or into
 * it within reach, on walls level and upright and on either face. Wherever it comes within reach
 * of its neighbour, a unit ends up against it, with no gap and no overlap.
 */

const registry = new Registry().use(architecture)

/** The editor's reaches, in screen pixels (`canvas/gesture.ts`): to go against a wall, and against what is beside it. */
const MOUNT_REACH = 40
const TOUCH_REACH = 12
/** To line up with what is around, when nothing is touched. */
const ALIGN_REACH = 6
/** The step the editor moves by at a zoom with the grid on (`gridStep` in `apps/web/src/view.ts`): the finest automatic step at least 8 pixels on screen. */
const AUTOMATIC = [1, 5, 10, 50, 100, 500, 1000, 5000]
const gridStep = (zoom: number) => AUTOMATIC.find((step) => step * zoom >= 8) ?? 5000

const ZOOMS = [0.05, 0.1, 0.15, 0.25, 0.4, 0.7, 1, 1.5]
/** Of thin and thick walls: a wall's thickness moves the units across it, not along it. */
const THICKNESSES = [115, 200]
const WIDTHS = [300, 450, 600, 800]
const GAPS = [-0.9, -0.5, -0.1, 0, 0.1, 0.5, 0.9]

interface Case {
  /** Dragged from 3 m away, or placed from the library. */
  how: 'drag' | 'place'
  /** Which way the wall runs, and which face the units stand on. */
  wall: 'level' | 'upright'
  face: 'near' | 'far'
  thickness: number
  /** The unit moved or placed, and its neighbour. */
  kind: string
  width: number
  neighbour: string
  zoom: number
  /** Which side of the neighbour the unit goes to, and how far from it the pointer would leave it (negative: into it), as a share of the reach. */
  side: 'before' | 'after'
  gap: number
}

/** Where its neighbour starts along the wall: an odd place, as against a wall of odd thickness. */
const NEIGHBOUR_START = 1137.5

/**
 * A wall 9 m long, a neighbour standing on one of its faces, and the unit dragged or placed so
 * that its box would be `gap` from the neighbour's side: how far from it does it end up (negative:
 * into it)?
 */
function gapLeft(c: Case): number {
  const t = c.thickness
  // The wall along X (y = 0) or along Y (x = 0); its near face is the one on its right as it runs.
  const along = (s: number, out: number) => (c.wall === 'level' ? { x: s, y: out } : { x: -out, y: s })
  const sign = c.face === 'near' ? 1 : -1
  const rotation = c.wall === 'level' ? (c.face === 'near' ? 0 : 180) : c.face === 'near' ? 90 : 270
  // Where a unit's own x = 0 goes for its box to start at `s` along the wall: its own X runs along the wall one way or the other as it is turned.
  const unitAt = (s: number, width: number) => along(rotation === 0 || rotation === 90 ? s : s + width, sign * (t / 2))
  const width = (kind: string, own: number) => (kind === 'arch.fridge' ? 600 : own)
  const neighbourWidth = width(c.neighbour, 600)
  const unitWidth = width(c.kind, c.width)
  const wall = { type: 'wall', id: 'w', a: along(-1000, 0), b: along(8000, 0), thickness: t }
  const neighbour = { type: 'parametric', id: 'n', kind: c.neighbour, props: c.neighbour === 'arch.fridge' ? {} : { width: neighbourWidth }, ...unitAt(NEIGHBOUR_START, neighbourWidth), rotation }
  const props = c.kind === 'arch.fridge' ? {} : { width: unitWidth }
  const nodes = c.how === 'drag' ? [wall, neighbour, { type: 'parametric', id: 'u', kind: c.kind, props, ...unitAt(4000, unitWidth), rotation }] : [wall, neighbour]
  const doc: Document = applyOps(createDocument('Kitchen'), nodes.map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })))
  const reach = TOUCH_REACH / c.zoom
  const step = gridStep(c.zoom)
  // Where its box should start along the wall: the gap after the neighbour's end, or before its start.
  const start = c.side === 'after' ? NEIGHBOUR_START + neighbourWidth + c.gap * reach : NEIGHBOUR_START - unitWidth - c.gap * reach
  let patch: { x: number; y: number; rotation: number } | null
  if (c.how === 'drag') {
    const { moving, others } = alignables(buildScene(doc, 'page_1', registry), doc, registry, new Set(['u']))
    const lo = c.wall === 'level' ? moving!.bounds.minX : moving!.bounds.minY
    // 20 mm off the face, as a hand leaves it.
    const d = c.wall === 'level' ? { x: start - lo, y: 20 * sign } : { x: -20 * sign, y: start - lo }
    patch = moveAgainstWall(doc, 'page_1', registry, doc.nodes.u as NodeOf<'parametric'>, moving!, others, d, MOUNT_REACH / c.zoom, reach, step)?.patch ?? null
  } else {
    // The pointer over the face, 20 mm out, where the middle of the unit would be along the wall.
    const { others } = alignables(buildScene(doc, 'page_1', registry), doc, registry, new Set())
    patch = placeAgainstWall(doc, 'page_1', registry, { kind: c.kind, props }, along(start + unitWidth / 2, sign * (t / 2 + 20)), others, MOUNT_REACH / c.zoom, reach, step)
  }
  if (!patch) throw new Error('not against the wall')
  const placed = applyOps(doc, [c.how === 'drag' ? { op: 'update_node', id: 'u', patch } : { op: 'add_node', node: { parent: 'page_1', type: 'parametric', id: 'u', kind: c.kind, props, ...patch } as never }])
  const unit = buildScene(placed, 'page_1', registry).find((item) => item.id === 'u')!.bounds!
  const [lo, hi] = c.wall === 'level' ? [unit.minX, unit.maxX] : [unit.minY, unit.maxY]
  return c.side === 'after' ? lo - (NEIGHBOUR_START + neighbourWidth) : NEIGHBOUR_START - hi
}

/** The cases that went wrong, each said with how far off its neighbour the unit ended up. */
function wrong(cases: Case[]): string[] {
  return cases.flatMap((c) => {
    const left = gapLeft(c)
    return Math.abs(left) > 0.01 ? [`${JSON.stringify(c)} grid ${gridStep(c.zoom)}: ${Math.round(left * 10) / 10} mm ${left > 0 ? 'short of' : 'into'} its neighbour`] : []
  })
}

const every = (how: Case['how'], kind: string, neighbour: string, widths = WIDTHS): Case[] =>
  (['level', 'upright'] as const).flatMap((wall) =>
    (['near', 'far'] as const).flatMap((face) =>
      THICKNESSES.flatMap((thickness) =>
        widths.flatMap((width) => ZOOMS.flatMap((zoom) => (['before', 'after'] as const).flatMap((side) => GAPS.map((gap) => ({ how, wall, face, thickness, kind, width, neighbour, zoom, side, gap }))))),
      ),
    ),
  )

describe('kitchen units set side by side along a wall', () => {
  it('dragged, end up against their neighbour whenever they come within reach of it, at every zoom, with the grid on', () => {
    const failures = wrong(every('drag', 'arch.baseunit', 'arch.baseunit'))
    expect(failures.slice(0, 10), `${failures.length} cases wrong`).toEqual([])
  }, 60_000)

  it('placed from the library, end up against their neighbour as when dragged', () => {
    const failures = wrong(every('place', 'arch.baseunit', 'arch.baseunit'))
    expect(failures.slice(0, 10), `${failures.length} cases wrong`).toEqual([])
  }, 60_000)

  it('go against a neighbour of another kind or depth: a tall unit, a fridge; wall cabinets against each other', () => {
    const failures = (['drag', 'place'] as const).flatMap((how) => [
      ...wrong(every(how, 'arch.baseunit', 'arch.tallunit', [450, 600])),
      ...wrong(every(how, 'arch.tallunit', 'arch.baseunit', [600])),
      ...wrong(every(how, 'arch.baseunit', 'arch.fridge', [600])),
      ...wrong(every(how, 'arch.wallcabinet', 'arch.wallcabinet', [400, 600])),
    ])
    expect(failures.slice(0, 10), `${failures.length} cases wrong`).toEqual([])
  }, 60_000)
})

/*
 * Units standing off the wall: a few centimetres from it (a pipe behind, a wall out of true) or
 * with no wall at all (an island). One is set beside the other, its hand off along the wall and
 * across it, and is dragged or placed as the editor does it, by the same steps (`select.ts`'s
 * `moveMove`, `place.ts`): it ends against its neighbour and in line with it, its back on the
 * neighbour's back, wherever the wall is.
 */

interface Off {
  how: 'drag' | 'place'
  /** How far the neighbour's back is from the wall's face; null: no wall. */
  behind: number | null
  wall: 'level' | 'upright'
  face: 'near' | 'far'
  zoom: number
  side: 'before' | 'after'
  /** How far short of the neighbour (negative: into it) along the wall, and how far off its line out of the wall, as shares of the reach of touching. */
  gap: number
  off: number
}

/** How far off its neighbour the unit ends, along the wall and across it; both 0 when it is against it and in line. */
function offFrom(c: Off): { along: number; across: number } {
  const t = 200
  const along = (s: number, out: number) => (c.wall === 'level' ? { x: s, y: out } : { x: -out, y: s })
  const sign = c.face === 'near' ? 1 : -1
  const rotation = c.wall === 'level' ? (c.face === 'near' ? 0 : 180) : c.face === 'near' ? 90 : 270
  const width = 600
  // Its own x = 0 for its box to start at `s` along the wall, its back `out` from the face.
  const unitAt = (s: number, out: number) => along(rotation === 0 || rotation === 90 ? s : s + width, sign * (t / 2 + out))
  const behind = c.behind ?? 0
  const nodes: Record<string, unknown>[] = [
    { type: 'parametric', id: 'n', kind: 'arch.baseunit', props: { width }, ...unitAt(NEIGHBOUR_START, behind), rotation },
    ...(c.how === 'drag' ? [{ type: 'parametric', id: 'u', kind: 'arch.baseunit', props: { width }, ...unitAt(4000, behind), rotation }] : []),
    ...(c.behind === null ? [] : [{ type: 'wall', id: 'w', a: along(-1000, 0), b: along(8000, 0), thickness: t }]),
  ]
  const doc: Document = applyOps(createDocument('Kitchen'), nodes.map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })))
  const touch = TOUCH_REACH / c.zoom
  const step = gridStep(c.zoom)
  const start = c.side === 'after' ? NEIGHBOUR_START + width + c.gap * touch : NEIGHBOUR_START - width - c.gap * touch
  const out = behind + c.off * touch
  let patch: { x: number; y: number; rotation?: number }
  if (c.how === 'drag') {
    const u = doc.nodes.u as NodeOf<'parametric'>
    const { moving, others } = alignables(buildScene(doc, 'page_1', registry), doc, registry, new Set(['u']))
    const target = unitAt(start, out)
    const raw = { x: target.x - u.x, y: target.y - u.y }
    const against = moveAgainstWall(doc, 'page_1', registry, u, moving!, others, raw, MOUNT_REACH / c.zoom, touch, step)
    if (against) patch = against.patch
    else {
      const fit = alignMove(moving!, others, raw, ALIGN_REACH / c.zoom, touch)
      const d = { x: fit.x ? fit.d.x : Math.round(raw.x / step) * step, y: fit.y ? fit.d.y : Math.round(raw.y / step) * step }
      patch = { x: u.x + d.x, y: u.y + d.y }
    }
  } else {
    // Near a wall the unit hangs under the pointer by its middle; away from walls, by its own origin.
    const { others } = alignables(buildScene(doc, 'page_1', registry), doc, registry, new Set())
    const node = { kind: 'arch.baseunit', props: { width }, rotation }
    patch =
      placeAgainstWall(doc, 'page_1', registry, node, along(start + width / 2, sign * (t / 2 + out + 300)), others, MOUNT_REACH / c.zoom, touch, step) ??
      { ...placeBeside(registry, node, unitAt(start, out), others, ALIGN_REACH / c.zoom, touch), rotation }
  }
  const placed = applyOps(doc, [c.how === 'drag' ? { op: 'update_node', id: 'u', patch } : { op: 'add_node', node: { parent: 'page_1', type: 'parametric', id: 'u', kind: 'arch.baseunit', props: { width }, ...patch } as never }])
  const scene = buildScene(placed, 'page_1', registry)
  const unit = scene.find((item) => item.id === 'u')!.bounds!
  const next = scene.find((item) => item.id === 'n')!.bounds!
  const [lo, hi, back] = c.wall === 'level' ? [unit.minX, unit.maxX, unit.minY - next.minY] : [unit.minY, unit.maxY, unit.minX - next.minX]
  const [nlo, nhi] = c.wall === 'level' ? [next.minX, next.maxX] : [next.minY, next.maxY]
  return { along: c.side === 'after' ? lo - nhi : nlo - hi, across: back }
}

describe('kitchen units standing off the wall, set side by side', () => {
  it('end against their neighbour and in line with it, a few centimetres off the wall or with none, dragged or placed', () => {
    const cases: Off[] = (['drag', 'place'] as const).flatMap((how) =>
      [20, 50, 100, null].flatMap((behind) =>
        (['level', 'upright'] as const).flatMap((wall) =>
          (['near', 'far'] as const).flatMap((face) =>
            [0.05, 0.15, 0.4, 1, 1.5].flatMap((zoom) =>
              (['before', 'after'] as const).flatMap((side) => [-0.5, 0, 0.5, 0.9].flatMap((gap) => [-0.9, -0.3, 0, 0.3, 0.9].map((off) => ({ how, behind, wall, face, zoom, side, gap, off })))),
            ),
          ),
        ),
      ),
    )
    const failures = cases.flatMap((c) => {
      const { along, across } = offFrom(c)
      return Math.abs(along) > 0.01 || Math.abs(across) > 0.01 ? [`${JSON.stringify(c)} grid ${gridStep(c.zoom)}: ${Math.round(along * 10) / 10} mm along, ${Math.round(across * 10) / 10} mm across`] : []
    })
    expect(failures.slice(0, 10), `${failures.length} of ${cases.length} cases wrong`).toEqual([])
  }, 60_000)
})
