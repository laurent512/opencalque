import { boundsOfPoints, unionBounds, type Bounds, type Vec2 } from '../geometry'
import { primitiveBounds, transformPrimitive, type Primitive } from '../primitives'
import type { Registry } from '../registry'
import type { Node } from '../schema'

/**
 * Where an object stands on its page, as a box, from its own numbers: what they place, never less,
 * or null when they do not say, which counts as everywhere. A query that reads what is in a region
 * (`Reader.region`) is worked out again when an object's footprint, before or after a change, meets
 * that region; so a footprint too small would leave a result out of date, and one too large only
 * costs a query worked out again for nothing.
 *
 * Its own numbers: walls and lines by their ends grown by their thickness, dimensions by their ends
 * grown by their offset, shapes, papers and pictures by their corners. What is drawn from something
 * else stands at the point its numbers give, and no more: a room at its point (its floor is the
 * walls'), a text, a table or a sun at its anchor (their boxes come from letters and counts). A
 * query that needs where those are drawn reads them otherwise. Not known: what a kind builds from
 * parameters (a database given a registry knows it, `placedFootprint`), a component placed (it is
 * another object's), a viewpoint (its view is framed anywhere), and anything a modifier moves or
 * repeats.
 */
export function footprintOf(node: Node): Bounds | null {
  if ('modifiers' in node && Array.isArray(node.modifiers) && node.modifiers.length > 0) return null
  switch (node.type) {
    case 'wall':
      // Its line may be either face (`justify`): a thickness all round takes in both; an arc stands off its chord by its `bulge`.
      return grown(boundsOfPoints([node.a, node.b]), node.thickness + 1 + Math.abs(node.bulge ?? 0))
    case 'line':
      return grown(boundsOfPoints([node.a, node.b]), 1)
    case 'dimension':
      return grown(boundsOfPoints([node.a, node.b]), Math.abs(node.offset ?? 0) + 1)
    case 'polyline':
      // A curve through its points (`smooth: true`) may swing out past them; a spline stays within them.
      return node.smooth === true ? null : grown(boundsOfPoints(node.points as Vec2[]), 1)
    case 'slab':
      return grown(boundsOfPoints(node.points as Vec2[]), 1)
    case 'rect': {
      // Turned about a corner or its middle, it stays within its diagonal of either.
      const reach = Math.hypot(node.width, node.height) + 1
      return { minX: node.x - reach, minY: node.y - reach, maxX: node.x + reach, maxY: node.y + reach }
    }
    case 'annotation':
      return grown(boundsOfPoints([node.a, node.b]), 1)
    case 'room':
    case 'text':
    case 'table':
      return grown(boundsOfPoints([{ x: node.x, y: node.y }]), 1)
    case 'sun':
      return grown(boundsOfPoints([{ x: node.x, y: node.y }]), (node.radius ?? 2000) + 1)
    case 'paper':
      return grown(boundsOfPoints([{ x: node.x, y: node.y }, { x: node.x + node.width, y: node.y + node.height }]), 1)
    case 'image': {
      // Turned about a corner or its middle, it stays within its diagonal of either.
      const reach = Math.hypot(node.width, node.height) + 1
      return { minX: node.x - reach, minY: node.y - reach, maxX: node.x + reach, maxY: node.y + reach }
    }
    case 'ellipse': {
      const reach = Math.max(Math.abs(node.rx), Math.abs(node.ry)) + 1
      return { minX: node.cx - reach, minY: node.cy - reach, maxX: node.cx + reach, maxY: node.cy + reach }
    }
    default:
      return null
  }
}

const grown = (box: Bounds | null, by: number): Bounds | null => (box ? { minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by } : null)

/** A square round a text's anchor that holds it turned any way, and so its inscribed circle too. */
function aroundAnchor(p: Primitive & { kind: 'text' }): Bounds | null {
  const box = primitiveBounds(p)
  if (!box) return null
  const reach = Math.max(...[box.minX, box.maxX].flatMap((x) => [box.minY, box.maxY].map((y) => Math.hypot(x - p.x, y - p.y))))
  return { minX: p.x - reach, minY: p.y - reach, maxX: p.x + reach, maxY: p.y + reach }
}

/** How far a door or a window may reach from its line across a wall, whatever the wall's thickness, in mm. */
const OPENING_REACH = 2000

/**
 * Footprints that know the kinds of objects placed (`DatabaseOptions.footprint`): an object of a
 * kind of the registry where what its kind builds from its parameters stands, placed; a door or a
 * window as far again as a wall may be thick, and as far as a curved wall may bend it (half its
 * width). The rest as `footprintOf` says. A kind that fails to build is everywhere.
 */
export function placedFootprint(registry: Registry): (node: Node) => Bounds | null {
  // What a kind builds from parameters, as a box about its origin, by the parameters (moving an
  // object leaves them the same object) and the kind: worked out once, placed at each move.
  const built = new WeakMap<object, Map<string, { box: Bounds | null; reach: number } | null>>()
  const local = (node: Node & { type: 'parametric' }) => {
    let byKind = built.get(node.props)
    if (!byKind) built.set(node.props, (byKind = new Map()))
    if (!byKind.has(node.kind)) {
      const kind = registry.parametric.get(node.kind)
      let found: { box: Bounds | null; reach: number } | null = null
      if (kind) {
        try {
          const props = registry.resolveProps(kind, node.props)
          // A text is not mirrored with its object (it stays readable), so it may lie on either
          // side of its anchor: a square round the anchor, as far as its farthest corner, holds it
          // however the object is turned, mirrored or scaled.
          const box = kind.build(props, {}).reduce<Bounds | null>((sum, p) => unionBounds(sum, p.kind === 'text' ? aroundAnchor(p) : primitiveBounds(p)), { minX: 0, minY: 0, maxX: 0, maxY: 0 })
          const span = kind.opening?.(props)
          found = { box, reach: span ? OPENING_REACH + Math.abs(span.to - span.from) / 2 : 1 }
        } catch {
          found = null
        }
      }
      byKind.set(node.kind, found)
    }
    return byKind.get(node.kind)!
  }
  return (node) => {
    if (node.type !== 'parametric' || ('modifiers' in node && Array.isArray(node.modifiers) && node.modifiers.length > 0)) return footprintOf(node)
    const made = local(node)
    if (!made?.box) return null
    // Its box's corners placed as the object is (turned, scaled, mirrored): their box holds all it builds.
    const { minX, minY, maxX, maxY } = made.box
    const corners = { kind: 'path' as const, points: [{ x: minX, y: minY }, { x: maxX, y: minY }, { x: maxX, y: maxY }, { x: minX, y: maxY }] }
    return grown(primitiveBounds(transformPrimitive(corners, node)), made.reach)
  }
}

const footprints = new WeakMap<Registry, { version: number; footprint: (node: Node) => Bounds | null }>()

/**
 * The footprints of a registry (`placedFootprint`), made once for each set of its kinds (its
 * `version`), so that what its kinds build is worked out once for all who ask: an extension added
 * to it brings kinds that had no footprint before.
 */
export function footprintsFor(registry: Registry): (node: Node) => Bounds | null {
  let found = footprints.get(registry)
  if (!found || found.version !== registry.version) footprints.set(registry, (found = { version: registry.version, footprint: placedFootprint(registry) }))
  return found.footprint
}
