import { count, profiling, span } from './perf'
import { childrenOf, isGroupLike, isLocked, isVisible, leavesOf, onlyHowSeen, rootOf } from './document'
import { footprintsFor } from './derive/footprint'
import { roomAt } from './rooms'
import { wallIndex } from './walls/spatial'
import { applyTransform, boundsContain, boundsContainPoint, boundsOfPoints, boundsTouch, pointInPolygon, unionBounds, type Bounds, type Vec2 } from './geometry'
import { drawnSolid, kindOf, movePatch, nodePrimitives, objectBacking, PAPER_EDGE, PAPER_FILL } from './kinds'
import { mergedOutlines } from './merge'
import { distToPrimitive, insidePrimitive, primitiveBounds, primitiveTouches, printedPrims, shiftedFrom, transformPrimitive, type Primitive } from './primitives'
import type { Op } from './ops'
import type { Registry } from './registry'
import { NODE_TYPES, type Document, type Node, type NodeOf } from './schema'
import { viewLayers } from './modifiers'
import { hostWall } from './walls/openings'
import { viewPlacement, viewsLookingAt } from './elevation'

/** One visible child of the container being shown, ready to paint and hit-test. */
export interface SceneItem {
  id: string
  node: Node
  prims: Primitive[]
  bounds: Bounds | null
  /** Where it can be picked, when that is more than its box: a view's line on the plan, drawn only to work with, is not part of its box but is clicked. */
  reach?: Bounds
  /**
   * The mark of a view on another page that looks at this one (`viewsLookingAt`): clicked, it
   * selects that view; a box drawn round the plan, or Select all, does not take it.
   */
  foreign?: boolean
  locked: boolean
  /**
   * Drawn for an earlier state of the drawing and kept, while a gesture is under way, as what is
   * slow to work out and may wait (a table of quantities, `SETTLED`) is: drawn again as soon as a
   * scene is built outside a gesture (`BuildOptions.settling`).
   */
  stale?: boolean
  /**
   * Outlines where it is picked up although nothing may be drawn there, never painted: the gap a
   * door or window cuts in its wall (`openingArea`), which an opening drawn as nothing but the
   * hole would otherwise leave impossible to click.
   */
  area?: Vec2[][]
}

/**
 * One visible node as an item of the scene. A group is picked up wherever what it holds is, so it
 * takes the gaps of the doors and windows in it, however deeply grouped (their points are the
 * drawing's: a group moves nothing).
 */
function itemOf(node: Node, doc: Document, registry: Registry, prims: Primitive[]): SceneItem {
  const held = node.type === 'group' ? leavesOf(doc, node.id).filter((leaf) => isVisible(doc, leaf)) : [node]
  const area = held.flatMap((leaf) => openingArea(doc, leaf, registry) ?? [])
  // A view's line on the plan, drawn only to work with, and its marker there (`aside`) are not part of its box, which is its drawing: picked by them, the view is not taken by a box drawn round the plan.
  // Nor is a line that goes on past what it marks (`endless`): it is picked all along (`reach`).
  const finite = prims.some((p) => p.endless) ? prims.filter((p) => !p.endless) : prims
  const solid = finite.filter((p) => !p.screen && !p.aside)
  const boxed = solid.length > 0 && solid.length < finite.length ? solid : finite
  const bounds = area.reduce((b, outline) => unionBounds(b, boundsOfPoints(outline)), boundsOf(boxed))
  const reach = boxed !== prims ? unionBounds(bounds, boundsOf(prims)) : null
  return { id: node.id, node, prims, bounds, ...(reach ? { reach } : {}), locked: isLocked(doc, node), ...(area.length > 0 ? { area } : {}) }
}

/** The gap a door or window cuts in the wall it is set in, as world points; none for any other node, or an opening in no wall. */
export function openingArea(doc: Document, node: Node, registry: Registry): [Vec2[]] | null {
  if (node.type !== 'parametric') return null
  const kind = registry.parametric.get(node.kind)
  const span = kind?.opening?.(registry.resolveProps(kind, node.props))
  if (!span) return null
  const host = hostWall(doc, node, registry)
  if (!host) return null
  // An opening sits in the middle of its wall's thickness.
  const half = host.thickness / 2
  const corners = [
    { x: span.from, y: -half },
    { x: span.to, y: -half },
    { x: span.to, y: half },
    { x: span.from, y: half },
  ]
  return [corners.map((p) => applyTransform(p, node))]
}

/** Everything visible in a page or component, bottom to top. */
/**
 * Whether something painted after the item `id` (stacked over it, in the order of the Structure
 * list) hides part of `box`: a filled shape or a picture whose box meets it. What the editor shows
 * over a view, its name and its frame, would otherwise show through what covers it.
 */
