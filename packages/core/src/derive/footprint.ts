import { boundsOfPoints, type Bounds, type Vec2 } from '../geometry'
import type { Node } from '../schema'

/**
 * Where an object stands on its page, as a box: a box that takes in all of it, never less, or null
 * when that is not known from the object alone, which counts as everywhere. A query that reads
 * what is in a region (`Reader.region`) is worked out again when an object's footprint, before or
 * after a change, meets that region; so a footprint too small would leave a result out of date,
 * and one too large only costs a query worked out again for nothing.
 *
 * Known here: what its own numbers place (walls and lines by their ends grown by their thickness,
 * dimensions by their ends grown by their offset, shapes by their points). Not known: what its kind
 * draws from parameters (an object placed, a text whose size comes from its letters), nor anything
 * a modifier moves or repeats. A database given a registry can know more (`DatabaseOptions.footprint`).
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
    case 'rect': {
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
