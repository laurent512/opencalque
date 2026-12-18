import { generateKeyBetween } from 'fractional-indexing'
import { LAYER_COLOR } from './colors'
import { deskDrewChair, isOrderKey, newId } from './document'
import { withCurrentKind } from './former-kinds'
import { applyTransform, norm, sub as minus } from './geometry'
import { tagComponentNodes } from './tags'
import { DEFAULT_MATERIAL } from './schema'

/** A drawing, or a part of one, as JSON read from a file: nothing about it is known yet. */
type Raw = Record<string, unknown>

const isPlain = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

/** How deep components placed in one another, or groups in one another, are followed: more than any drawing has, few enough to stop a malformed one. */
const MAX_DEPTH = 32

/** Styled placements taken out, at most: each makes at most one copy of a component, so a drawing that asks for more is malformed. */
const MAX_STYLED = 100_000

/**
 * Inside a component, the kinds of node that draw lines in their layer's colour where they give
 * none themselves, and that a stroke in their style colours the same way: a wall (its wall type
 * taken out first, what it gave being the wall's own by then), a room (the colour of its name), and
 * a dimension whose dimension style gives no stroke. A parametric object is left to follow the
 * layer of its placement: a stroke in its style would also colour the lines it draws in a colour
 * of their own.
 */
const STROKED = new Set(['line', 'polyline', 'rect', 'ellipse', 'text', 'annotation', 'divider', 'wall', 'room'])

/** Whether a dimension's style gives it a stroke, which a stroke of its own would override. */
const styledStroke = (doc: Raw, node: Raw): boolean => {
  const styles = isPlain(doc.dimensionStyles) ? doc.dimensionStyles : {}
  const found = typeof node.dimensionStyle === 'string' ? styles[node.dimensionStyle] : undefined
  return isPlain(found) && isPlain(found.style) && found.style.stroke !== undefined
}

/** `value` with every "var(--layer)" in it replaced by `color`, however deeply it is held. */
function withLayerColor(value: unknown, color: string): unknown {
  if (value === LAYER_COLOR) return color
  if (Array.isArray(value)) return value.map((item) => withLayerColor(item, color))
  if (isPlain(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withLayerColor(item, color)]))
  return value
}

/**
 * Version 1 to 2: what a component holds is on no layer, each placement giving its own, and a
 * placement of a component (an instance) has no style. Both are taken out, the drawing looking as
 * it did:
 * - An instance with a style is made a placement of a copy of its component, named after it with
 *   a number, whose contents carry that style as the instance laid it over them.
 * - Something inside a component that was on a layer is hidden, or locked, if its layer was. The
 *   layer's colour, which it was drawn in where it gave none itself, becomes its own, unless every
 *   placement of the component is on that same layer and so still gives it. One placed inside
 *   another component cannot be given a colour that way, and takes that of the outer placement.
 */