export function coveredInScene(scene: SceneItem[], id: string, box: Bounds): boolean {
  const at = scene.findIndex((item) => item.id === id)
  if (at < 0) return false
  for (let i = at + 1; i < scene.length; i++) {
    const item = scene[i]
    if (item.foreign || !item.bounds || !boundsTouch(item.bounds, box)) continue
    // Only what is filled and itself reaches the box: an arrow whose head is far off, or a sheet of
    // paper, painted under everything (`backdrop`), hides nothing there.
    const hides = item.prims.some((p) => {
      if (p.screen || p.backdrop === true) return false
      if (p.kind !== 'image' && !((p.kind === 'ellipse' || (p.kind === 'path' && p.closed)) && p.fill !== undefined && p.fill !== 'none')) return false
      const bounds = primitiveBounds(p)
      return !!bounds && boundsTouch(bounds, box)
    })
    if (hides) return true
  }
  return false
}

export interface BuildOptions {
  /**
   * A gesture is under way (a drag, a value dragged in a field, a text being typed): what is slow
   * to work out and may wait (`SETTLED`) keeps the item it had in `previous`, marked `stale`, while
   * its own node is the same, and is drawn again by the first scene built without it. Exports and
   * everything outside the editor never set it.
   */
  settling?: boolean
  /**
   * For the editor's canvas: what it can paint quicker than it can be worked out is drawn for it to
   * paint (a sun's shade, the shadow of each thing painted as one, `Veil`), marked `screen`.
   * Exports and everything outside the editor never set it, and draw the exact shade.
   */
  live?: boolean
}

export function buildScene(doc: Document, containerId: string, registry: Registry, previous?: { doc: Document; scene: SceneItem[] }, options: BuildOptions = {}): SceneItem[] {
  return span('scene', () => sceneOf(doc, containerId, registry, previous, options.settling ?? false, options.live ?? false))
}

/**
 * What is slow to work out and may wait while a gesture is under way (`BuildOptions.settling`): a
 * table of quantities, which counts the whole drawing again. It is drawn as it was when the gesture
 * began, and again when it ends. (A sun's shade waited too, until the canvas painted it, #66.)
 */
const SETTLED = new Set(['table'])

/**
 * What else in the drawing each type of thing is drawn from, by type: a wall from the walls it
 * meets, a room from the walls and dividers round it and the floor openings over it, a door or anything placed from the wall it is
 * in or against; a sheet from the pages, sheets and components it shows names of; a text from the
 * pages it may name; a link from what it joins; a table of quantities from what it counts; a sun
 * from all that is raised, which casts its shade. Not
 * listed: drawn from itself alone. A view is drawn from all of the plan it looks at (`ANYTHING`).
 */
const WALLS = ['wall', 'divider', 'parametric']
const DRAWN_FROM: Record<string, string[]> = {
  wall: WALLS,
  // A room from the walls round it, and from the floor openings over it, which its area leaves out.
  room: [...WALLS, 'slab'],
  divider: WALLS,
  parametric: WALLS,
  // A slab's floor leaves out the floor openings on its plan; a floor opening draws what stands on
  // the level under it, seen through it.
  slab: ['slab', 'wall', 'parametric', 'instance', 'group', 'component', 'level'],
  paper: ['page', 'paper', 'component'],
  text: ['page'],
  link: ['parametric', 'instance'],
  // What it counts: walls, floors, doors and windows, objects placed, what controls what, the shapes a table of areas lists, and what holds or hides them.
  table: ['wall', 'divider', 'room', 'slab', 'parametric', 'instance', 'group', 'component', 'page', 'paper', 'link', 'rect', 'ellipse', 'polyline'],
  // The shade it casts, of everything raised; neither the other suns nor the viewpoints change it.
  sun: NODE_TYPES.filter((type) => type !== 'sun' && type !== 'camera'),
}
const ANYTHING = new Set(['elevation', 'camera', 'autodimensions', 'planview'])

/**
 * The types drawn from what stands near them, and from nothing farther: kept unless something of a
 * type they are drawn from changed where they stand (`nearChange`), not whenever anything of that
 * type changed anywhere. A wall from the walls it meets and the doors in it, a door from its wall, a
 * room from the walls round it, an object from the wall it stands against.
 */
const BY_PLACE = new Set(['wall', 'room', 'divider', 'parametric'])
/** The types those are drawn from, whose changes are kept with where they happened. */
const PLACED = new Set([...WALLS, 'slab'])
/**
 * How far past where an item is drawn a change still reaches it, in mm: past every distance at
 * which walls join or stop (`NEAR_JOIN`) or count as touching round a room (`GAP`). A door reaches
 * the walls laid against its wall by its footprint (`placedFootprint`).
 */
const REACH = 100

/** What changed between two states of the drawing: the types, and where each changed thing drawn from by place stood and stands. */
interface Changes {
  types: Set<string>
  places: { type: string; root: string | null; box: Bounds | null }[]
  /** How many of what casts shade changed (`CASTING`): walls, dividers, objects placed, rooms. */
  casting: number
  /** How many nodes changed. */
  count: number
}

/** What casts shade, or makes the ceilings that do: counted by `changesOf`, for `MOST_FOLLOWED`. */
const CASTING = new Set(['wall', 'divider', 'parametric', 'instance', 'room'])

/**
 * Whether operations change more of what casts shade than a gesture follows at every step
 * (`MOST_FOLLOWED`): what waits for its end then (a sun's shade, rooms put in by themselves) does.
 */
