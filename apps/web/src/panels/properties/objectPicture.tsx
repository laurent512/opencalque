import type { Node, Primitive } from '@opencalque/core'
import { useMemo } from 'react'
import { registry } from '../../extensions'

/*
 * A small picture of a parametric object, seen from above as the plan draws it or from in front as
 * an elevation does: its lines only, in the colour of the text, to pick among what a choice would
 * make of it (what is on a base unit's worktop, its fronts: doors, drawers, an oven).
 */

/** How large the picture is, in pixels: a unit from in front is upright, from above about square. */
const SIZE = { front: [26, 34], plan: [30, 26] } as const

/**
 * The object `node` with `props` over its own, seen from above or from in front; nothing when its
 * kind cannot draw it so. `crossed`, faint and struck through, for a choice of none.
 */
export function ObjectPicture({ node, view, props, crossed = false }: { node: Node; view: 'plan' | 'front'; props: Record<string, unknown>; crossed?: boolean }) {
  const kind = node.type === 'parametric' ? registry.parametric.get(node.kind) : undefined
  const [wide, high] = SIZE[view]
  const prims = useMemo(() => {
    if (!kind || node.type !== 'parametric') return []
    try {
      const resolved = registry.resolveProps(kind, { ...node.props, ...props })
      const drawn = view === 'plan' ? kind.build(resolved, {}) : (kind.front?.(resolved) ?? [])
      return drawn.filter((p) => p.kind === 'path' || p.kind === 'ellipse')
    } catch {
      return []
    }
  }, [kind, node, view, props])
  const box = bounds(prims)
  if (!box) return <svg width={wide} height={high} />
  const pad = Math.max(box.w, box.h) * 0.04
  return (
    <svg width={wide} height={high} viewBox={`${box.x - pad} ${box.y - pad} ${box.w + 2 * pad} ${box.h + 2 * pad}`} fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
      <g opacity={crossed ? 0.4 : 1}>
        {prims.map((p, i) =>
          p.kind === 'path' ? (
            p.closed ? (
              <polygon key={i} points={p.points.map((q) => `${q.x},${q.y}`).join(' ')} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ) : (
              <polyline key={i} points={p.points.map((q) => `${q.x},${q.y}`).join(' ')} strokeWidth={1} vectorEffect="non-scaling-stroke" />
            )
          ) : p.kind === 'ellipse' ? (
            <ellipse key={i} cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ) : null,
        )}
      </g>
      {crossed && <line x1={box.x} y1={box.y + box.h} x2={box.x + box.w} y2={box.y} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
    </svg>
  )
}

/** The rectangle round what is drawn: none when nothing is. */
function bounds(prims: Primitive[]): { x: number; y: number; w: number; h: number } | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  const take = (x: number, y: number) => {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  for (const p of prims) {
    if (p.kind === 'path') for (const q of p.points) take(q.x, q.y)
    else if (p.kind === 'ellipse') {
      take(p.cx - p.rx, p.cy - p.ry)
      take(p.cx + p.rx, p.cy + p.ry)
    }
  }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}