function toVersion2(doc: Raw): Raw {
  if (!isPlain(doc.nodes)) return doc
  const nodes: Raw = { ...doc.nodes }
  const layers = isPlain(doc.layers) ? doc.layers : {}
  const get = (id: unknown): Raw | undefined => (typeof id === 'string' && isPlain(nodes[id]) ? nodes[id] : undefined)

  // What each node holds, kept up to date as copies are added.
  const kids = new Map<string, string[]>()
  const put = (node: Raw) => {
    const id = node.id as string
    const known = id in nodes
    nodes[id] = node
    if (!known && typeof node.parent === 'string') kids.set(node.parent, [...(kids.get(node.parent) ?? []), id])
  }
  for (const [id, node] of Object.entries(nodes)) {
    if (isPlain(node) && typeof node.parent === 'string') kids.set(node.parent, [...(kids.get(node.parent) ?? []), id])
  }
  const fresh = (prefix: string) => {
    let id = newId(prefix)
    while (id in nodes) id = newId(prefix)
    return id
  }
  const rootOf = (node: Raw): Raw | undefined => {
    let at: Raw | undefined = node
    for (let hops = 0; at && typeof at.parent === 'string' && hops < 1000; hops++) at = get(at.parent)
    return at && (at.parent === null || at.parent === undefined) ? at : undefined
  }

  // Copies of components go after every page and component, each after the last.
  let last: string | null = null
  for (const node of Object.values(nodes)) {
    if (isPlain(node) && (node.parent === null || node.parent === undefined) && typeof node.order === 'string' && isOrderKey(node.order) && (last === null || node.order > last)) last = node.order
  }
  // Each copy is named after the component it comes from, with the first number free: a copy of a
  // copy counts on from the first one's name.
  const names = new Set(Object.values(nodes).flatMap((node) => (isPlain(node) && node.type === 'component' && typeof node.name === 'string' ? [node.name] : [])))
  const bases = new Map<string, string>()
  const numbered = (base: string) => {
    let n = 2
    while (names.has(`${base} ${n}`)) n++
    names.add(`${base} ${n}`)
    return `${base} ${n}`
  }

  // A copy of a component whose contents carry `style` over their own, one per component and style.
  const copies = new Map<string, string>()
  const copyOf = (componentId: unknown, style: Raw, depth: number): string | undefined => {
    const component = get(componentId)
    if (component?.type !== 'component' || depth > MAX_DEPTH) return undefined
    const key = `${String(componentId)}\n${JSON.stringify(style)}`
    const known = copies.get(key)
    if (known) return known
    const id = fresh('component')
    copies.set(key, id)
    const base = bases.get(componentId as string) ?? (typeof component.name === 'string' && component.name.trim() ? component.name.trim() : 'Component')
    bases.set(id, base)
    // A copy made here comes from nowhere else: a library would take it for its own component.
    const { meta, ...rest } = component
    const { source: _, ...kept } = isPlain(meta) ? meta : {}
    last = generateKeyBetween(last, null)
    put({ ...rest, id, name: numbered(base), order: last, ...(Object.keys(kept).length > 0 ? { meta: kept } : {}) })
    copyContents(componentId as string, id, style, depth, 0)
    return id
  }
  // What is directly in the component takes the style, as the instance laid it over each of them;
  // what is in a group inside it is copied as it is, the group taking the style.
  const copyContents = (from: string, to: string, style: Raw | undefined, depth: number, nesting: number) => {
    if (nesting > MAX_DEPTH) return
    for (const childId of kids.get(from) ?? []) {
      const child = get(childId)
      if (!child) continue
      const id = fresh(child.type === 'group' ? 'group' : 'n')
      const copy: Raw = { ...child, id, parent: to }
      if (style) {
        const own = isPlain(child.style) ? child.style : {}
        if (child.type === 'instance') {
          delete copy.style
          const inner = copyOf(child.component, { ...own, ...style }, depth + 1)
          if (inner) copy.component = inner
        } else copy.style = { ...own, ...style }
      }
      put(copy)
      if (child.type === 'group') copyContents(childId, id, undefined, depth, nesting + 1)
    }
  }

  // Styled placements, until there are none: a copy can bring along a styled placement held in a group.
  let budget = MAX_STYLED
  for (let found = true; found && budget > 0; ) {
    found = false
    for (const id of Object.keys(nodes)) {
      const node = get(id)
      if (node?.type !== 'instance' || node.style === undefined || budget-- <= 0) continue
      const { style, ...rest } = node
      const copy = isPlain(style) && Object.keys(style).length > 0 ? copyOf(node.component, style, 0) : undefined
      put(copy ? { ...rest, component: copy } : rest)
      found = true
    }
  }

  // The layers each component is placed on.
  const placedOn = new Map<string, Set<unknown>>()
  for (const node of Object.values(nodes)) {
    if (!isPlain(node) || node.type !== 'instance' || typeof node.component !== 'string') continue
    placedOn.set(node.component, new Set([...(placedOn.get(node.component) ?? []), node.layer]))
  }
  for (const id of Object.keys(nodes)) {
    const node = get(id)
    if (!node || node.layer === undefined || typeof node.parent !== 'string') continue
    const root = rootOf(node)
    if (root?.type !== 'component') continue
    const found = typeof node.layer === 'string' ? layers[node.layer] : undefined
    const layer: Raw = isPlain(found) ? found : {}
    const { layer: _, ...next } = node
    if (layer.visible === false) next.visible = false
    if (layer.locked === true) next.locked = true
    const color = typeof layer.color === 'string' ? layer.color : undefined
    // What every sheet draws has no placement to give it a colour.
    const same = root.sheet === undefined && [...(placedOn.get(root.id as string) ?? [])].every((on) => on === node.layer)
    if (color === undefined || same) {
      put(next)
      continue
    }
    const own = withLayerColor(next, color) as Raw
    const style = isPlain(own.style) ? own.style : {}
    const stroked = STROKED.has(node.type as string) || (node.type === 'dimension' && !styledStroke(doc, node))
    put(stroked && style.stroke === undefined ? { ...own, style: { ...style, stroke: color } } : own)
  }
  return { ...doc, nodes }
}

