import { componentsOf, layerIn, newId, orderAfter } from './document'
import { add, applyTransform, dist, norm, scale, sub, unionBounds, type Bounds, type Vec2 } from './geometry'
import { primitiveBounds, type Primitive } from './primitives'
import { formatFeetInches } from './imperial'
import type { NodeInput, Op } from './ops'
import type { Registry } from './registry'
import type { Document, DrawingSettings, Node, NodeOf } from './schema'
import { hostWall, openingSpan } from './walls'

/*
 * Tags (ARCHITECTURE, "Tags"). A tag is a placement of a component (`instance`) that says which
 * object it is the tag of (`of`): a door, a window. Its component's texts write that object's
 * {name}, its mark (D01), and {width}, {height} and {sill} (`tagValues`), so that the look of a tag is drawn
 * like any component, and changed there, the default one a box with the mark over the sizes. It
 * stands where it is put, upright, follows its object when that moves (`tagFollowOps`), goes when
 * it is removed (`removeNodes`), and is copied with it (`copyNodes`, `transplantOps`, `clonesOps`).
 */

/** The fields a tag's texts fill in from the object it is the tag of. */
export const TAG_FIELDS = ['name', 'width', 'height', 'sill'] as const
export type TagField = (typeof TAG_FIELDS)[number]

/** A length as a tag writes it: in metres, or in feet and inches for a drawing in feet. */
export function tagLength(mm: number, drawing: DrawingSettings = {}): string {
  return drawing.system === 'imperial' ? formatFeetInches(mm, 2) : (mm / 1000).toFixed(2).replace('.', drawing.decimal ?? '.')
}

/**
 * What the fields of a tag of `node` say: its name (a door's or a window's mark, D01; for one of no
 * name of its own, its kind's, in `language` when given, as it is listed), its width (a door's or a window's opening, else its box's), its
 * height and its sill (a window's height above the floor), in the drawing's way of writing lengths.
 * A field it has nothing for is empty.
 */
export function tagValues(doc: Document, node: Node, registry: Registry, language?: string): Record<TagField, string> {
  const values: Record<TagField, string> = { name: node.name?.trim() ?? '', width: '', height: '', sill: '' }
  if (node.type !== 'parametric') return values
  const kind = registry.parametric.get(node.kind)
  if (!kind) return values
  values.name ||= (language ? registry.translations[language]?.[kind.label] : undefined) ?? kind.label
  let props: Record<string, any>
  try {
    props = registry.resolveProps(kind, node.props)
  } catch {
    return values
  }
  const length = (mm: unknown) => (typeof mm === 'number' && Number.isFinite(mm) && mm > 0 ? tagLength(mm, doc.settings) : '')
  const opening = kind.opening?.(props)
  const box = kind.box?.bounds(props)
  values.width = opening ? length(Math.abs(opening.to - opening.from)) : box ? length(box.right - box.left) : ''
  values.height = length(Number(props.height) || kind.height?.(props))
  if (kind.sill) values.sill = length(Number(props[kind.sill]))
  return values
}

/** What a tag writes: what the object it is the tag of says, in its language; nothing for one whose object is gone. */
export function tagOfValues(doc: Document, tag: NodeOf<'instance'>, registry: Registry): Record<TagField, string> {
  const object = tag.of ? doc.nodes[tag.of] : undefined
  return object ? tagValues(doc, object, registry, tag.language) : { name: '', width: '', height: '', sill: '' }
}

/**
 * The arrow of a tag that has one (`leader`), in the drawing's coordinates: from the edge of what
 * the tag draws (`drawn`, placed) to its object's anchor, the middle of a door's or a window's
 * opening, an arrowhead there as a note's leader has. None when the object is under the tag.
 */
