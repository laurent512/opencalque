import { isVisible, leavesAcross } from './document'
import { shapeMeasure } from './enclosed'
import { floorArea, roomAt } from './rooms'
import type { Document, Node } from './schema'

/** One area a table of areas lists: below zero for one taken away. */
export interface CountedArea {
  id: string
  /** As it is named; '' for none. */
  name: string
  /** In m². */
  area: number
  /** What its area is worked out from, in metres: the sides of a rectangle, the radii of a circle or an ellipse. None for any other outline. */
  from?: { shape: 'rect' | 'ellipse'; a: number; b: number }
}

const metres = (mm: number) => Math.round(mm) / 1000

function workedFrom(node: Node): CountedArea['from'] {
  if (node.type === 'rect') return { shape: 'rect', a: metres(node.width), b: metres(node.height) }
  if (node.type === 'ellipse') return { shape: 'ellipse', a: metres(node.rx), b: metres(node.ry) }
  return undefined
}

/** The closed shapes and the rooms of a page marked as counted (`counted`), in the order of the drawing. */
export function countedAreas(doc: Document, pageId: string): CountedArea[] {
  return leavesAcross(doc, pageId).flatMap((node): CountedArea[] => {
    if ((node.type !== 'rect' && node.type !== 'ellipse' && node.type !== 'polyline' && node.type !== 'room') || !node.counted || !isVisible(doc, node)) return []
    const region = node.type === 'room' ? roomAt(doc, node.parent, node) : null
    const area = node.type === 'room' ? region && floorArea(doc, node.parent, region) : shapeMeasure(node)?.area
    if (area === null || area === undefined) return []
    const from = workedFrom(node)
    return [{ id: node.id, name: (node.name ?? '').replace(/\s*\n\s*/g, ' '), area: (Math.round(area / 1e4) / 100) * (node.counted === 'less' ? -1 : 1), ...(from ? { from } : {}) }]
  })
}