export function movesMuch(doc: Document, ops: Op[]): boolean {
  const ids = new Set<string>()
  for (const op of ops) {
    const id = op.op === 'update_node' || op.op === 'remove_node' ? op.id : op.op === 'add_node' ? op.node.id : undefined
    const node = id && doc.nodes[id]
    if (node && CASTING.has(node.type)) ids.add(node.id)
    if (ids.size > MOST_FOLLOWED) return true
  }
  return false
}

/**
 * Past this many of what casts shade changed in one step of a gesture, the sun gives up its shade
 * until the gesture ends (its item drawn without it, `stale`), and the editor looks for the rooms
 * the gesture closes only once it ends (`movesMuch`); past this many nodes changed, what moved whole
 * is drawn by moving its drawing (`shiftedItem`), where it meets what did not move, or a hatch laid
 * from the drawing's origin, a little off until the gesture ends: its shade follows a few things moved,
 * at every step, but the whole of a plan moved at once worked out every shadow and every solid
 * again at each step, a fifth of a second on a plan of a thousand objects (the owner's choice).
 */
export const MOST_FOLLOWED = 20

/**
 * The types of the nodes that differ between two states of the drawing, the one before and the
 * one after alike; and, for walls, dividers and objects placed, where they were and are (their
 * footprints, on their pages). A group changed (hidden, put above or below) changes the order and
 * the showing of all it holds, so each thing it holds counts as changed where it stands.
 */
function changesOf(before: Document, after: Document, footprint: (node: Node) => Bounds | null): Changes {
  const types = new Set<string>()
  const places: Changes['places'] = []
  let casting = 0
  let count = 0
  const placed = (doc: Document, node: Node) => {
    if (PLACED.has(node.type)) places.push({ type: node.type, root: rootOf(doc, node.parent)?.id ?? null, box: footprint(node) })
  }
  const changed = (was: Node | undefined, now: Node | undefined) => {
    count++
    if (CASTING.has((now ?? was)!.type)) casting++
    for (const [doc, node] of [[before, was], [after, now]] as const) {
      if (!node) continue
      types.add(node.type)
      if (node.type === 'group') for (const leaf of groupLeaves(doc, node.id)) placed(doc, leaf)
      else placed(doc, node)
    }
  }
  // A page or a level changed only in how the editor shows it (`onlyHowSeen`) changes nothing drawn.
  for (const id of Object.keys(after.nodes)) if (before.nodes[id] !== after.nodes[id] && !onlyHowSeen(before.nodes[id], after.nodes[id])) changed(before.nodes[id], after.nodes[id])
  for (const id of Object.keys(before.nodes)) if (!after.nodes[id]) changed(before.nodes[id], undefined)
  return { types, places: withJoined(after, places, footprint), casting, count }
}

/**
 * How far a node and all it holds moved, whole, between two states of the drawing: the same move
 * for each (what its kind's `move` would make of it, to a micrometre), and the components it places
 * the same; nothing when it is the same in all but being another object (kept then, `stale` as one
 * moved is); null when nothing of it changed, or it changed otherwise.
 */
function translationOf(before: Document, after: Document, id: string): Vec2 | null {
  // Only what changed moved: one left as it was is drawn again by what it is drawn from (`keepsItem`).
  const d = movedBy(before, after, id, 0)
  return d && shiftedWhole(before, after, id, d, 0) ? d : null
}

/** The move of the first node, of `id` and what it holds, that changed: guessed from where it is, then checked by `shiftedWhole`. */
function movedBy(before: Document, after: Document, id: string, depth: number): Vec2 | null {
  const [was, now] = [before.nodes[id] as Record<string, unknown> | undefined, after.nodes[id] as Record<string, unknown> | undefined]
  if (!was || !now || depth > 32) return null
  if (was !== now) {
    const point = (node: Record<string, unknown>): Vec2 | null => {
      if (node.a && typeof node.a === 'object') return node.a as Vec2
      if (typeof node.x === 'number' && typeof node.y === 'number') return { x: node.x, y: node.y }
      if (typeof node.cx === 'number' && typeof node.cy === 'number') return { x: node.cx, y: node.cy }
      if (Array.isArray(node.points) && node.points.length > 0) return node.points[0] as Vec2
      return null
    }
    const [p, q] = [point(was), point(now)]
    if (p && q) return { x: q.x - p.x, y: q.y - p.y }
  }
  for (const child of childrenOf(after, id)) {
    const d = movedBy(before, after, child.id, depth + 1)
    if (d) return d
  }
  return null
}

function shiftedWhole(before: Document, after: Document, id: string, d: Vec2, depth: number): boolean {
  const [was, now] = [before.nodes[id], after.nodes[id]]
  if (!was || !now || was.type !== now.type || depth > 32) return false
  if (was !== now && !nearlyEqual({ ...was, ...movePatch(was, d) }, now)) return false
  if (now.type === 'instance' && before.nodes[now.component] !== after.nodes[now.component]) return false
  const [held, holds] = [childrenOf(before, id), childrenOf(after, id)]
  return held.length === holds.length && holds.every((child, i) => child.id === held[i].id && shiftedWhole(before, after, child.id, d, depth + 1))
}

/** Whether two values are the same, their numbers within a micrometre: a move made from the last step is a sum the move from the start was not. */
function nearlyEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-3
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => nearlyEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

