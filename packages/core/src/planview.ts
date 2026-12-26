import { childrenOf, isPlan, isVisible, rootOf } from './document'
import { boundsTouch, type Bounds, type Vec2 } from './geometry'
import { viewFadedLayers, viewLayers } from './modifiers'
import { fadedPrimitive, primitiveBounds, transformPrimitive, type Primitive } from './primitives'
import type { Document, Node, NodeOf } from './schema'

/*
 * A plan view (ARCHITECTURE §10, "Views: one way to work in them", step 3): a rectangle of a plan
 * (`area`, in mm on the plan it looks at) drawn elsewhere, its top left corner at (x, y), `scale`
 * times as large, with the layers it sets otherwise (`viewLayers`). It is worked out from the plan
 * each time it is drawn, as the other views are: a change of the plan is a change of every view of
 * it. It holds its own notes and dimensions, in the coordinates of the plan, so that they stay on
 * what they point at, drawn in it only. Gone into, the plan itself is edited, framed on its area,
 * and its notes over it, where the tools that annotate draw new ones.
 */

export type PlanView = NodeOf<'planview'>

/** What a plan view leaves out of the plan it shows: the views, sheets and boards placed on it, which are not the plan. */
const LEFT_OUT = new Set(['planview', 'elevation', 'camera', 'paper', 'mosaic'])

/** How much larger than the plan a plan view is drawn (`scale`), within what is sensible. */
export const planViewScale = (view: Pick<PlanView, 'scale'>): number => Math.min(20, Math.max(0.05, view.scale ?? 1))

/** The page a plan view looks at: the one it says (`page`) while the drawing has it, else the page it is on. */
export function planLookedAt(doc: Document, view: Pick<PlanView, 'page' | 'parent'>): string | null {
  if (view.page && isPlan(doc.nodes[view.page])) return view.page
  return rootOf(doc, view.parent)?.id ?? null
}

/** Where a plan view puts a point of the plan it shows: from its area's corner, at (x, y), `scale` times as far. */
export const planViewTransform = (view: PlanView) => {
  const s = planViewScale(view)
  return { x: view.x - view.area.x * s, y: view.y - view.area.y * s, scale: s }
}

/** The rectangle a plan view is drawn in on its page: its area where it puts it. */
export function planViewFrame(view: PlanView): Vec2[] {
  const s = planViewScale(view)
  const [w, h] = [view.area.width * s, view.area.height * s]
  return [
    { x: view.x, y: view.y },
    { x: view.x + w, y: view.y },
    { x: view.x + w, y: view.y + h },
    { x: view.x, y: view.y + h },
  ]
}

/** The rectangle of the plan a plan view shows, on that plan. */
export function planViewArea(view: Pick<PlanView, 'area'>): Vec2[] {
  const { x, y, width, height } = view.area
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ]
}

/** The least a plan view shows of its plan, in mm each way: its sides dragged no closer. */
export const SMALLEST_PLAN_AREA = 100

/**
 * The handles of a plan view, on the plan it looks at: the corners of its area (0 to 3, from the top
 * left, clockwise) and the middles of its sides (4 to 7: top, right, bottom, left), which make it
 * larger or smaller; then its top left corner again (8), which moves the whole area, taken by its
 * outline rather than by a point (the canvas draws and finds only the first eight).
 */
export function planViewHandles(view: Pick<PlanView, 'area'>): Vec2[] {
  const [nw, ne, se, sw] = planViewArea(view)
  const mid = (p: Vec2, q: Vec2) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
  return [nw, ne, se, sw, mid(nw, ne), mid(ne, se), mid(se, sw), mid(sw, nw), nw]
}

/**
 * A handle of a plan view dragged to `p` (`planViewHandles`). A corner or a side makes its area
 * larger or smaller, never under `SMALLEST_PLAN_AREA`, and the view moves by as much where it is
 * drawn when its left or top side moves, so that what it still shows stays where it was on the
 * sheet. The whole area moved (8) shows another part of the plan in the same frame.
 */
