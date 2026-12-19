import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing'
import { host } from './host'
import { pictureOfFill } from './pattern-families'
import { baseUnitOf14 } from './former-kinds'
import { FORMAT, FORMAT_VERSION, type ContainerNode, type Document, type DrawingSettings, type Layer, type Node, type NodeOf, type PlanRoot } from './schema'

export function newId(prefix = 'n'): string {
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'
  const bytes = host.crypto.getRandomValues(new Uint8Array(10))
  return `${prefix}_${Array.from(bytes, (b) => alphabet[b % 36]).join('')}`
}

/** The first page and layer get fixed ids so scripts can target a fresh document without reading it. */
export function createDocument(name = 'Untitled'): Document {
  const order = generateKeyBetween(null, null)
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    id: newId('doc'),
    name,
    unit: 'mm',
    layers: { layer_1: { id: 'layer_1', name: 'Layer 1', order } },
    nodes: { page_1: { id: 'page_1', type: 'page', name: 'Page 1', parent: null, order } },
  }
}

/** How a drawing writes its numbers, what it leaves out filled in: metric, with a decimal point. */
export const settingsOf = (doc: Pick<Document, 'settings'>): Required<Pick<DrawingSettings, 'system' | 'decimal'>> => ({ system: doc.settings?.system ?? 'metric', decimal: doc.settings?.decimal ?? '.' })

export const isContainer = (node: Node): node is ContainerNode => node.type === 'page' || node.type === 'component'

/** What a plan is worked out in (`rootOf`): a page, a component, or a level of a page, whose walls join and close rooms among themselves. */
export const isPlanRoot = (node: Node): node is PlanRoot => isContainer(node) || node.type === 'level'

/** Whether other nodes can have this node as their parent. */
/** What an elevation or a section may hold: what is drawn on it, annotations, in its own coordinates (along its line from its start, up from its floor, in mm). */
export const VIEW_CONTENTS: string[] = ['dimension', 'autodimensions', 'text', 'annotation', 'line', 'polyline', 'rect', 'ellipse']

// A view (an elevation, a section) holds what is drawn on it, in its own coordinates (`VIEW_CONTENTS`); a plan view, its notes, in those of the plan it shows.
export const holdsChildren = (node: Node): boolean => isPlanRoot(node) || node.type === 'group' || node.type === 'elevation' || node.type === 'planview' || node.type === 'mosaic'

/** What a mosaic may hold: pictures and views, which it lays out in its cells. */
export const MOSAIC_PIECES: string[] = ['image', 'camera', 'elevation', 'planview']

/**
 * Whether a node holds things that are drawn, moved and picked up with it as one, each keeping its
 * own place on the drawing: a group, or a mosaic (which sets where what it holds goes). Their
 * contents are leaves of the page (`leavesOf`), and a double-click goes into them.
 */
export const isGroupLike = (node: Node | undefined): boolean => node?.type === 'group' || node?.type === 'mosaic'

const byOrder = <T extends { id: string; order: string }>(a: T, b: T) =>
  a.order < b.order ? -1 : a.order > b.order ? 1 : a.id < b.id ? -1 : 1

// Documents are immutable, so the tree index of a `nodes` map never goes stale.
const indexCache = new WeakMap<Document['nodes'], Map<string | null, Node[]>>()

function treeIndex(doc: Document): Map<string | null, Node[]> {
  let index = indexCache.get(doc.nodes)
  if (!index) {
    index = new Map()
    for (const node of Object.values(doc.nodes)) {
      const list = index.get(node.parent)
      if (list) list.push(node)
      else index.set(node.parent, [node])
    }
    for (const list of index.values()) list.sort(byOrder)
    indexCache.set(doc.nodes, index)
  }
  return index
}

/** Children of a page or component, bottom to top. */
export function childrenOf(doc: Document, parentId: string): Node[] {
  return treeIndex(doc).get(parentId) ?? []
}

