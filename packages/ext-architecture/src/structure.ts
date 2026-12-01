import type { KindSolid, ParametricKind, Primitive, Vec2 } from '@opencalque/core'
import { pt } from './shared'
import { box, disc } from './solids'

/*
 * A column of the structure: a post standing where it is put, square or round, its section filled
 * or hatched as a plan draws what is cut. It covers the wall it is put on, which is drawn broken by
 * it: its own outline is what shows there.
 */

/** How far apart the lines of a hatched section are, in mm. */
const HATCH = 60

/** The stretches of the lines at 45° that lie inside a box of half sizes `hw`, `hd` about the origin, or inside the ellipse it holds. */
function hatching(hw: number, hd: number, round: boolean): Primitive[] {
  const lines: Primitive[] = []
  const reach = hw + hd
  // Lines x - y = c, from one side of the section to the other.
  for (let c = -reach + HATCH / 2; c < reach; c += HATCH) {
    if (round) {
      // x - y = c on the ellipse (x/hw)² + (y/hd)² = 1: with y = x - c, a quadratic in x.
      const [a, b, k] = [1 / hw ** 2 + 1 / hd ** 2, (-2 * c) / hd ** 2, c ** 2 / hd ** 2 - 1]
      const disc2 = b * b - 4 * a * k
      if (disc2 <= 0) continue
      const [x1, x2] = [(-b - Math.sqrt(disc2)) / (2 * a), (-b + Math.sqrt(disc2)) / (2 * a)]
      lines.push({ kind: 'path', points: [pt(x1, x1 - c), pt(x2, x2 - c)], strokeWidth: 0.5 })
    } else {
      const x1 = Math.max(-hw, -hd + c)
      const x2 = Math.min(hw, hd + c)
      if (x2 - x1 > 1e-6) lines.push({ kind: 'path', points: [pt(x1, x1 - c), pt(x2, x2 - c)], strokeWidth: 0.5 })
    }
  }
  return lines
}

/** The outline of the section: a rectangle, or the ellipse (a circle when square) it holds. */
function outline(hw: number, hd: number, round: boolean): Vec2[] {
  return round ? Array.from({ length: 48 }, (_, i) => pt(hw * Math.cos((i * Math.PI) / 24), hd * Math.sin((i * Math.PI) / 24))) : box(-hw, -hd, hw, hd)
}

export const column: ParametricKind = {
  kind: 'arch.column',
  label: 'Structural column',
  description: 'A column or a post of the structure, square or round, as wide and as deep as it says, its section filled, hatched, crossed or left empty; put on a wall, it covers it.',
  category: 'architecture',
  params: [
    { key: 'width', label: 'Width', type: 'number', default: 300, unit: 'length' },
    { key: 'depth', label: 'Depth', type: 'number', default: 300, unit: 'length' },
    { key: 'shape', label: 'Shape', type: 'string', default: 'Square', options: ['Square', 'Round'] },
    { key: 'section', label: 'Section', type: 'string', default: 'Filled', options: ['Filled', 'Hatched', 'Crossed', 'Empty'] },
    { key: 'height', label: 'Height', type: 'number', default: 2700, unit: 'length' },
  ],
  box: {
    bounds: (props) => ({ left: -props.width / 2, top: -props.depth / 2, right: props.width / 2, bottom: props.depth / 2 }),
    resize: (_props, size) => ({ ...(size.width === undefined ? {} : { width: Math.max(20, Math.round(size.width)) }), ...(size.height === undefined ? {} : { depth: Math.max(20, Math.round(size.height)) }) }),
  },
  build(props) {
    const [hw, hd] = [Math.max(1, props.width / 2), Math.max(1, props.depth / 2)]
    const round = props.shape === 'Round'
    const edge = outline(hw, hd, round)
    const section = props.section ?? 'Filled'
    // Filled, it is solid in the colour of its line, as a section through concrete is drawn.
    const shape: Primitive = { kind: 'path', points: edge, closed: true, ...(section === 'Filled' ? { fill: 'stroke' } : {}) }
    const crossed: Primitive[] =
      section !== 'Crossed'
        ? []
        : round
          ? [
              { kind: 'path', points: [pt(-hw * Math.SQRT1_2, -hd * Math.SQRT1_2), pt(hw * Math.SQRT1_2, hd * Math.SQRT1_2)] },
              { kind: 'path', points: [pt(hw * Math.SQRT1_2, -hd * Math.SQRT1_2), pt(-hw * Math.SQRT1_2, hd * Math.SQRT1_2)] },
            ]
          : [
              { kind: 'path', points: [pt(-hw, -hd), pt(hw, hd)] },
              { kind: 'path', points: [pt(hw, -hd), pt(-hw, hd)] },
            ]
    return [shape, ...(section === 'Hatched' ? hatching(hw, hd, round) : []), ...crossed]
  },
  height: (props) => props.height,
  // Seen from in front or from the side, it is the rectangle its width (or depth) and its height make.
  front: (props) => [{ kind: 'path', points: box(-props.width / 2, -props.height, props.width / 2, 0), closed: true }],
  side: (props) => [{ kind: 'path', points: box(-props.depth / 2, -props.height, props.depth / 2, 0), closed: true }],
  solids: (props): KindSolid[] => [{ outline: props.shape === 'Round' ? disc(0, 0, props.width / 2).map((p) => pt(p.x, (p.y * props.depth) / props.width)) : box(-props.width / 2, -props.depth / 2, props.width / 2, props.depth / 2), bottom: 0, top: props.height }],
}