export function tagLeader(doc: Document, tag: NodeOf<'instance'>, drawn: Primitive[], registry: Registry): Primitive[] {
  const object = tag.leader && tag.of ? doc.nodes[tag.of] : undefined
  const to = object && anchorOf(object, registry)
  const box = drawn.map(primitiveBounds).reduce<Bounds | null>((all, one) => (one ? (all ? unionBounds(all, one) : one) : all), null)
  if (!to || !box || (to.x > box.minX && to.x < box.maxX && to.y > box.minY && to.y < box.maxY)) return []
  const centre = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }
  const d = sub(to, centre)
  // Where the way from its middle to the object leaves the box.
  const reach = Math.min(d.x === 0 ? Infinity : (box.maxX - box.minX) / 2 / Math.abs(d.x), d.y === 0 ? Infinity : (box.maxY - box.minY) / 2 / Math.abs(d.y))
  const from = add(centre, scale(d, reach))
  if (dist(from, to) < TAG_TEXT) return []
  const way = norm(sub(to, from))
  const size = TAG_TEXT * 0.8
  const back = sub(to, scale(way, size))
  const wing = scale({ x: -way.y, y: way.x }, size * 0.3)
  return [
    { kind: 'path', points: [from, back] },
    { kind: 'path', closed: true, fill: 'stroke', points: [to, add(back, wing), sub(back, wing)] },
  ]
}

/** How large the tag that ships is drawn, in mm of the drawing: its box, two rows, and its words. */
const TAG_TEXT = 150
const TAG_ROW = TAG_TEXT * 1.6
const TAG_WIDTH = 1200

/**
 * The tag that ships, as nodes of a component of id `id` called `name`, its children after it: a
 * box round its middle (the point it is placed by), the name (the mark) in the upper row, width ×
 * height in the lower. Plain JSON, which a migration can put in a drawing as it is.
 */
export function tagComponentNodes(id: string, name: string, order: string): Record<string, unknown>[] {
  const [half, row] = [TAG_WIDTH / 2, TAG_ROW]
  const word = (key: string, text: string, y: number, order: string) => ({ id: `${id}_${key}`, type: 'text', parent: id, order, x: 0, y: y + TAG_TEXT * 0.35, text, size: TAG_TEXT, align: 'center' })
  return [
    { id, type: 'component', parent: null, order, name },
    { id: `${id}_box`, type: 'rect', parent: id, order: 'a0', x: -half, y: -row, width: TAG_WIDTH, height: 2 * row },
    { id: `${id}_rule`, type: 'line', parent: id, order: 'a1', a: { x: -half, y: 0 }, b: { x: half, y: 0 } },
    word('mark', '{name}', -row / 2, 'a2'),
    word('size', '{width} × {height}', row / 2, 'a3'),
  ]
}

/**
 * Where a new tag of `node` goes: for a door or a window, past its wall on the side it does not open
 * to (its own -Y, or +Y when `flip`ped), a window's outside, over its middle, clear of the wall by
 * as much as the tag is deep that way; for anything else, at its insertion point.
 */
export function tagPlace(doc: Document, node: Node, registry: Registry): Vec2 {
  if (node.type !== 'parametric') return 'x' in node && 'y' in node && typeof node.x === 'number' && typeof node.y === 'number' ? { x: node.x, y: node.y } : { x: 0, y: 0 }
  const span = openingSpan(node, registry)
  if (!span) return { x: node.x, y: node.y }
  const middle = { x: (span[0].x + span[1].x) / 2, y: (span[0].y + span[1].y) / 2 }
  const flip = (node.props as Record<string, unknown>).flip === true
  const away = norm(sub(applyTransform({ x: 0, y: flip ? 1 : -1 }, node), applyTransform({ x: 0, y: 0 }, node)))
  const wall = hostWall(doc, node, registry)?.thickness ?? 200
  const reach = wall / 2 + TAG_TEXT * 0.8 + Math.abs(away.x) * (TAG_WIDTH / 2) + Math.abs(away.y) * TAG_ROW
  return add(middle, scale(away, reach))
}

/** The tags of a drawing, by the object each is the tag of; kept for each state of the drawing. */
const tagIndex = new WeakMap<Document['nodes'], Map<string, NodeOf<'instance'>[]>>()

export function tagsByObject(doc: Document): Map<string, NodeOf<'instance'>[]> {
  let index = tagIndex.get(doc.nodes)
  if (!index) {
    index = new Map()
    for (const node of Object.values(doc.nodes)) {
      if (node.type !== 'instance' || !node.of) continue
      const list = index.get(node.of)
      if (list) list.push(node)
      else index.set(node.of, [node])
    }
    tagIndex.set(doc.nodes, index)
  }
  return index
}