const roots = (doc: Document) => treeIndex(doc).get(null) ?? []
export const pagesOf = (doc: Document) => roots(doc).filter((n) => n.type === 'page')
export const componentsOf = (doc: Document) => roots(doc).filter((n) => n.type === 'component')
export const layersOf = (doc: Document): Layer[] => Object.values(doc.layers).sort(byOrder)

/**
 * The plan a node belongs to, through any groups: its level, on a page that has levels, else its
 * page or component. Everything worked out from a plan (walls joining, rooms, openings, what a
 * sheet holds) is worked out within it. `pageOf` goes on to the page.
 */
export function rootOf(doc: Document, id: string | null): PlanRoot | undefined {
  let node = id === null ? undefined : doc.nodes[id]
  // The guard stops a malformed document with a parent loop from hanging the walk.
  for (let hops = 0; node && !isPlanRoot(node) && hops < 1000; hops++) node = node.parent === null ? undefined : doc.nodes[node.parent]
  return node && isPlanRoot(node) ? node : undefined
}

/** The page or component a node ultimately belongs to, through any groups and its level. */
export function pageOf(doc: Document, id: string | null): ContainerNode | undefined {
  let node = id === null ? undefined : doc.nodes[id]
  for (let hops = 0; node && !isContainer(node) && hops < 1000; hops++) node = node.parent === null ? undefined : doc.nodes[node.parent]
  return node && isContainer(node) ? node : undefined
}

/** Whether a view can look at a node's plan (`page` on a view): a page, or a level of one. */
export const isPlan = (node: Node | undefined): boolean => node?.type === 'page' || node?.type === 'level'

/** The levels of a page, from the lowest up: in their order, each standing on the one before. */
export function levelsOn(doc: Document, pageId: string): NodeOf<'level'>[] {
  return childrenOf(doc, pageId).filter((node): node is NodeOf<'level'> => node.type === 'level')
}

/**
 * How high the floor of each level of a page is, in mm, by level id: the lowest at 0, and each next
 * one over the one under it by that one's `height` (to the underside of its slab) and its own `slab`
 * (the owner's choice: a level is stacked from what is measured, its ceiling, the void over it and the
 * slab above, so that a slab never eats into the rooms under it). There is no ground apart from the
 * levels (the owner's choice, after a height above the ground on the lowest, which read as the height
 * of an empty space): a basement, or the crawl space under a raised floor, is a level of its own, and
 * the slab of the lowest is under the ground.
 */
export function levelFloors(doc: Document, pageId: string): Map<string, number> {
  const floors = new Map<string, number>()
  const levels = levelsOn(doc, pageId)
  let at = 0
  for (const [i, level] of levels.entries()) {
    if (i > 0) at += levels[i - 1].height + (level.slab ?? 0)
    floors.set(level.id, at)
  }
  return floors
}

/** The level over `level` on its page, if any. */
export function levelAbove(doc: Document, level: NodeOf<'level'>): NodeOf<'level'> | undefined {
  if (level.parent === null) return undefined
  const levels = levelsOn(doc, level.parent)
  const i = levels.findIndex((one) => one.id === level.id)
  return i >= 0 ? levels[i + 1] : undefined
}

/** From a level's floor to the floor of the level above, in mm: its `height` and the slab above; its `height` alone at the top. */
export function floorToFloor(doc: Document, level: NodeOf<'level'>): number {
  return level.height + (levelAbove(doc, level)?.slab ?? 0)
}

/**
 * How high a stair on the plan of `parent` climbs, in mm, from floor to floor, the slab between them
 * included: 'up' to the floor of the level above, or 'down' to the floor of the level under it. Where
 * there is no such level yet, as high as if there were one like its own. Null on a plan of no level.
 */
export function storeyClimb(doc: Document, parent: string | null, way: 'up' | 'down'): number | null {
  const level = rootOf(doc, parent)
  if (level?.type !== 'level') return null
  if (way === 'down') return (levelBelow(doc, level.id)?.height ?? level.height) + (level.slab ?? 0)
  const above = levelAbove(doc, level)
  return level.height + ((above ?? level).slab ?? 0)
}

