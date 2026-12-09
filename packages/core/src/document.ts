import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing'
import { host } from './host'
import { pictureOfFill } from './pattern-families'
import { baseUnitOf14 } from './former-kinds'
import { FORMAT, FORMAT_VERSION, type ContainerNode, type Document, type DrawingSettings, type Layer, type Node } from './schema'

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

/** Whether other nodes can have this node as their parent. */
/** What an elevation or a section may hold: what is drawn on it, annotations, in its own coordinates (along its line from its start, up from its floor, in mm). */
export const VIEW_CONTENTS: string[] = ['dimension', 'autodimensions', 'text', 'annotation', 'line', 'polyline', 'rect', 'ellipse']

// A view (an elevation, a section) holds what is drawn on it, in its own coordinates (`VIEW_CONTENTS`); a plan view, its notes, in those of the plan it shows.
export const holdsChildren = (node: Node): boolean => isContainer(node) || node.type === 'group' || node.type === 'elevation' || node.type === 'planview' || node.type === 'mosaic'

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

/** The page or component a node ultimately belongs to, through any groups. */
export function rootOf(doc: Document, id: string | null): ContainerNode | undefined {
  let node = id === null ? undefined : doc.nodes[id]
  // The guard stops a malformed document with a parent loop from hanging the walk.
  for (let hops = 0; node && !isContainer(node) && hops < 1000; hops++) node = node.parent === null ? undefined : doc.nodes[node.parent]
  return node && isContainer(node) ? node : undefined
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
    if ((node.type === 'elevation' || node.type === 'camera') && node.page !== undefined && doc.nodes[node.page]?.type !== 'page') problems.push(`Node ${key}: looks at "${node.page}", which is not a page`)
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
  // still open it: 16 with a plan view (2.19), 15 with a mosaic or a cropped picture (2.18), 14 with a base unit holding a sink, a hob, a dishwasher or nothing under its worktop (2.13), 13 with a dimension written as DIN 1356-1 has it (2.12), 12 with a sun's shade shorter than a quarter of the real sun's (2.10), 11 with a tag (an instance of an object, 2.9), 10 with a material of id "default", which an older one would give the walls of none (2.5), 9 with a pattern of a picture (2.5), which an older one would drop on saving, 8 with a sun (2.4), 7 with a spline pulled by its points (2.3), 6 with a viewpoint or an elevation (2.2; from 1.9 to 2.1 an elevation was the
  // view of a line of its own, which they would misread), 5 with a desk that an older version would
  // draw with an office chair (1.12), 4 with a link (1.10), else 2 (1.2).
  const nodes = Object.values(doc.nodes)
  const din = nodes.some((n) => (n.type === 'dimension' || n.type === 'radialDimension' || n.type === 'angleDimension' || n.type === 'autodimensions') && n.unit === 'din') || Object.values(doc.dimensionStyles ?? {}).some((style) => style.unit === 'din')
  const needed = nodes.some((n) => n.type === 'planview') ? 16 : nodes.some((n) => n.type === 'mosaic' || (n.type === 'image' && n.crop !== undefined)) ? 15 : nodes.some(baseUnitOf14) ? 14 : din ? 13 : nodes.some((n) => n.type === 'sun' && n.reach !== undefined && n.reach < 0.25) ? 12 : nodes.some((n) => (n.type === 'instance' && n.of !== undefined) || n.type === 'radialDimension' || n.type === 'angleDimension' || n.type === 'construction') ? 11 : doc.materials?.default ? 10 : pictured.length > 0 ? 9 : nodes.some((n) => n.type === 'sun') ? 8 : nodes.some((n) => n.type === 'polyline' && n.smooth === 'spline') ? 7 : nodes.some((n) => n.type === 'camera' || n.type === 'elevation') ? 6 : nodes.some(deskDrewChair) ? 5 : nodes.some((n) => n.type === 'link') ? 4 : 2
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