/** What a wall type could give its walls of their outline, under the same names as in a style. */
const TYPE_OUTLINE = ['stroke', 'strokeWidth', 'dash'] as const

/**
 * Version 1 to 2, too: wall types are taken out, a wall carrying what it is made of itself. Each
 * type that walls were of becomes a material of the drawing, of the same name, with its fill and
 * pattern: its walls are made of it, look as they did and are counted under its name. Each wall is
 * given as its own the rest of what its type gave it: its thickness (unless it kept its own), and
 * its height and its outline where it had none, so that it measures as it did. A wall that already
 * names a material (written by a development build) keeps it. The layers of a type, which were
 * drawn as lines inside its walls, go: a wall is of one material, and one of several is drawn as
 * several walls. So do types no wall was of.
 */
export function withoutWallTypes(doc: Raw): Raw {
  const { wallTypes, ...rest } = doc
  if (!isPlain(doc.nodes)) return rest
  const types = isPlain(wallTypes) ? wallTypes : {}
  const materials: Raw = isPlain(doc.materials) ? { ...doc.materials } : {}
  // The material each type became, made when a wall of it is first met.
  const made = new Map<string, string>()
  const materialOf = (typeId: string, type: Raw): string => {
    const known = made.get(typeId)
    if (known) return known
    let id = typeId
    for (let n = 2; id in materials || id === DEFAULT_MATERIAL; n++) id = `${typeId}_${n}`
    materials[id] = {
      id,
      name: typeof type.name === 'string' && type.name.trim() ? type.name : 'Wall type',
      ...(typeof type.fill === 'string' ? { fill: type.fill } : {}),
      ...(isPlain(type.pattern) ? { pattern: type.pattern } : {}),
    }
    made.set(typeId, id)
    return id
  }
  const nodes: Raw = {}
  for (const [id, node] of Object.entries(doc.nodes)) {
    if (!isPlain(node) || node.type !== 'wall' || !('wallType' in node || 'overrides' in node)) {
      nodes[id] = node
      continue
    }
    const { wallType, overrides, ...wall } = node
    const type = typeof wallType === 'string' && isPlain(types[wallType]) ? types[wallType] : undefined
    nodes[id] = wall
    if (!type) continue
    const kept = Array.isArray(overrides) && overrides.includes('thickness')
    if (!kept && typeof type.thickness === 'number' && type.thickness > 0) wall.thickness = type.thickness
    if (wall.height === undefined && typeof type.height === 'number') wall.height = type.height
    if (wall.material === undefined) wall.material = materialOf(wallType as string, type)
    const style = isPlain(wall.style) ? wall.style : {}
    const look = Object.fromEntries(TYPE_OUTLINE.filter((key) => type[key] !== undefined && style[key] === undefined).map((key) => [key, type[key]]))
    if (Object.keys(look).length > 0) wall.style = { ...look, ...style }
  }
  return { ...rest, ...(Object.keys(materials).length > 0 ? { materials } : {}), nodes }
}

/**
 * Whether a drawing still carries wall types: one of version 2 saved by a development build of
 * OpenCalque 1.2, before they were taken out, which `readDocument` puts right with `withoutWallTypes`.
 */
export function carriesWallTypes(doc: Raw): boolean {
  if ('wallTypes' in doc) return true
  return isPlain(doc.nodes) && Object.values(doc.nodes).some((node) => isPlain(node) && node.type === 'wall' && ('wallType' in node || 'overrides' in node))
}