/** An item of the scene moved by `d`, all it draws and is picked by with it, marked `stale`. */
function shiftedItem(item: SceneItem, node: Node, d: Vec2): SceneItem {
  const by = { x: d.x, y: d.y }
  const box = (b: Bounds) => ({ minX: b.minX + d.x, minY: b.minY + d.y, maxX: b.maxX + d.x, maxY: b.maxY + d.y })
  return {
    ...item,
    node,
    prims: item.prims.map((prim) => {
      const moved = transformPrimitive(prim, by)
      shiftedFrom.set(moved, { from: prim, by })
      return moved
    }),
    bounds: item.bounds && box(item.bounds),
    ...(item.reach ? { reach: box(item.reach) } : {}),
    ...(item.area ? { area: item.area.map((ring) => ring.map((p) => ({ x: p.x + d.x, y: p.y + d.y }))) } : {}),
    stale: true,
  }
}

/**
 * Past this many things changed, they count as one change on each page, the box round all of them
 * (`wholeBox`): what lies outside it (another floor drawn beside the one moved) is kept, as it is
 * when fewer change, and looking at each change for each item would cost more than drawing again.
 */
const MOST_PLACES = 200

/**
 * The changes of a page as one: of each type that changed, the box round all of them, grown by the
 * walls that meet it (those are drawn from the outlines of walls in it), as `withJoined` does for
 * each change; anywhere when one of them is (a footprint not known).
 */
function wholeBox(after: Document, places: Changes['places'], footprint: (node: Node) => Bounds | null): Changes['places'] {
  const out: Changes['places'] = []
  for (const root of new Set(places.map((place) => place.root))) {
    const here = places.filter((place) => place.root === root)
    let box: Bounds | null = null
    let anywhere = root === null
    for (const place of here) {
      if (!place.box) anywhere = true
      else box = unionBounds(box, place.box)
    }
    if (!anywhere && box && root && after.nodes[root]) {
      const near = grown(box, REACH)
      for (const wall of wallIndex(after, root).walls) {
        const place = footprint(wall)
        if (place && boundsTouch(place, near)) box = unionBounds(box, place)
      }
    }
    const types = new Set([...here.map((place) => place.type), 'wall'])
    for (const type of types) out.push({ type, root, box: anywhere ? null : box })
  }
  return out
}

/**
 * The changes, and the walls that meet what changed: a wall is drawn from the outlines of the
 * walls it meets, and so is a room, and each of those outlines from the walls that meet it in
 * turn, so a wall joined to a wall that moved has changed for them. Those walls are added as
 * changed where they stand, once each.
 */
function withJoined(after: Document, places: Changes['places'], footprint: (node: Node) => Bounds | null): Changes['places'] {
  if (places.length > MOST_PLACES) return wholeBox(after, places, footprint)
  const joined: Changes['places'] = []
  const added = new Set<string>()
  for (const root of new Set(places.map((place) => place.root))) {
    if (root === null || !after.nodes[root]) continue
    const here = places.filter((place) => place.root === root)
    for (const wall of wallIndex(after, root).walls) {
      if (added.has(wall.id)) continue
      const place = footprint(wall)
      if (place && here.some((change) => change.box === null || boundsTouch(change.box, grown(place, REACH)))) {
        added.add(wall.id)
        joined.push({ type: 'wall', root, box: place })
      }
    }
  }
  return [...places, ...joined]
}

const groupLeaves = (doc: Document, id: string): Node[] => childrenOf(doc, id).flatMap((child) => (child.type === 'group' ? groupLeaves(doc, child.id) : [child]))

/** Whether something of the types `from` changed on `root` within `reach` (null: anywhere). */
function nearChange(changes: Changes, from: string[], root: string | null, reach: () => Bounds | null): boolean {
  const candidates = changes.places.filter((place) => from.includes(place.type) && (place.root === root || place.root === null || root === null))
  if (candidates.length === 0) return false
  const box = reach()
  return box === null || candidates.some((place) => place.box === null || boundsTouch(place.box, box))
}

const grown = (box: Bounds, by: number): Bounds => ({ minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by })

/**
 * Whether the item of `node` in the scene of `before` is still right in `after`: the drawing's
 * settings, layers, styles, materials and the rest as they were; the node, all it holds and the
 * components it places the same objects (the drawing is immutable: what an edit leaves alone is
 * the same object); and nothing they are drawn from changed: of a type drawn from (`DRAWN_FROM`),
 * anywhere, or, for what is drawn from what stands near it (`BY_PLACE`), where it stands (where
 * its item was drawn, `drawn`, and where its own numbers put it).
 */
