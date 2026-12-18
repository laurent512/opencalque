import { childrenOf, DEFAULT_SLAB_THICKNESS, levelsOn, newId, ordersAt, pageOf, pagesOf } from './document'
import { cloneOps, placeInOps } from './groups'
import { applyOps, type Op } from './ops'
import type { Document, Node, NodeOf } from './schema'
import { heightOf, planWallHeight } from './walls/mount'
import { wallsIn } from './walls/spatial'

/*
 * Levels: the storeys of a building drawn on one page (the `level` node type). A page that has none
 * is one plan, as before; the first level made on it takes what the page holds, and the next stands
 * on it. Each has a height, floor to floor, and its floor is the top of the one under it. The page
 * then holds only its levels, a folder of them: the editor shows its lowest, and the building is seen
 * in a 3D view, which shows every level (`raisedBuilding`), spread apart by its `spread`.
 */

/**
 * How high a plan stands from its floor to the floor above, in mm: a level's own height, else as
 * high as the plan's highest wall, else as high as its walls stand by default (`planWallHeight`).
 */
export function storeyHeight(doc: Document, rootId: string): number {
  const root = doc.nodes[rootId]
  if (root?.type === 'level') return root.height
  const walls = wallsIn(doc, rootId)
  return walls.length > 0 ? Math.max(...walls.map((wall) => heightOf(doc, wall))) : planWallHeight(doc, rootId)
}

/**
 * How thick the slab of a level made beside `like` is: as that one's, else `DEFAULT_SLAB_THICKNESS`,
 * so that a level added has a floor: with none, one saw through it in 3D into the rooms under it,
 * which read as a fault (the owner's choice). Set to 0 after, it has none.
 */
const slabLike = (like?: Node): number => (like?.type === 'level' && like.slab ? like.slab : DEFAULT_SLAB_THICKNESS)

/** The number `label` gives a level named `name`, or undefined for a name of the user's own. */
function numberIn(name: string | undefined, label: (n: number) => string): number | undefined {
  for (const digits of name?.match(/-?\d+/g) ?? []) {
    const n = Number(digits)
    if (Number.isSafeInteger(n) && label(n) === name) return n
  }
  return undefined
}

/**
 * The name of a level put `at` among `levels` (0 under the lowest), and the operations that rename
 * the levels over it to make room. It is numbered from the nearest level under it named by `label`
 * (one more per storey between them, named or not), else from the nearest over it, else by its place;
 * the levels named by `label` over it that now stand above their number go up to their storey, so one
 * put in between keeps the numbers in order. A gap the user left above stops that. Names of the
 * user's own are kept.
 */
function levelNumbering(levels: NodeOf<'level'>[], at: number, label: (n: number) => string): { name: string; ops: Op[] } {
  const numbers = levels.map((level) => numberIn(level.name, label))
  let below = -1
  for (let i = 0; i < at; i++) if (numbers[i] !== undefined) below = i
  let above = -1
  for (let i = levels.length - 1; i >= at; i--) if (numbers[i] !== undefined) above = i
  let n = below >= 0 ? numbers[below]! + (at - below) : above >= 0 ? numbers[above]! - (above - at + 1) : at
  const ops: Op[] = []
  const names = new Map(levels.map((level) => [level.id, level.name]))
  // Each level over it is now one storey higher: those named below their storey go up to it.
  for (let i = at, storey = n + 1; i < levels.length; i++, storey++) {
    const k = numbers[i]
    if (k === undefined) continue
    if (k >= storey) break
    names.set(levels[i].id, label(storey))
    ops.push({ op: 'update_node', id: levels[i].id, patch: { name: label(storey) } })
  }
  // Levels numbered out of order: the first number free from there.
  const taken = new Set(names.values())
  for (let tries = 0; taken.has(label(n)) && tries < 1000; tries++) n += at === 0 ? -1 : 1
  return { name: label(n), ops }
}

/**
 * The operations that add a level over the plan `on` (a page: over its highest level, or a level of
 * one: just over it, the levels above moving up), as high as the plan under it (`storeyHeight`), on
 * a slab as thick (`slabLike`), named `label(n)`, n its storey from the levels around it (`levelNumbering`: those over it that
 * `label` named are renumbered). On a page with no levels yet, what the page holds goes first into a
 * level of its own at floor 0, named `label(0)`, which the new one stands on. With `walls`, the walls
 * of the plan it stands on are copied onto it, where they are, to draw the floor above from. `under`
 * adds it under the lowest level instead (a basement, a crawl space), as high as that one and with
 * its walls, every level over it going up by as much. `id` is the new level's.
 */