/**
 * Whether a drawing holds views as a development build of OpenCalque 1.9 saved them (version 3),
 * saying whether they show the walls in the way (`obstructions`) where they now say whether they
 * show walls (`walls`). `readDocument` puts them right with `withViewLines`. (Those views carried
 * their own line, as views do again from version 6: that part of them needs nothing.)
 */
export function carriesOwnLines(doc: Raw): boolean {
  return isPlain(doc.nodes) && Object.values(doc.nodes).some((node) => isPlain(node) && node.type === 'elevation' && 'obstructions' in node)
}

/** Each view that says `obstructions` says it as `walls`. */
export function withViewLines(doc: Raw): Raw {
  if (!isPlain(doc.nodes)) return doc
  const nodes: Raw = { ...doc.nodes }
  for (const [key, found] of Object.entries(doc.nodes)) {
    if (!isPlain(found) || found.type !== 'elevation' || !('obstructions' in found)) continue
    const { obstructions, ...rest } = found
    nodes[key] = { ...rest, ...('walls' in found || obstructions === undefined ? {} : { walls: obstructions }) }
  }
  return { ...doc, nodes }
}

/** Whether a drawing still has lines its views were drawn from (`viewline`, versions 3 to 5, and development builds of 6), which `withLinesInViews` puts in the views. */
export function carriesViewLines(doc: Raw): boolean {
  return isPlain(doc.nodes) && Object.values(doc.nodes).some((node) => isPlain(node) && node.type === 'viewline')
}

/** The dashes and dots a view line was drawn with, in screen pixels: what a line with no view keeps. */
const VIEW_LINE_DASH = [14, 4, 2, 4]

/**
 * Version 5 to 6: a view holds its line (ARCHITECTURE §10, "Views"). Each view (`elevation`) is
 * given its line's ends and depth, and, when it is drawn on another page or component than its line,
 * the page its line was on (`page`), which is what it looks at; it no longer names a line. A line
 * with several views gives each its own copy. A line with no view becomes a plain line of dashes and
 * dots where it was (a `polyline`, with its name, layer and the rest of what it had), so that nothing
 * that was drawn disappears; its arrows go. A view whose line was missing drew nothing, and goes.
 */
export function withLinesInViews(doc: Raw): Raw {
  if (!isPlain(doc.nodes)) return doc
  const nodes: Raw = { ...doc.nodes }
  const rootOf = (id: unknown): unknown => {
    let at = id
    for (let depth = 0; depth < 64; depth++) {
      const node = typeof at === 'string' ? nodes[at] : undefined
      if (!isPlain(node)) return at
      if (node.parent === null || node.parent === undefined) return at
      at = node.parent
    }
    return at
  }
  const seen = new Set<string>()
  for (const [key, view] of Object.entries(doc.nodes)) {
    if (!isPlain(view) || view.type !== 'elevation' || !('line' in view)) continue
    const { line: lineId, ...rest } = view
    const line = typeof lineId === 'string' ? doc.nodes[lineId] : undefined
    if (!isPlain(line) || line.type !== 'viewline') {
      delete nodes[key]
      continue
    }
    seen.add(lineId as string)
    const page = rootOf(line.parent)
    const elsewhere = page !== rootOf(view.parent)
    const { dimensions, ...kept } = rest
    nodes[key] = { ...kept, a: line.a, b: line.b, ...(line.depth === undefined ? {} : { depth: line.depth }), ...(elsewhere && typeof page === 'string' ? { page } : {}) }
    // The dimensions it drew by itself, unless it said not to, are what it holds now.
    if (dimensions !== false) {
      let id = `${key}_dimensions`
      while (id in nodes) id = `${id}_`
      nodes[id] = { id, type: 'autodimensions', parent: key, order: 'a0', ...('layer' in view ? { layer: view.layer } : {}) }
    }
  }
  for (const [key, line] of Object.entries(doc.nodes)) {
    if (!isPlain(line) || line.type !== 'viewline') continue
    if (seen.has(key)) {
      delete nodes[key]
      continue
    }
    const { a, b, depth: _, type: __, style, ...rest } = line
    nodes[key] = { ...rest, type: 'polyline', points: [a, b], style: { ...(isPlain(style) ? style : {}), dash: VIEW_LINE_DASH } }
  }
  return { ...doc, nodes }
}