/** How thick the slab is, in mm, of the floor a stair on the plan of `parent` comes up to (`storeyClimb`): the level above's, or its own going 'down'. Null where no floor is there. */
export function arrivalSlab(doc: Document, parent: string | null, way: 'up' | 'down'): number | null {
  const level = rootOf(doc, parent)
  if (level?.type !== 'level') return null
  const floor = way === 'down' ? level : levelAbove(doc, level)
  return floor ? (floor.slab ?? 0) : null
}

/**
 * A level's three heights added up, the void over its ceiling, its ceiling height and the slab it
 * stands on: from the underside of its slab to the underside of the slab above, what Properties and
 * the 3D's gauge show as its total (never typed). Floor to floor counts the slab above instead (`floorToFloor`).
 */
export const levelTotal = (level: { height: number; slab?: number }): number => (level.slab ?? 0) + level.height

export const levelCeiling = (level: NodeOf<'level'>): number => Math.min(level.ceiling ?? level.height, level.height)

/** What is over a room: the slab above it, a false ceiling under that slab, or the sky. */
export type CeilingKind = 'slab' | 'lowered' | 'open'

/**
 * What is over `room` (`CeilingKind`): the sky when it is open; else its own choice, `ceiling`
 * 'slab' or a height of its own; else its level's, a false ceiling when the level's ceilings are
 * under its slab, else the slab (and on a plan of no level, the walls' tops).
 */
export function ceilingKind(doc: Document, room: NodeOf<'room'>): CeilingKind {
  if (room.open) return 'open'
  if (room.ceiling === 'slab') return 'slab'
  if (typeof room.ceiling === 'number') return 'lowered'
  const level = rootOf(doc, room.parent)
  return level?.type === 'level' && levelCeiling(level) < level.height ? 'lowered' : 'slab'
}

/** How thick a slab is when neither it nor its level says: 20 cm. */
export const DEFAULT_SLAB_THICKNESS = 200

/** How thick a slab is, in mm: its own `thickness`, else its level's `slab`, else `DEFAULT_SLAB_THICKNESS`. */
export function slabThickness(doc: Document, slab: { thickness?: number; parent: string | null }): number {
  if (slab.thickness !== undefined) return slab.thickness
  const root = rootOf(doc, slab.parent)
  return root?.type === 'level' && root.slab ? root.slab : DEFAULT_SLAB_THICKNESS
}

/** How high the floor of a plan is over the floor of the lowest level of its page, in mm: its level's, or 0. */
export function floorOf(doc: Document, rootId: string | null): number {
  const root = rootOf(doc, rootId)
  return root?.type === 'level' && root.parent !== null ? (levelFloors(doc, root.parent).get(root.id) ?? 0) : 0
}

/**
 * Everything drawn on a plan, as `leavesOf`, and for a page that has levels on every level of it
 * too: what a table of the page counts, the whole building.
 */
export function leavesAcross(doc: Document, id: string): Node[] {
  const levels = doc.nodes[id]?.type === 'page' ? levelsOn(doc, id) : []
  if (levels.length === 0) return leavesOf(doc, id)
  return [...leavesOf(doc, id).filter((node) => node.type !== 'level'), ...levels.flatMap((level) => leavesOf(doc, level.id))]
}

/**
 * The plans a view of the plan `rootId` shows, each with how high its floor stands over the floor
 * of `rootId`, in mm: `rootId` alone, or on a page that has levels the page's own and each level
 * of it that is shown (not hidden, nor hidden in the view by `levels`, from `viewLevels`), spread
 * `gap` mm further apart for each level between it and `rootId` (a 3D view's `spread`).
 */