function keepsItem(before: Document, after: Document, node: Node, changes: Changes, root: string | null, drawn: Bounds | null, footprint: (node: Node) => Bounds | null): boolean {
  if (before.nodes[node.id] !== node) return false
  const seen = new Set<string>()
  const same = (id: string): boolean => {
    if (seen.has(id)) return true
    seen.add(id)
    const now = after.nodes[id]
    if (!now || before.nodes[id] !== now || ANYTHING.has(now.type)) return false
    const from = DRAWN_FROM[now.type]
    if (from && (BY_PLACE.has(now.type) ? nearChange(changes, from, root, () => reachOf(before, now, drawn, footprint)) : from.some((type) => changes.types.has(type)))) return false
    if (now.type === 'instance' && !same(now.component)) return false
    // A tag writes what its object says (`tagValues`), a stair's height being its levels'.
    if (now.type === 'instance' && now.of !== undefined && (before.nodes[now.of] !== after.nodes[now.of] || changes.types.has('level'))) return false
    return childrenOf(after, id).every((child) => same(child.id)) && childrenOf(before, id).length === childrenOf(after, id).length
  }
  return same(node.id)
}

/**
 * Where something drawn from what stands near it stands, for what may change it: where its item
 * was drawn, where its own numbers put it and, for a room, its floor, grown by `REACH`; null
 * (anywhere) for an object whose footprint is not known, and for a room the walls left open, which
 * a wall anywhere may close.
 */
function reachOf(before: Document, node: Node, drawn: Bounds | null, footprint: (node: Node) => Bounds | null): Bounds | null {
  const own = footprint(node)
  if (node.type === 'parametric' && own === null) return null
  // A room's floor is where the walls round it are, which its item may not draw (a floor of no fill).
  const floor = node.type === 'room' ? roomAt(before, node.parent, { x: node.x, y: node.y }) : undefined
  if (floor === null) return null
  const box = unionBounds(unionBounds(drawn, own), floor ? boundsOfPoints(floor.outline) : null)
  return box && grown(box, REACH)
}

/** Whether all but the nodes of two states of the drawing are the same: settings, layers, styles, materials, colours. */
const sameSettings = (before: Document, after: Document) => [...Object.keys(after), ...Object.keys(before)].every((key) => key === 'nodes' || (before as Record<string, unknown>)[key] === (after as Record<string, unknown>)[key])

function sceneOf(doc: Document, containerId: string, registry: Registry, previous: { doc: Document; scene: SceneItem[] } | undefined, settling: boolean, live: boolean): SceneItem[] {
  const ctx = { doc, registry, depth: 0, live }
  // Kept only on the same page or group as it was: locked or hidden since, what it holds is not; how the editor shows it changes nothing (`onlyHowSeen`).
  const was = previous?.doc.nodes[containerId]
  const before = previous && (was === doc.nodes[containerId] || onlyHowSeen(was, doc.nodes[containerId])) && sameSettings(previous.doc, doc) ? new Map(previous.scene.map((item) => [item.id, item])) : undefined
  const footprint = footprintsFor(registry)
  const changes: Changes = before ? changesOf(previous!.doc, doc, footprint) : { types: new Set<string>(), places: [], casting: 0, count: 0 }
  // Much moved at once during a gesture: what moved whole is its drawing moved (`shiftedItem`), drawn again once it ends.
  const much = settling && changes.count > MOST_FOLLOWED
  // Much moved at once during a gesture: the sun draws no shade until it ends.
  const shadeless = settling && changes.casting > MOST_FOLLOWED
  const root = rootOf(doc, containerId)?.id ?? null
  // Each thing measured by its type (`draw wall`, `draw group`…), what it holds within it.
  // Inside a view, what it holds is shown as the view sets its layers.
  const layers = viewLayers(doc.nodes[containerId] ?? {})
  const items = childrenOf(doc, containerId)
    .filter((node) => isVisible(doc, node, layers))
    .map((node) => {
      const kept = before?.get(node.id)
      // A stale item is kept only while the gesture lasts.
      if (kept && (settling || !kept.stale) && keepsItem(previous!.doc, doc, node, changes, root, kept.bounds, footprint)) {
        count('scene: kept as it was')
        return kept
      }
      if (kept && settling && SETTLED.has(node.type) && previous!.doc.nodes[node.id] === node) {
        count('scene: kept while a gesture is under way')
        return kept.stale ? kept : { ...kept, stale: true }
      }
      if (shadeless && node.type === 'sun') return { ...itemOf(node, doc, registry, nodePrimitives(node, { ...ctx, shadeless: true })), stale: true }
      const d = much && kept ? translationOf(previous!.doc, doc, node.id) : null
      if (kept && d) {
        count('scene: moved whole')
        return d.x === 0 && d.y === 0 ? { ...kept, node, stale: true } : shiftedItem(kept, node, d)
      }
      const draw = () => itemOf(node, doc, registry, nodePrimitives(node, ctx))
      return profiling() ? span(`draw ${node.type}`, draw) : draw()
    })
  // The marks of the views shown on other pages that look at this one: on top, to be found.
  const foreign = viewsLookingAt(doc, containerId)
    .filter((node) => isVisible(doc, node))
    .map((node): SceneItem => ({ ...itemOf(node, doc, registry, nodePrimitives(node, { ...ctx, mark: true })), foreign: true }))
  const sheet = templateSheet(doc, containerId)
  // Inside a view, what it draws of the plan, in its coordinates: the ground what is drawn in it is
  // drawn on and snapped to, never picked (`viewBackdrop`).
  const container = doc.nodes[containerId]
  const backdrop = container?.type === 'elevation' ? [viewBackdrop(container, doc, registry)] : []
  return [...(sheet ? [sheet] : []), ...backdrop, ...items, ...foreign]
}