export function movePlanViewHandle(view: PlanView, index: number, p: Vec2): Partial<PlanView> {
  const a = { ...view.area }
  if (index === 8) return { area: { ...a, x: p.x, y: p.y } }
  const right = a.x + a.width
  const bottom = a.y + a.height
  const west = index === 0 || index === 3 || index === 7
  const east = index === 1 || index === 2 || index === 5
  const north = index === 0 || index === 1 || index === 4
  const south = index === 2 || index === 3 || index === 6
  if (west) a.x = Math.min(p.x, right - SMALLEST_PLAN_AREA)
  if (west) a.width = right - a.x
  if (east) a.width = Math.max(SMALLEST_PLAN_AREA, p.x - a.x)
  if (north) a.y = Math.min(p.y, bottom - SMALLEST_PLAN_AREA)
  if (north) a.height = bottom - a.y
  if (south) a.height = Math.max(SMALLEST_PLAN_AREA, p.y - a.y)
  const s = planViewScale(view)
  return { area: a, x: view.x + (a.x - view.area.x) * s, y: view.y + (a.y - view.area.y) * s }
}

/** How far past its frame a plan view's walls are cut, in mm of the page: their cut edge out of sight, past the frame they are clipped to. */
const CUT_MARGIN = 20

/** How the frame of a plan view and the outline of its area are drawn: on screen only, to find and place them. */
export const PLAN_VIEW_GUIDE = '#9aa3b2'

/** The outline of a plan view's area on the plan it looks at, on screen only: where it is shown from. */
export function planViewMark(view: PlanView): Primitive[] {
  return [{ kind: 'path', points: planViewArea(view), closed: true, fill: 'none', stroke: PLAN_VIEW_GUIDE, strokeWidth: 0.5, dash: [6, 4], own: true, screen: true }]
}

/**
 * What a plan view draws: what the plan draws inside its area, but the views, sheets and boards on
 * it, cut to the area and put where the view is drawn, and the edge of its frame on screen only.
 * `draw` draws one node of the plan (`nodePrimitives`, given the view's layers in its context).
 * Walls are merged among themselves only (their `union` keys made the view's own), so that the
 * plan's walls elsewhere on the page are not joined to them.
 */
export function planViewPrimitives(view: PlanView, doc: Document, draw: (node: Node, layers: Readonly<Record<string, boolean>> | undefined) => Primitive[]): Primitive[] {
  const frame = planViewFrame(view)
  // Filled with nothing to see, so that a click anywhere in it takes the view, as on a picture.
  const edge: Primitive = { kind: 'path', points: frame, closed: true, fill: '#ffffff00', stroke: PLAN_VIEW_GUIDE, strokeWidth: 0.5, own: true, screen: true }
  const page = planLookedAt(doc, view)
  if (!page) return [edge]
  const layers = viewLayers(view)
  const faded = viewFadedLayers(view)
  const area: Bounds = { minX: view.area.x, minY: view.area.y, maxX: view.area.x + view.area.width, maxY: view.area.y + view.area.height }
  const placing = planViewTransform(view)
  // A little larger than the frame, so that where a wall is cut shows no line inside it.
  const framed: Bounds = { minX: frame[0].x - CUT_MARGIN, minY: frame[0].y - CUT_MARGIN, maxX: frame[2].x + CUT_MARGIN, maxY: frame[2].y + CUT_MARGIN }
  const out: Primitive[] = []
  for (const child of childrenOf(doc, page)) {
    if (child.id === view.id || LEFT_OUT.has(child.type) || !isVisible(doc, child, layers)) continue
    const fading = child.layer !== undefined && faded.has(child.layer)
    for (const drawn of draw(child, layers)) {
      const prim = fading ? fadedPrimitive(drawn, FADED_LAYER) : drawn
      // What is drawn on screen only (a view's line, a guide) is not the plan's to show.
      if (prim.screen) continue
      const box = primitiveBounds(prim)
      if (!box || !boundsTouch(box, area)) continue
      const placed = transformPrimitive(prim, placing)
      if (placed.kind === 'path' && placed.union !== undefined) {
        // A wall is cut to the frame, not only clipped where it is painted: the outline of the walls
        // is worked out from the shapes of every wall of the page, and one reaching out of the frame
        // took away the line of a wall of the plan it lay over.
        const union = `${view.id}:${placed.union}`
        const cut = placed.closed ? [cutToBox(placed.points, framed)] : runsInBox(placed.points, framed)
        for (const points of cut) if (points.length >= (placed.closed ? 3 : 2)) out.push({ ...placed, points, union, clip: [...(placed.clip ?? []), frame] })
        continue
      }
      out.push({ ...placed, clip: [...(placed.clip ?? []), frame] } as Primitive)
    }
  }
  // Its own notes and dimensions, in the plan's coordinates, over what it shows: not cut to its frame,
  // as a dimension or a note's words often lie beside it.
  for (const child of childrenOf(doc, view.id)) {
    if (!isVisible(doc, child, layers)) continue
    for (const prim of draw(child, layers)) out.push(transformPrimitive(prim, placing))
  }
  return [...out, edge]
}