export function storeysOf(doc: Document, rootId: string, levels?: Readonly<Record<string, boolean>>, gap = 0): { id: string; base: number }[] {
  const page = pageOf(doc, rootId)
  const all = page?.type === 'page' ? levelsOn(doc, page.id) : []
  if (!page || all.length === 0) return [{ id: rootId, base: 0 }]
  const floors = levelFloors(doc, page.id)
  const from = floorOf(doc, rootId)
  // Spread apart (`gap`), each level `gap` further from the one looked from for each level between them.
  const at = Math.max(0, all.findIndex((level) => level.id === rootId))
  const shown = all.filter((level) => level.visible !== false && levels?.[level.id] !== false)
  return [{ id: page.id, base: -from || 0 }, ...shown.map((level) => ({ id: level.id, base: (floors.get(level.id) ?? 0) - from + (all.indexOf(level) - at) * gap }))]
}

/**
 * What a page keeps of how the editor last showed it, which draws and raises nothing: where its
 * 3D's eye was and what it showed (`view3d`), and the levels its plans drew faint (`faint`).
 */
const HOW_SEEN = new Set(['view3d', 'faint'])

/**
 * Whether two versions of a node differ only in how the editor shows it (`HOW_SEEN`): nothing drawn
 * or raised from it changes, and a level shown or left out in the 3D draws nothing again.
 */
export function onlyHowSeen(was: Node | undefined, now: Node | undefined): boolean {
  if (!was || !now || was === now || was.type !== now.type || (now.type !== 'page' && now.type !== 'level')) return false
  const before = was as unknown as Record<string, unknown>
  const after = now as unknown as Record<string, unknown>
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) if (!HOW_SEEN.has(key) && before[key] !== after[key]) return false
  return true
}

/** The level just under a level, on its page: what is drawn faintly under it. */
export function levelBelow(doc: Document, levelId: string): NodeOf<'level'> | undefined {
  const level = doc.nodes[levelId]
  if (level?.type !== 'level' || level.parent === null) return undefined
  const levels = levelsOn(doc, level.parent)
  return levels[levels.findIndex((one) => one.id === levelId) - 1]
}

/**
 * The layer for a node put in `parent`: `layer` on a page, none inside a component, whose content
 * is drawn on the layer of each of its placements.
 */
export function layerIn(doc: Document, parent: string | null, layer: string | undefined): string | undefined {
  return layer === undefined || rootOf(doc, parent)?.type === 'component' ? undefined : layer
}

const leafCache = new WeakMap<Document['nodes'], Map<string, Node[]>>()

/** Everything drawn inside a page or component, with groups (and mosaics) opened up: the groups themselves are left out. */
export function leavesOf(doc: Document, rootId: string): Node[] {
  let cache = leafCache.get(doc.nodes)
  if (!cache) leafCache.set(doc.nodes, (cache = new Map()))
  let leaves = cache.get(rootId)
  if (!leaves) {
    const walk = (id: string): Node[] => childrenOf(doc, id).flatMap((n) => (isGroupLike(n) ? walk(n.id) : [n]))
    cache.set(rootId, (leaves = walk(rootId)))
  }
  return leaves
}

/**
 * Whether a string is an order key that sorts and can be put between others: a key of the
 * fractional-indexing package, such as "a0" or "a1V". Anything else ("top", "1") would sort, but
 * nothing could ever be placed above or below it.
 */
export function isOrderKey(key: string): boolean {
  if (!/^[A-Za-z][0-9A-Za-z]*$/.test(key)) return false
  try {
    generateKeyBetween(key, null)
    return true
  } catch {
    return false
  }
}

/** An order key between two neighbours; null stands for "before the first" or "after the last". */
export const orderBetween = (below: string | null, above: string | null): string => generateKeyBetween(below, above)

/**
 * `count` order keys for nodes put at index `at` among `siblings` (in their order, without those
 * nodes), so that they sort after the one below and before the one above. Siblings may share a
 * key (two people adding at once, a drawing of an older version), and nothing goes between two
 * that do: then the keys keep to the side of the neighbour named by `beside` ('below' by default,
 * just above it; 'above', just under it) and go past the others that share its key.
 */