/**
 * What a view draws of the plan, brought into its own coordinates (along its line, up from its floor),
 * where what it holds is drawn: an item of its own id, locked, so that it is seen and snapped to but
 * not picked or moved.
 */
export function viewBackdrop(view: NodeOf<'elevation'>, doc: Document, registry: Registry): SceneItem {
  const { x, y, scale } = viewPlacement(view)
  const back = { x: -x / scale, y: -y / scale, scale: 1 / scale }
  const prims = nodePrimitives(view, { doc, registry, depth: 0, bare: true }).map((p) => transformPrimitive(p, back))
  return { id: `${view.id}:drawing`, node: view, prims, bounds: boundsOf(prims), locked: true }
}

/**
 * A scene as it is printed and exported: what is drawn only to work with in the editor (`screen`:
 * the eye of a viewpoint, the line of an elevation) left out, and an item that drew nothing else
 * with it, so that it neither shows nor counts in the box of what is drawn. With `marks`, the
 * person asked for them (Viewpoints and view lines, in the export window): kept, as on screen.
 */
export function printedScene(scene: SceneItem[], marks = false): SceneItem[] {
  // What draws a line on past what it marks (a construction line) is never printed, marks or not.
  const guide = (item: SceneItem) => item.prims.some((p) => p.endless)
  const dropped = (item: SceneItem) => (p: Primitive) => p.endless || (p.screen && (!marks || guide(item)))
  if (!scene.some((item) => item.prims.some(dropped(item)))) return scene
  return scene.flatMap((item) => {
    const drops = dropped(item)
    const prims = item.prims.some(drops) ? item.prims.filter((p) => !drops(p)) : item.prims
    if (prims === item.prims) return [item]
    return prims.length === 0 ? [] : [{ ...item, prims, bounds: item.area ? item.area.reduce((b, outline) => unionBounds(b, boundsOfPoints(outline)), boundsOf(prims)) : boundsOf(prims) }]
  })
}

/**
 * The scene of a container after an edit that changed nothing but viewpoints in it, made from the
 * scene before (`buildScene` of `before`): a viewpoint's mark is drawn from itself alone, so only
 * those are drawn again, and dragging the view of one, which changes it at every step, does not
 * draw the whole plan again each time. Null when more changed: the scene is then built anew.
 */
export function sceneAfterViewpoints(before: Document, scene: SceneItem[], doc: Document, containerId: string, registry: Registry): SceneItem[] | null {
  // Kept while a gesture was under way: to be built again now, even for the same drawing.
  if (scene.some((item) => item.stale)) return null
  if (before === doc) return scene
  // Everything but the nodes as it was: the layers, the colours, the materials, the settings.
  const keys = new Set([...Object.keys(before), ...Object.keys(doc)])
  for (const key of keys) if (key !== 'nodes' && (before as unknown as Record<string, unknown>)[key] !== (doc as unknown as Record<string, unknown>)[key]) return null
  const ids = Object.keys(doc.nodes)
  if (ids.length !== Object.keys(before.nodes).length) return null
  const changed = new Set<string>()
  for (const id of ids) {
    const [was, now] = [before.nodes[id], doc.nodes[id]]
    if (was === now) continue
    if (was?.type !== 'camera' || now.type !== 'camera' || was.parent !== now.parent || was.parent !== containerId || was.order !== now.order || was.visible !== now.visible || was.layer !== now.layer) return null
    changed.add(id)
  }
  if (changed.size === 0) return scene
  const ctx = { doc, registry, depth: 0 }
  let found = 0
  const out = scene.map((item) => {
    if (!changed.has(item.id)) return item
    found++
    const node = doc.nodes[item.id]
    return itemOf(node, doc, registry, nodePrimitives(node, ctx))
  })
  return found === changed.size ? out : null
}

/**
 * The scene of a component as its placements draw it, to show while it is being edited: what it
 * leaves unfilled is backed with white under all its lines (`objectBacking`), as one item that
 * cannot be picked up, so that what is see-through there is see-through where it is placed. The
 * scene of anything else is shown as it is.
 */
export function placedScene(doc: Document, containerId: string, scene: SceneItem[]): SceneItem[] {
  const container = doc.nodes[containerId]
  if (!container || !drawnSolid(doc, containerId)) return scene
  const prims = objectBacking(scene.flatMap((item) => item.prims))
  return prims.length === 0 ? scene : [{ id: `${containerId}:backing`, node: container, prims, bounds: boundsOf(prims), locked: true }, ...scene]
}

/**
 * What a group of the scene draws, each visible thing in it an item of its own, however deeply
 * it is grouped: for what must see inside groups, as lining a moved thing up with one wall of a
 * plan whose walls were grouped together, which the group's own box does not show.
 */
export function heldItems(doc: Document, groupId: string, registry: Registry): SceneItem[] {
  const ctx = { doc, registry, depth: 0 }
  const walk = (id: string): SceneItem[] =>
    childrenOf(doc, id)
      .filter((node) => isVisible(doc, node))
      .flatMap((node) => {
        if (isGroupLike(node)) return walk(node.id)
        return [itemOf(node, doc, registry, nodePrimitives(node, ctx))]
      })
  return walk(groupId)
}