/** How much of its ink a layer faded in a plan view keeps: light grey, read under what is shown whole. */
export const FADED_LAYER = 0.3


/** A closed shape cut to a box (Sutherland and Hodgman): the part of it inside, closed along the box's sides. */
export function cutToBox(points: Vec2[], box: Bounds): Vec2[] {
  const sides: [(p: Vec2) => boolean, (a: Vec2, b: Vec2) => Vec2][] = [
    [(p) => p.x >= box.minX, (a, b) => at(a, b, (box.minX - a.x) / (b.x - a.x))],
    [(p) => p.x <= box.maxX, (a, b) => at(a, b, (box.maxX - a.x) / (b.x - a.x))],
    [(p) => p.y >= box.minY, (a, b) => at(a, b, (box.minY - a.y) / (b.y - a.y))],
    [(p) => p.y <= box.maxY, (a, b) => at(a, b, (box.maxY - a.y) / (b.y - a.y))],
  ]
  let shape = points
  for (const [inside, cross] of sides) {
    if (shape.length === 0) break
    const next: Vec2[] = []
    for (let i = 0; i < shape.length; i++) {
      const [a, b] = [shape[(i + shape.length - 1) % shape.length], shape[i]]
      if (inside(b)) {
        if (!inside(a)) next.push(cross(a, b))
        next.push(b)
      } else if (inside(a)) next.push(cross(a, b))
    }
    shape = next
  }
  return shape
}

/** The runs of an open line inside a box: each stretch of it from where it comes in to where it goes out. */
export function runsInBox(points: Vec2[], box: Bounds): Vec2[][] {
  const runs: Vec2[][] = []
  let run: Vec2[] = []
  for (let i = 0; i + 1 < points.length; i++) {
    const piece = segmentInBox(points[i], points[i + 1], box)
    if (!piece) {
      if (run.length > 1) runs.push(run)
      run = []
      continue
    }
    const last = run[run.length - 1]
    if (!last || Math.hypot(last.x - piece[0].x, last.y - piece[0].y) > 1e-9) {
      if (run.length > 1) runs.push(run)
      run = [piece[0]]
    }
    run.push(piece[1])
  }
  if (run.length > 1) runs.push(run)
  return runs
}

const at = (a: Vec2, b: Vec2, k: number): Vec2 => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k })

/** The part of a segment inside a box (Liang and Barsky), or null when none is. */
function segmentInBox(a: Vec2, b: Vec2, box: Bounds): [Vec2, Vec2] | null {
  const d = { x: b.x - a.x, y: b.y - a.y }
  let [t0, t1] = [0, 1]
  const edges: [number, number][] = [
    [-d.x, a.x - box.minX],
    [d.x, box.maxX - a.x],
    [-d.y, a.y - box.minY],
    [d.y, box.maxY - a.y],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const r = q / p
    if (p < 0) t0 = Math.max(t0, r)
    else t1 = Math.min(t1, r)
    if (t0 > t1) return null
  }
  return [at(a, b, t0), at(a, b, t1)]
}