/** The tags of the object `id`. */
export const tagsOf = (doc: Document, id: string): NodeOf<'instance'>[] => tagsByObject(doc).get(id) ?? []

/**
 * Tags for the objects `ids` that have none: placements of the component the latest tag of the
 * drawing is of (a tag drawn in a look of one's own is used again), else of the tag that ships,
 * made then and called `name`, each where `tagPlace` puts it, on `layer`, beside its object, naming
 * an object of no name of its own in `language` (`tagValues`).
 */
export function tagOps(doc: Document, ids: string[], registry: Registry, { name, layer, language }: { name: string; layer?: string; language?: string }): { ops: Op[]; tags: string[] } {
  const objects = ids.map((id) => doc.nodes[id]).filter((node): node is NodeOf<'parametric'> => node?.type === 'parametric' && tagsOf(doc, node.id).length === 0)
  if (objects.length === 0) return { ops: [], tags: [] }
  const ops: Op[] = []
  const latest = [...tagsByObject(doc).values()].flat().find((tag) => doc.nodes[tag.component]?.type === 'component')
  let component = latest?.component
  if (!component) {
    component = newId('tag')
    const roots = [...componentsOf(doc), ...Object.values(doc.nodes).filter((node) => node.type === 'page')].map((node) => node.order)
    for (const node of tagComponentNodes(component, name, orderAfter(roots))) ops.push({ op: 'add_node', node: node as NodeInput })
  }
  const tags = objects.map((object) => {
    const id = newId('tag')
    const at = tagPlace(doc, object, registry)
    const round = (n: number) => Math.round(n * 10) / 10
    const on = layerIn(doc, object.parent, object.layer ?? layer)
    ops.push({ op: 'add_node', node: { type: 'instance', id, parent: object.parent, component, x: round(at.x), y: round(at.y), of: object.id, ...(on ? { layer: on } : {}), ...(language && language !== 'en' ? { language } : {}) } as NodeInput })
    return id
  })
  return { ops, tags }
}

/** The removal of the tags of the objects `ids`. */
export const untagOps = (doc: Document, ids: string[]): Op[] => ids.flatMap((id) => tagsOf(doc, id)).map((tag): Op => ({ op: 'remove_node', id: tag.id }))

/** Where an object is, for its tags to follow: the middle of a door's or a window's opening, else its insertion point. */
function anchorOf(node: Node, registry: Registry): Vec2 | null {
  const span = openingSpan(node, registry)
  if (span) return { x: (span[0].x + span[1].x) / 2, y: (span[0].y + span[1].y) / 2 }
  return 'x' in node && typeof node.x === 'number' && typeof node.y === 'number' ? { x: node.x, y: node.y } : null
}

/**
 * The tags of the objects that moved between `before` and `after` (of the nodes `moved`), moved as
 * far as their object, so that each stays where it was put beside it. A tag the edit moved itself
 * (moved with its object, or dragged) is left where the edit put it.
 */
export function tagFollowOps(before: Document, after: Document, moved: Iterable<string>, registry: Registry): Op[] {
  const index = tagsByObject(before)
  if (index.size === 0) return []
  const ids = new Set(moved)
  const ops: Op[] = []
  for (const id of ids) {
    const tags = index.get(id)
    const [was, now] = [before.nodes[id], after.nodes[id]]
    if (!tags || !was || !now) continue
    const [from, to] = [anchorOf(was, registry), anchorOf(now, registry)]
    if (!from || !to || dist(from, to) < 1e-9) continue
    const d = sub(to, from)
    for (const tag of tags) {
      const current = after.nodes[tag.id]
      if (current?.type !== 'instance' || ids.has(tag.id) || current !== tag) continue
      ops.push({ op: 'update_node', id: tag.id, patch: { x: Math.round((current.x + d.x) * 1000) / 1000, y: Math.round((current.y + d.y) * 1000) / 1000 } })
    }
  }
  return ops
}