/**
 * The notes and dimensions of a plan view gone into, each an item of its own where the plan is: they
 * are in its coordinates, and are picked, moved and changed there over it. Shown as the view sets
 * its layers.
 */
export function planViewNotes(doc: Document, viewId: string, registry: Registry): SceneItem[] {
  const view = doc.nodes[viewId]
  if (view?.type !== 'planview') return []
  const layers = viewLayers(view)
  const ctx = { doc, registry, depth: 0, layers }
  return childrenOf(doc, viewId)
    .filter((node) => isVisible(doc, node, layers))
    .map((node) => itemOf(node, doc, registry, nodePrimitives(node, ctx)))
}

/** Each mosaic opened, kept while it and the drawing are the same. */
const openedMosaics = new WeakMap<SceneItem, { nodes: Document['nodes']; items: SceneItem[] }>()

/**
 * A scene as the editor's canvas picks things in it: each mosaic opened, its board (its background,
 * its edge, its empty places) an item, then each of its pieces one of its own, on top. A click then
 * takes a picture of a mosaic as it takes one on the page, and its board takes the mosaic. The same
 * scene when it has no mosaic.
 */
export function openMosaics(doc: Document, scene: SceneItem[], registry: Registry): SceneItem[] {
  if (!scene.some((item) => item.node.type === 'mosaic' && item.id === item.node.id && !item.foreign)) return scene
  return scene.flatMap((item) => {
    if (item.node.type !== 'mosaic' || item.id !== item.node.id || item.foreign) return [item]
    const known = openedMosaics.get(item)
    if (known?.nodes === doc.nodes) return known.items
    const board = itemOf(item.node, doc, registry, nodePrimitives(item.node, { doc, registry, depth: 0, bare: true }))
    const items = [{ ...board, ...(item.stale ? { stale: true } : {}) }, ...heldItems(doc, item.id, registry)]
    openedMosaics.set(item, { nodes: doc.nodes, items })
    return items
  })
}

/**
 * The sheet that what is on every sheet was drawn on, as it is in the hand, in millimetres, its
 * corner at the origin. It lies under that component while it is being edited, to show where
 * things fall on the sheet; it cannot be picked up.
 */
function templateSheet(doc: Document, componentId: string): SceneItem | null {
  const component = doc.nodes[componentId]
  if (component?.type !== 'component' || !component.sheet) return null
  const { width, height } = component.sheet
  const corners = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ]
  const prims: Primitive[] = [{ kind: 'path', points: corners, closed: true, fill: PAPER_FILL, stroke: PAPER_EDGE, backdrop: true }]
  return { id: `${componentId}:sheet`, node: component, prims, bounds: boundsOf(prims), locked: true }
}

export function boundsOf(prims: Primitive[]): Bounds | null {
  return prims.reduce<Bounds | null>((b, p) => unionBounds(b, primitiveBounds(p)), null)
}

export function sceneBounds(scene: SceneItem[]): Bounds | null {
  return scene.reduce<Bounds | null>((b, item) => unionBounds(b, item.bounds), null)
}

/** A component or an object is a thing, not a set of lines: inside one of its closed shapes is on it. So is a mosaic, between its pieces too. */
const isSolid = (item: SceneItem) => item.node.type === 'instance' || item.node.type === 'parametric' || item.node.type === 'mosaic'

/** How far an item is from a point, as a click finds it: 0 on it or inside what it fills. */
function distToItem(item: SceneItem, p: Vec2): number {
  const solid = isSolid(item)
  let best = Infinity
  for (const prim of item.prims) {
    if (solid && insidePrimitive(prim, p)) return 0
    best = Math.min(best, distToPrimitive(prim, p))
    if (best === 0) return 0
  }
  return item.area?.some((outline) => pointInPolygon(p, outline)) ? 0 : best
}

/**
 * The unlocked item within `tolerance` of the point that is nearest it, the topmost of those as
 * near: a wall the pointer is on, not the words of a note a few pixels off, which are drawn over
 * it. What lies under must be nearer by a fifth of the tolerance to win, so that of two things
 * seen in the same place, the one on top is taken.
 */
export function hitTest(scene: SceneItem[], p: Vec2, tolerance: number): SceneItem | null {
  let best: SceneItem | null = null
  let nearest = Infinity
  for (let i = scene.length - 1; i >= 0 && nearest > 0; i--) {
    const item = scene[i]
    const box = item.reach ?? item.bounds
    if (item.locked || !box || !boundsContainPoint(box, p, tolerance)) continue
    const off = distToItem(item, p)
    if (off <= tolerance && (best === null || off < nearest - tolerance / 5)) {
      best = item
      nearest = off
    }
  }
  return best
}

/** Unlocked items lying entirely inside the rectangle. */
export function itemsInside(scene: SceneItem[], rect: Bounds): SceneItem[] {
  return scene.filter((item) => !item.locked && !item.foreign && item.bounds && boundsContain(rect, item.bounds))
}