export function ordersAt(siblings: readonly { order: string }[], at: number, count: number, beside: 'below' | 'above' = 'below'): string[] {
  let below: string | null = siblings[at - 1]?.order ?? null
  let above: string | null = siblings[at]?.order ?? null
  if (below !== null && above !== null && above <= below) {
    const tied = below
    if (beside === 'below') above = siblings.slice(at).find((n) => n.order > tied)?.order ?? null
    else below = siblings.slice(0, at).findLast((n) => n.order < tied)?.order ?? null
  }
  return generateNKeysBetween(below, above, count)
}

/** An order key that sorts after every key in `orders`. */
export function orderAfter(orders: Iterable<string>): string {
  let last: string | null = null
  for (const o of orders) if (last === null || o > last) last = o
  return generateKeyBetween(last, null)
}

/** Whether a node can be one end of a link: something drawn on a page, not a page, a component, a group or another link. */
export function linkable(node: Node | undefined): node is Node {
  return !!node && node.type !== 'page' && node.type !== 'component' && node.type !== 'group' && node.type !== 'link'
}

/** An order key that sorts before every key in `orders`. */
export function orderBefore(orders: Iterable<string>): string {
  let first: string | null = null
  for (const o of orders) if (first === null || o < first) first = o
  return generateKeyBetween(null, first)
}

/**
 * Whether `node` is shown: not hidden itself, nor on a hidden layer. `layers` are how a view sets
 * layers otherwise than the plan (`viewLayers`), by id: a layer it names is shown or hidden there
 * whatever the plan does.
 */
export function isVisible(doc: Document, node: Node, layers?: Readonly<Record<string, boolean>>): boolean {
  if (node.visible === false) return false
  if (node.layer === undefined) return true
  return layers?.[node.layer] ?? doc.layers[node.layer]?.visible !== false
}

export function isLocked(doc: Document, node: Node): boolean {
  return node.locked === true || (node.layer !== undefined && doc.layers[node.layer]?.locked === true)
}

/** Whether component `from` draws component `target`, directly or through nested instances. */
export function componentUses(doc: Document, from: string, target: string, seen = new Set<string>()): boolean {
  if (from === target) return true
  if (seen.has(from)) return false
  seen.add(from)
  for (const node of Object.values(doc.nodes)) {
    if (node.type === 'instance' && rootOf(doc, node.parent)?.id === from && componentUses(doc, node.component, target, seen)) return true
  }
  return false
}