/** The office chair of the built-in extension, part of its desk until format 5. */
const OFFICE_CHAIR = 'arch.officechair'

const length = (value: unknown, fallback: number, least: number) => Math.max(least, typeof value === 'number' && Number.isFinite(value) ? value : fallback)

/**
 * Version 4 to 5: the desk of the built-in extension no longer draws an office chair, which is an
 * object of its own (`arch.officechair`). Each desk that drew one is given that chair where it drew
 * it, pulled up to the middle of its front, turned to face it, on its layer and just above it; the
 * desk is told it has none (`chair: false`), which 1.11 and earlier read the same way.
 */
function withOfficeChairs(doc: Raw): Raw {
  if (!isPlain(doc.nodes) || !Object.values(doc.nodes).some((node) => isPlain(node) && deskDrewChair(node))) return doc
  const nodes: Raw = { ...doc.nodes }
  // The orders of each parent's children, for the chair to go just above its desk.
  const orders = new Map<unknown, string[]>()
  for (const node of Object.values(nodes)) {
    if (isPlain(node) && typeof node.order === 'string' && isOrderKey(node.order)) orders.set(node.parent, [...(orders.get(node.parent) ?? []), node.order])
  }
  for (const [key, desk] of Object.entries(doc.nodes)) {
    if (!isPlain(desk) || !deskDrewChair(desk)) continue
    const props = isPlain(desk.props) ? desk.props : {}
    nodes[key] = { ...desk, props: { ...props, chair: false } }
    const place = { x: typeof desk.x === 'number' ? desk.x : 0, y: typeof desk.y === 'number' ? desk.y : 0, rotation: typeof desk.rotation === 'number' ? desk.rotation : 0, flipX: desk.flipX === true }
    // Where the desk drew it, in its own terms: its middle, 20 mm in front of it, turned round.
    const at = applyTransform({ x: length(props.width, 1400, 600) / 2 + 330, y: length(props.depth, 700, 400) + 750 }, place)
    let order: string | undefined
    if (typeof desk.order === 'string' && isOrderKey(desk.order)) {
      const above = (orders.get(desk.parent) ?? []).filter((other) => other > (desk.order as string)).sort()[0] ?? null
      order = generateKeyBetween(desk.order, above)
      orders.set(desk.parent, [...(orders.get(desk.parent) ?? []), order])
    }
    let id = `${typeof desk.id === 'string' ? desk.id : key}_chair`
    while (id in nodes) id = `${id}_`
    nodes[id] = {
      id,
      type: 'parametric',
      parent: desk.parent,
      ...(order ? { order } : {}),
      ...('layer' in desk ? { layer: desk.layer } : {}),
      ...(desk.visible === false ? { visible: false } : {}),
      ...(desk.locked === true ? { locked: true } : {}),
      kind: OFFICE_CHAIR,
      props: {},
      x: at.x,
      y: at.y,
      rotation: (((place.rotation + 180) % 360) + 360) % 360,
      ...(place.flipX ? { flipX: true } : {}),
    }
  }
  return { ...doc, nodes }
}

/**
 * The steps that bring a drawing from one version of the format to the next, as plain JSON: the
 * one at index 0 turns version 1 into version 2, and so on.
 */
// Wall types go first: what one gave a wall inside a component is then the wall's own, and the
// colour of the wall's layer can be given to it as to any other line.
/**
 * Until version 10, a wall of no material, or of one the drawing did not have, was drawn in the
 * material of id "default" when the drawing had one (a look given to every wall of none). From 10
 * such a wall is not specified, drawn in white: the walls that took that look are given it.
 */
function withDefaultMaterialGiven(doc: Raw): Raw {
  const materials = doc.materials as Record<string, unknown> | undefined
  if (!materials || !materials.default || typeof doc.nodes !== 'object' || doc.nodes === null) return doc
  const nodes = Object.fromEntries(
    Object.entries(doc.nodes as Record<string, Record<string, unknown>>).map(([id, node]) =>
      node && node.type === 'wall' && !(typeof node.material === 'string' && materials[node.material]) ? [id, { ...node, material: 'default' }] : [id, node],
    ),
  )
  return { ...doc, nodes }
}