/**
 * Unlocked items the rectangle touches: what a click somewhere in it would pick up (`hitTest`). It
 * goes by what is drawn, not by the box around it: a long diagonal line is not touched by a
 * rectangle in a corner of its box, nor a sheet by a rectangle on it.
 */
export function itemsTouching(scene: SceneItem[], rect: Bounds): SceneItem[] {
  const corner = { x: rect.minX, y: rect.minY }
  const touches = (prim: Primitive, solid: boolean) => primitiveTouches(prim, rect) || (solid && insidePrimitive(prim, corner))
  return scene.filter(
    (item) =>
      !item.locked &&
      !item.foreign &&
      item.bounds &&
      boundsTouch(rect, item.bounds) &&
      (item.prims.some((prim) => touches(prim, isSolid(item))) || (item.area ?? []).some((points) => touches({ kind: 'path', points, closed: true }, true))),
  )
}

export function snapPointsOf(item: SceneItem): Vec2[] {
  const own = kindOf(item.node).snapPoints?.(item.node)
  if (own) return own
  return item.prims.flatMap((p) => (p.kind === 'path' && !p.texture ? p.points : []))
}

export interface PaintStep {
  prim: Primitive
  stroke: boolean
  fill: boolean
  /** Multiplier on the stroke width. */
  widthScale: number
  /** Screen pixels added to the stroke width after scaling. */
  widthExtra: number
  /** Width in screen pixels of an extra stroke in the fill color, drawn with the fill. 0 for none. */
  seam: number
}

/** Fills that touch edge to edge leave an antialiasing hairline between them; this much overlap hides it. */
const SEAM = 0.8

/**
 * The order in which to paint primitives, given bottom to top. Merged shapes (walls) are painted
 * together: their fills, grown by a seam so that two touching leave no hairline between them, with
 * the patterns laid on them, then the outline of the whole, as plain lines centred on their edges
 * with what lies inside the mass left out (`mergedOutlines`). A pattern is painted after the
 * fills of its own key that follow it, so that walls of one material run on into each other with
 * no seam across their hatch, but before the fill of any shape of another key stacked over it,
 * which hides it as it should. They go where the first of
 * them is in the stacking order: what is stacked under every wall is painted under them, the rest
 * over them. Pictures keep their place
 * in the stacking order like anything else; one stacked under every floor, as a plan to trace is,
 * stays under the floors too.
 */
export function paintOrder(prims: Primitive[], shown?: (index: number) => boolean): PaintStep[] {
  // With `shown` (the canvas: what is in view), steps only for the primitives it keeps, in the order
  // the whole would put them: where the walls go, which pictures are traced, and where a pattern
  // waiting past fills is painted are found from all of them, so what is painted of those kept is
  // what painting all of them paints there. The rest of the ordering cost nothing; making a step for
  // each primitive of a plan, and the outline of all its walls, at each step of a drag, did (#97).
  const isMerged = (p: Primitive) => p.kind === 'path' && !!p.union && !p.backdrop
  const first = prims.findIndex(isMerged)
  const firstFloor = prims.findIndex((p) => p.backdrop === 'floor')
  const traced = (p: Primitive, i: number) => p.kind === 'image' && i < firstFloor
  const plain = (prim: Primitive): PaintStep => ({ prim, stroke: prim.kind !== 'image', fill: prim.kind !== 'image', widthScale: 1, widthExtra: 0, seam: 0 })
  const backdrops: PaintStep[] = []
  const images: PaintStep[] = []
  const floors: PaintStep[] = []
  const under: PaintStep[] = []
  const over: PaintStep[] = []
  const merged: Primitive[] = []
  // The fills of the merged shapes, each pattern (which follows the shape it is laid on) kept back
  // until a fill of another key comes, and painted under it. What waits is always of one key, the
  // last fill's: all of it is painted when a fill of another comes. Filtering it at each fill went
  // through the strokes of every pattern of a key once for each shape of that key, a fifth of a
  // second on a plan of a thousand walls (#97).
  const masses: PaintStep[] = []
  let waiting: Primitive[] = []
  let key: string | undefined
  for (let i = 0; i < prims.length; i++) {
    const p = prims[i]
    const kept = !shown || shown(i)
    if (isMerged(p)) {
      const next = (p as { union: string }).union
      if (next !== key && waiting.length > 0) {
        for (const prim of waiting) masses.push(plain(prim))
        waiting = []
      }
      key = next
      if (kept) {
        masses.push({ prim: p, stroke: false, fill: true, widthScale: 1, widthExtra: 0, seam: SEAM })
        merged.push(p)
      }
    } else if (kept && p.merged && !p.backdrop && key !== undefined) waiting.push(p)
    if (!kept) continue
    // Sheets of paper lie under everything that is drawn on them.
    if (p.backdrop === true) backdrops.push(plain(p))
    else if (p.backdrop === 'floor') floors.push(plain(p))
    else if (traced(p, i)) images.push(plain(p))
    else if (!(p.kind === 'path' && p.union)) {
      if (i < first) under.push(plain(p))
      else if (!p.merged) over.push(plain(p))
    }
  }
  for (const prim of waiting) masses.push(plain(prim))
  return [...backdrops, ...images, ...floors, ...under, ...masses, ...mergedOutlines(merged).map(plain), ...over]
}