/** Structural problems that the schema alone cannot express. Empty when the document is sound. */
export function checkIntegrity(doc: Document): string[] {
  const problems: string[] = []
  for (const [key, layer] of Object.entries(doc.layers)) {
    if (layer.id !== key) problems.push(`Layer key "${key}" does not match its id "${layer.id}"`)
    if (!isOrderKey(layer.order)) problems.push(`Layer ${key}: "${layer.order}" is not an order key`)
  }
  for (const map of ['colors', 'dimensionStyles', 'materials', 'assets'] as const) {
    for (const [key, entry] of Object.entries(doc[map] ?? {})) if (entry.id !== key) problems.push(`${map} key "${key}" does not match its id "${entry.id}"`)
  }
  if (Object.keys(doc.layers).length === 0) problems.push('Document has no layer')
  if (!Object.values(doc.nodes).some((n) => n.type === 'page')) problems.push('Document has no page')
  for (const [key, node] of Object.entries(doc.nodes)) {
    if (node.id !== key) problems.push(`Node key "${key}" does not match its id "${node.id}"`)
    if (!isOrderKey(node.order)) problems.push(`Node ${key}: "${node.order}" is not an order key`)
    if (node.layer !== undefined && !doc.layers[node.layer]) problems.push(`Node ${key}: unknown layer "${node.layer}"`)
    if ((node.type === 'wall' || node.type === 'parametric') && node.material !== undefined && !doc.materials?.[node.material]) problems.push(`Node ${key}: unknown material "${node.material}"`)
    if (node.type === 'dimension' && node.dimensionStyle !== undefined && !doc.dimensionStyles?.[node.dimensionStyle]) problems.push(`Node ${key}: unknown dimension style "${node.dimensionStyle}"`)
    if (node.type === 'room' && node.material !== undefined && !doc.materials?.[node.material]) problems.push(`Node ${key}: unknown material "${node.material}"`)
    if (isContainer(node)) {
      if (node.parent !== null) problems.push(`Node ${key}: a ${node.type} cannot have a parent`)
      continue
    }
    const parent = node.parent === null ? undefined : doc.nodes[node.parent]
    if (!parent || !holdsChildren(parent)) problems.push(`Node ${key}: parent must be an existing page, component or group`)
    else if (!rootOf(doc, node.parent)) problems.push(`Node ${key}: is not inside any page or component`)
    if (node.layer !== undefined && rootOf(doc, node.parent)?.type === 'component') problems.push(`Node ${key}: is inside a component and has a layer`)
    if (node.type === 'instance' && node.style !== undefined) problems.push(`Node ${key}: an instance has a style`)
    if (node.type === 'image' && !doc.assets?.[node.asset]) problems.push(`Node ${key}: unknown asset "${node.asset}"`)
    if (node.type === 'camera' && node.picture !== undefined && !doc.assets?.[node.picture]) problems.push(`Node ${key}: unknown asset "${node.picture}"`)
    if ((node.type === 'elevation' || node.type === 'camera') && node.page !== undefined && !isPlan(doc.nodes[node.page])) problems.push(`Node ${key}: looks at "${node.page}", which is not a page or a level`)
    if (node.type === 'level' && parent && parent.type !== 'page') problems.push(`Node ${key}: a level inside a ${parent.type}, not on a page`)
    if (node.type === 'link' && (node.from === node.to || !linkable(doc.nodes[node.from]) || !linkable(doc.nodes[node.to]))) problems.push(`Node ${key}: a link that does not join two objects ("${node.from}", "${node.to}")`)
    if (node.type === 'instance' && node.of !== undefined && (node.of === node.id || !linkable(doc.nodes[node.of]))) problems.push(`Node ${key}: a tag of no object of the drawing ("${node.of}")`)
    if (node.type === 'instance') {
      const component = doc.nodes[node.component]
      if (component?.type !== 'component') problems.push(`Node ${key}: unknown component "${node.component}"`)
      else if (rootOf(doc, node.parent)?.type === 'component' && componentUses(doc, node.component, rootOf(doc, node.parent)!.id)) {
        problems.push(`Node ${key}: a component contains itself`)
      }
    }
  }
  return problems
}

/** The document without its embedded files: everything a reader of the drawing needs, at a fraction of the size. */
export function withoutAssets(doc: Document): Document {
  const { assets: _, ...rest } = doc
  return rest
}

/**
 * Whether a desk draws its office chair as format 4 read it: unless told it has none, it drew one
 * pulled up to it. A drawing of format 5 holding such a desk is written as 5, so that an older
 * version refuses it rather than drawing a chair that is not there (`serializeDocument`).
 */
export const deskDrewChair = (node: { type?: unknown; kind?: unknown; props?: unknown }): boolean =>
  node.type === 'parametric' && node.kind === 'arch.desk' && !(typeof node.props === 'object' && node.props !== null && (node.props as Record<string, unknown>).chair === false)

/**
 * What only format 18 (2.23) reads: a slab, or the heights a level is stacked by (a slab under it,
 * which raises the levels over it, a ceiling) or a room's own ceiling. Read by 2.22, the levels
 * would stand too low.
 */
const heightsOf18 = (n: Node): boolean =>
  n.type === 'slab' || (n.type === 'level' && ((n.slab ?? 0) > 0 || n.ceiling !== undefined)) || (n.type === 'room' && n.ceiling !== undefined)

/** What only format 19 reads: a floor opening (a slab's `hole`), which an older version would draw as a slab. */
const holeOf19 = (n: Node): boolean => n.type === 'slab' && n.hole === true

