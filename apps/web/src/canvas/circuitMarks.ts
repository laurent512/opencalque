import { circuitNumber, circuitOf, electricalRole, type Document, type SceneItem } from '@opencalque/core'
import { registry } from '../extensions'
import { circuitColor } from '../actions/circuits'
import type { Overlay } from './draw'

/**
 * What the plan shows while the Circuits panel is open: each socket, light and appliance drawn on it
 * boxed in the colour of its circuit, as the panel's dot is, and those on no circuit dashed in amber.
 * Nothing is stored: it is how the editor shows the plan, not part of it.
 */
export function circuitMarks(doc: Document, scene: SceneItem[]): NonNullable<Overlay['circuits']> {
  const marks: NonNullable<Overlay['circuits']> = []
  for (const item of scene) {
    const node = item.node
    if (node.type !== 'parametric' || !item.bounds) continue
    const circuit = circuitOf(doc, node)
    if (circuit) {
      const number = circuitNumber(doc, circuit.id)
      if (number !== null) marks.push({ box: item.bounds, color: circuitColor(number) })
    } else if (electricalRole(node, registry)) marks.push({ box: item.bounds, color: null })
  }
  return marks
}
