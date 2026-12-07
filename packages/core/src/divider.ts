import { smoothPoints, type Vec2 } from './geometry'

type Divider = { a: Vec2; b: Vec2; through?: Vec2[] }

/** The points of a divider, as they are dragged: its start, the points its curve flows through, its end. */
export const dividerPoints = (node: Divider): Vec2[] => [node.a, ...(node.through ?? []), node.b]

/** The line a divider draws and bounds rooms by: straight from `a` to `b`, or a curve flowing through its `through` points. */
export const dividerLine = (node: Divider): Vec2[] => (node.through?.length ? smoothPoints(dividerPoints(node)) : [node.a, node.b])

/** How long a divider is, along its curve for a curved one. */
export function dividerLength(node: Divider): number {
  const line = dividerLine(node)
  let length = 0
  for (let i = 1; i < line.length; i++) length += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y)
  return length
}