/** Assets no image (nor the kept picture of a viewpoint) refers to any more are left out, so deleting a picture shrinks the file. */
export function serializeDocument(doc: Document): string {
  // The pictures patterns are made of, in the style of what is drawn and in materials.
  const pictured = [...Object.values(doc.nodes).map((n) => n.style?.pattern), ...Object.values(doc.materials ?? {}).map((material) => material.pattern)].flatMap((pattern) => {
    const picture = pictureOfFill(pattern)
    return picture ? [picture.asset] : []
  })
  const used = new Set([...Object.values(doc.nodes).flatMap((n) => (n.type === 'image' ? [n.asset] : n.type === 'camera' && n.picture ? [n.picture] : [])), ...pictured])
  const assets = Object.fromEntries(Object.entries(doc.assets ?? {}).filter(([id]) => used.has(id)))
  const { assets: _, ...rest } = doc
  // A drawing says the oldest version that knows all it holds, so that older versions of the app
  // still open it: 19 with a floor opening (2.26), 18 with a slab, or a level stacked by its slab or ceiling, or a room of its own ceiling (2.23), 17 with a level (2.21), 16 with a plan view (2.19), 15 with a mosaic or a cropped picture (2.18), 14 with a base unit holding a sink, a hob, a dishwasher or nothing under its worktop (2.13), 13 with a dimension written as DIN 1356-1 has it (2.12), 12 with a sun's shade shorter than a quarter of the real sun's (2.10), 11 with a tag (an instance of an object, 2.9), 10 with a material of id "default", which an older one would give the walls of none (2.5), 9 with a pattern of a picture (2.5), which an older one would drop on saving, 8 with a sun (2.4), 7 with a spline pulled by its points (2.3), 6 with a viewpoint or an elevation (2.2; from 1.9 to 2.1 an elevation was the
  // view of a line of its own, which they would misread), 5 with a desk that an older version would
  // draw with an office chair (1.12), 4 with a link (1.10), else 2 (1.2).
  const nodes = Object.values(doc.nodes)
  const din = nodes.some((n) => (n.type === 'dimension' || n.type === 'radialDimension' || n.type === 'angleDimension' || n.type === 'autodimensions') && n.unit === 'din') || Object.values(doc.dimensionStyles ?? {}).some((style) => style.unit === 'din')
  const needed = nodes.some(holeOf19) ? 19 : nodes.some(heightsOf18) ? 18 : nodes.some((n) => n.type === 'level') ? 17 : nodes.some((n) => n.type === 'planview') ? 16 : nodes.some((n) => n.type === 'mosaic' || (n.type === 'image' && n.crop !== undefined)) ? 15 : nodes.some(baseUnitOf14) ? 14 : din ? 13 : nodes.some((n) => n.type === 'sun' && n.reach !== undefined && n.reach < 0.25) ? 12 : nodes.some((n) => (n.type === 'instance' && n.of !== undefined) || n.type === 'radialDimension' || n.type === 'angleDimension' || n.type === 'construction') ? 11 : doc.materials?.default ? 10 : pictured.length > 0 ? 9 : nodes.some((n) => n.type === 'sun') ? 8 : nodes.some((n) => n.type === 'polyline' && n.smooth === 'spline') ? 7 : nodes.some((n) => n.type === 'camera' || n.type === 'elevation') ? 6 : nodes.some(deskDrewChair) ? 5 : nodes.some((n) => n.type === 'link') ? 4 : 2
  const version = Math.min(doc.version, needed)
  return JSON.stringify(used.size > 0 ? { ...rest, version, assets } : { ...rest, version }, null, 2) + '\n'
}

/** Whether a page, a component or a group (which say what shows and which wall is over which) was added, taken away or changed between two drawings. */
export function holdersChanged(before: Document['nodes'], after: Document['nodes']): boolean {
  if (before === after) return false
  for (const id in after) if (before[id] !== after[id] && holdsChildren(after[id])) return true
  for (const id in before) if (!(id in after) && holdsChildren(before[id])) return true
  return false
}