export function newLevelOps(doc: Document, on: string, label: (n: number) => string, walls = false, under = false): { ops: Op[]; id: string } {
  const page = pageOf(doc, on)
  if (page?.type !== 'page') throw new Error(`"${on}" is not a page or a level of one`)
  const ops: Op[] = []
  let below = on === page.id ? (levelsOn(doc, page.id).at(-1)?.id ?? page.id) : on
  let now = doc
  if (levelsOn(doc, page.id).length === 0) {
    // What the page holds becomes its ground floor.
    const ground = newId('level')
    const held = childrenOf(doc, page.id).map((node) => node.id)
    const add: Op = { op: 'add_node', node: { type: 'level', id: ground, parent: page.id, name: label(0), height: storeyHeight(doc, page.id), slab: slabLike(), order: ordersAt([], 0, 1)[0] } as never }
    now = applyOps(doc, [add])
    const moved = held.length > 0 ? placeInOps(now, held, ground) : []
    now = applyOps(now, moved)
    ops.push(add, ...moved)
    below = ground
  }
  const id = newId('level')
  const levels = childrenOf(now, page.id)
  if (under) below = levelsOn(now, page.id)[0].id
  const at = under ? 0 : levels.findIndex((node) => node.id === below) + 1
  const stack = levelsOn(now, page.id)
  const numbered = levelNumbering(stack, under ? 0 : stack.findIndex((level) => level.id === below) + 1, label)
  // It stands on a slab as thick as that of the level it is built over (`slabLike`), under rooms as high: a storey like it.
  const like = now.nodes[below]?.type === 'level' ? (now.nodes[below] as NodeOf<'level'>) : undefined
  const alike = { slab: slabLike(like), ...(like?.ceiling !== undefined ? { ceiling: like.ceiling } : {}) }
  ops.push({ op: 'add_node', node: { type: 'level', id, parent: page.id, name: numbered.name, height: storeyHeight(now, below), ...alike, order: ordersAt(levels, at, 1)[0] } as never })
  ops.push(...numbered.ops)
  if (walls) for (const wall of wallsIn(now, below)) ops.push(...cloneOps(now, wall.id, { x: 0, y: 0 }, id).ops)
  return { ops, id }
}

/**
 * The operations that copy a level, with all its plan, just over it, named `name`: the levels above
 * go up by its height. `id` is the copy's.
 */
export function duplicateLevelOps(doc: Document, levelId: string, name: string): { ops: Op[]; id: string } {
  const level = doc.nodes[levelId]
  if (level?.type !== 'level' || level.parent === null) throw new Error(`"${levelId}" is not a level`)
  const levels = childrenOf(doc, level.parent)
  const order = ordersAt(levels, levels.findIndex((node) => node.id === levelId) + 1, 1)[0]
  const { ops, id } = cloneOps(doc, levelId, { x: 0, y: 0 }, level.parent)
  const [first, ...rest] = ops
  if (first?.op !== 'add_node') return { ops, id }
  return { ops: [{ ...first, node: { ...first.node, name, order } as never }, ...rest], id }
}

/**
 * The operations that make `id` storeys of the page `building`, which has levels, put `at` among
 * them (0 under the lowest, their number over the highest), the levels over that place going up. A
 * page without levels becomes one level, named as it was, as high as its plan (`storeyHeight`), on a
 * slab as thick as that of the level under it (`slabLike`),
 * holding what it held where it was; a page of levels brings them all, in their order; either page
 * is then gone. A level of another page moves on its own; one of `building`, to that place among its
 * levels. `ids` are the levels it made or moved.
 */
export function intoLevelsOps(doc: Document, id: string, building: string, at: number): { ops: Op[]; ids: string[] } {
  const levels = levelsOn(doc, building)
  if (doc.nodes[building]?.type !== 'page' || levels.length === 0) throw new Error(`"${building}" is not a page with levels`)
  const node = doc.nodes[id]
  if (!node || id === building) return { ops: [], ids: [] }
  const place = Math.max(0, Math.min(levels.length, Math.round(at)))
  const target = place < levels.length ? { id: levels[place].id, after: false } : { id: levels[levels.length - 1].id, after: true }
  if (node.type === 'level') return { ops: placeInOps(doc, [id], building, target), ids: [id] }
  if (node.type !== 'page') throw new Error(`"${id}" is not a page or a level`)
  const own = levelsOn(doc, id)
  if (own.length > 0) return { ops: [...placeInOps(doc, own.map((level) => level.id), building, target), { op: 'remove_node', id }], ids: own.map((level) => level.id) }
  const level = newId('level')
  const add: Op = {
    op: 'add_node',
    node: { type: 'level', id: level, parent: building, name: node.name, ...(node.icon ? { icon: node.icon } : {}), height: storeyHeight(doc, id), slab: slabLike(levels[Math.max(0, place - 1)]), order: ordersAt(levels, place, 1)[0] } as never,
  }
  const now = applyOps(doc, [add])
  const held = childrenOf(doc, id).map((child) => child.id)
  return { ops: [add, ...(held.length > 0 ? placeInOps(now, held, level) : []), { op: 'remove_node', id }], ids: [level] }
}

/**
 * The operations that take the level `levelId` out of its building as a page of its own, named as
 * it was (else `name`), holding its plan where it was, put among the pages `at` (0 the first). Its
 * height goes with it as the height of the page's walls. The building keeps its other levels. `id`
 * is the new page's.
 */
export function levelToPageOps(doc: Document, levelId: string, at: number, name: string): { ops: Op[]; id: string } {
  const level = doc.nodes[levelId]
  if (level?.type !== 'level') throw new Error(`"${levelId}" is not a level`)
  const pages = pagesOf(doc)
  const id = newId('page')
  const add: Op = {
    op: 'add_node',
    node: { type: 'page', id, name: level.name ?? name, ...(level.icon ? { icon: level.icon } : {}), wallHeight: level.height, order: ordersAt(pages, Math.max(0, Math.min(pages.length, Math.round(at))), 1)[0] } as never,
  }
  const now = applyOps(doc, [add])
  const held = childrenOf(doc, levelId).map((child) => child.id)
  return { ops: [add, ...(held.length > 0 ? placeInOps(now, held, id) : []), { op: 'remove_node', id: levelId }], id }
}

/** The level a page's plan is drawn from by default: its lowest, or none for a page without levels. */
export function groundLevel(doc: Document, pageId: string): NodeOf<'level'> | undefined {
  return levelsOn(doc, pageId)[0]
}

/** The plan to draw of a page by default: its ground floor when it has levels, else the page. */
export const planOfPage = (doc: Document, pageId: string): string => groundLevel(doc, pageId)?.id ?? pageId