/** How wide and deep the tag that ships is, in mm, and how far from a wall's middle 2.8 drew one: for placing the tags of version 10 where they were drawn. */
const TAG = { wide: 1200, deep: 480, off: 100 + 120 }

/**
 * Version 10 to 11: in 2.8, a door or a window with `tag` drew its tag itself, beside it. From 11 a
 * tag is an object of its own, a placement of a component that writes the mark and the sizes of the
 * object it is the tag of (`of`): each such door or window is given one, where its tag was drawn
 * (past its wall on the side it does not open to, over its middle, as far as 2.8 put it with its
 * wall taken as 200 mm, which the file does not say), of a component made once, "Tag", the box that
 * ships, on its layer and just above it; `tag` is taken off it. The mark of a door or a window
 * (`mark`, 2.8) is its name from 11, which a tag writes: it becomes its name, in place of one it
 * had, as the mark is what the plan showed of it.
 */
function withTagsPlaced(doc: Raw): Raw {
  if (!isPlain(doc.nodes)) return doc
  const source: Raw = Object.values(doc.nodes).some((node) => isPlain(node) && node.type === 'parametric' && 'mark' in node)
    ? Object.fromEntries(
        Object.entries(doc.nodes).map(([key, node]) => {
          if (!isPlain(node) || node.type !== 'parametric' || !('mark' in node)) return [key, node]
          const { mark, ...rest } = node
          return [key, typeof mark === 'string' && mark.trim() !== '' ? { ...rest, name: mark } : rest]
        }),
      )
    : doc.nodes
  if (source !== doc.nodes) doc = { ...doc, nodes: source }
  const tagged = Object.entries(source).filter(([, node]) => isPlain(node) && node.type === 'parametric' && node.tag === true)
  // A `tag` of false, or on anything else, said nothing that is drawn: it goes too.
  const loose = Object.entries(source).filter(([, node]) => isPlain(node) && 'tag' in node && !(node.type === 'parametric' && node.tag === true))
  if (tagged.length === 0 && loose.length === 0) return doc
  const nodes: Raw = { ...source }
  for (const [key, node] of loose) {
    const { tag: _, ...rest } = node as Raw
    nodes[key] = rest
  }
  if (tagged.length === 0) return { ...doc, nodes }
  let component = 'tag'
  while (component in nodes) component = `${component}_`
  const roots = Object.values(nodes).flatMap((node) => (isPlain(node) && node.parent === null && typeof node.order === 'string' && isOrderKey(node.order) ? [node.order] : []))
  const last = roots.sort().at(-1) ?? null
  for (const part of tagComponentNodes(component, 'Tag', generateKeyBetween(last, null))) nodes[part.id as string] = part
  const orders = new Map<unknown, string[]>()
  for (const node of Object.values(nodes)) {
    if (isPlain(node) && typeof node.order === 'string' && isOrderKey(node.order)) orders.set(node.parent, [...(orders.get(node.parent) ?? []), node.order])
  }
  for (const [key, object] of tagged) {
    const { tag: _, ...rest } = object as Raw
    nodes[key] = rest
    const props = isPlain(rest.props) ? rest.props : {}
    const place = { x: typeof rest.x === 'number' ? rest.x : 0, y: typeof rest.y === 'number' ? rest.y : 0, rotation: typeof rest.rotation === 'number' ? rest.rotation : 0, flipX: rest.flipX === true }
    const width = length(props.width, rest.kind === 'arch.window' ? 1200 : 900, 1)
    const out = props.flip === true ? 1 : -1
    const away = norm(minus(applyTransform({ x: 0, y: out }, place), applyTransform({ x: 0, y: 0 }, place)))
    const middle = applyTransform({ x: width / 2, y: 0 }, place)
    const reach = TAG.off + (Math.abs(away.x) * TAG.wide) / 2 + (Math.abs(away.y) * TAG.deep) / 2
    let order: string | undefined
    if (typeof rest.order === 'string' && isOrderKey(rest.order)) {
      const above = (orders.get(rest.parent) ?? []).filter((other) => other > (rest.order as string)).sort()[0] ?? null
      order = generateKeyBetween(rest.order, above)
      orders.set(rest.parent, [...(orders.get(rest.parent) ?? []), order])
    }
    let id = `${typeof rest.id === 'string' ? rest.id : key}_tag`
    while (id in nodes) id = `${id}_`
    const round = (n: number) => Math.round(n * 10) / 10
    nodes[id] = {
      id,
      type: 'instance',
      parent: rest.parent,
      ...(order ? { order } : {}),
      ...('layer' in rest ? { layer: rest.layer } : {}),
      ...(rest.visible === false ? { visible: false } : {}),
      component,
      x: round(middle.x + away.x * reach),
      y: round(middle.y + away.y * reach),
      of: typeof rest.id === 'string' ? rest.id : key,
    }
  }
  return { ...doc, nodes }
}

