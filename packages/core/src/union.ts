import ClipperLib from 'clipper-lib'
import type { Vec2 } from './geometry'

/** Clipper works in whole numbers: hundredths of a millimetre. */
const SCALE = 100

/**
 * The outline of what `rings` cover together, each a closed polygon going either way round: a ring
 * round each part, and one round each hole in a part (`hole`). Shapes that only touch along an edge
 * are one: the pieces of a stair seen from the side make one outline, with no line where they meet.
 */
export function unionRings(rings: Vec2[][]): { ring: Vec2[]; hole: boolean }[] {
  const clipper = new ClipperLib.Clipper()
  for (const ring of rings) {
    if (ring.length < 3) continue
    const path = ring.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }))
    if (ClipperLib.Clipper.Area(path) === 0) continue
    clipper.AddPath(ClipperLib.Clipper.Orientation(path) ? path : path.reverse(), ClipperLib.PolyType.ptSubject, true)
  }
  const out: ClipperLib.Paths = []
  clipper.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
  return out.map((path) => ({ ring: path.map((p) => ({ x: p.X / SCALE, y: p.Y / SCALE })), hole: !ClipperLib.Clipper.Orientation(path) }))
}