/**
 * Version 13 to 14: the sink, the hob and the dishwasher of the built-in extension are base units
 * (`former-kinds.ts`), each given the parameters that draw it as it was drawn.
 */
function withKitchenUnitsMerged(doc: Raw): Raw {
  if (!isPlain(doc.nodes)) return doc
  let nodes: Raw | null = null
  for (const [key, node] of Object.entries(doc.nodes)) {
    const now = withCurrentKind(node)
    if (now === node) continue
    nodes ??= { ...doc.nodes }
    nodes[key] = now
  }
  return nodes ? { ...doc, nodes } : doc
}

export const MIGRATIONS: ((doc: Raw) => Raw)[] = [
  (doc) => toVersion2(withoutWallTypes(doc)),
  // Version 3 brings elevations and sections (the `viewline` and `elevation` node types) and nothing that changes what was there.
  (doc) => doc,
  // Version 4 brings links between objects (the `link` node type): a switch and the lights it controls. Nothing else changes.
  (doc) => doc,
  // Version 5: a desk's office chair is an object of its own.
  withOfficeChairs,
  // Version 6 brings viewpoints (the `camera` node type), and views that hold their line.
  withLinesInViews,
  // Version 7 brings splines pulled by their points (a polyline's `smooth` of 'spline'). Nothing else changes.
  (doc) => doc,
  // Version 8 brings the sun (the `sun` node type), which casts shade on the plan. Nothing else changes.
  (doc) => doc,
  // Version 9 brings pictures as patterns (a pattern's `family` of type 'picture', its picture an asset). Nothing else changes.
  (doc) => doc,
  // Version 10: a wall of no material is not specified (white), no longer of the material of id "default", which those walls are given.
  withDefaultMaterialGiven,
  // Version 11: a tag is an object of its own (an instance with `of`), no longer drawn by its door or window (`tag`); a mark is a name.
  // It brings radius and angle dimensions and construction lines too (the `radialDimension`, `angleDimension` and `construction` node types), which change nothing that was there.
  withTagsPlaced,
  // Version 12: a sun's shade may be shorter than a quarter of the real sun's (`reach` from 0, where it was from 0.25), which older versions refuse. Nothing else changes.
  (doc) => doc,
  // Version 13 brings dimensions written as DIN 1356-1 has them (a `unit` of 'din'), which older versions refuse. Nothing else changes.
  (doc) => doc,
  // Version 14: the sink, the hob and the dishwasher are base units with a sink or a hob on them, or a dishwasher behind their front.
  withKitchenUnitsMerged,
  // Version 15 brings mosaics (the `mosaic` node type), boards that lay out pictures and views, and pictures cropped (an image's `crop`). Nothing else changes.
  (doc) => doc,
  // Version 16 brings plan views (the `planview` node type), part of a plan drawn elsewhere at its own scale. Nothing else changes.
  (doc) => doc,
  // Version 17 brings levels (the `level` node type), the storeys of a building on one page. Nothing else changes.
  (doc) => doc,
  // Version 18 brings slabs (the `slab` node type), floors and plates of the building drawn by their outline, and
  // the heights a level is stacked by: the slab it stands on (`slab`), which raises the levels over it, and the
  // ceiling of its rooms (`ceiling`, and a room's own). A level's `height` now goes up to the slab above, the same
  // as before with none. Nothing else changes.
  (doc) => doc,
  // Version 19 brings floor openings (a slab's `hole`), holes in the floor of a plan, which an older version would draw as slabs. Nothing else changes.
  (doc) => doc,
]
