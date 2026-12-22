import { createLucideIcon } from 'lucide-react'

/*
 * Icons that Lucide does not have, drawn on its 24 × 24 grid with its stroke so that they sit
 * among its own. Each is a LucideIcon, used wherever one of Lucide's is.
 */

/** An arc: half a circle, unlike Lucide's curve with a point at each end, which it stands beside. */
export const Arc = createLucideIcon('arc', [['path', { d: 'M4 18a8 8 0 0 1 16 0', key: 'arc' }]])

/** An offset: a line, and another running alongside it. */
export const Offset = createLucideIcon('offset', [
  ['path', { d: 'M4 20A16 16 0 0 1 20 4', key: 'line' }],
  ['path', { d: 'M10 20A10 10 0 0 1 20 10', key: 'copy' }],
])

/** A grid line: its bubble with a letter in it, over the start of its line in dash and dot. */
export const GridLine = createLucideIcon('grid-line', [
  ['circle', { cx: '12', cy: '9', r: '7', key: 'bubble' }],
  ['path', { d: 'M9.5 12.5 12 5.5l2.5 7', key: 'letter' }],
  ['path', { d: 'M10.4 10h3.2', key: 'bar' }],
  ['path', { d: 'M12 16v2', key: 'dash' }],
  ['path', { d: 'M12 21v1', key: 'dot' }],
])

/** Stairs: a flight seen from the side, its steps rising to the right. */
export const Stairs = createLucideIcon('stairs', [['path', { d: 'M3 20h5v-5h5v-5h5V5h3', key: 'flight' }]])

/** A construction line: a dashed line running right across, through the two points that place it. */
export const ConstructionLine = createLucideIcon('construction-line', [
  ['path', { d: 'M2 22l2.5-2.5', key: 'a' }],
  ['path', { d: 'M7 17l3-3', key: 'b' }],
  ['path', { d: 'M14 10l3-3', key: 'c' }],
  ['path', { d: 'M19.5 4.5 22 2', key: 'd' }],
  ['circle', { cx: '12', cy: '12', r: '1.5', key: 'p' }],
])

/** A column standing, as a classical one is drawn: a wide fluted shaft between its head and its base (not the I of a lintel's section, beside it). */
export const Column = createLucideIcon('column', [
  ['path', { d: 'M3 3h18v2H3z', key: 'head' }],
  ['path', { d: 'M6 5v14M18 5v14', key: 'shaft' }],
  ['path', { d: 'M10 8v8M14 8v8', key: 'flutes' }],
  ['path', { d: 'M3 19h18v2H3z', key: 'base' }],
])

/** A slab: a plate seen at a slant, its top and its thickness. */
export const Slab = createLucideIcon('slab', [
  ['path', { d: 'M2 12 8 7h14l-6 5z', key: 'top' }],
  ['path', { d: 'M2 12v4h14l6-5V7M16 12v4', key: 'edge' }],
])

/** A floor opening: a slab, as `Slab` draws one, with a hole through it. */
export const FloorOpening = createLucideIcon('floor-opening', [
  ['path', { d: 'M2 12 8 7h14l-6 5z', key: 'top' }],
  ['path', { d: 'M2 12v4h14l6-5V7M16 12v4', key: 'edge' }],
  ['path', { d: 'm9 10.5 2-1.6h4l-2 1.6z', key: 'hole' }],
])

/** An opening through a ceiling or a wall, as DIN 1356-1 draws one: a rectangle, crossed. */
export const Breakthrough = createLucideIcon('breakthrough', [
  ['path', { d: 'M4 4h16v16H4z', key: 'outline' }],
  ['path', { d: 'M4 4l16 16M20 4 4 20', key: 'cross' }],
])

/** A wall opening: a wall seen from in front with a crossed opening cut through its middle. */
export const WallOpening = createLucideIcon('wall-opening', [
  ['path', { d: 'M2 5h20v14H2z', key: 'wall' }],
  ['path', { d: 'M7 9h10v6H7z', key: 'opening' }],
  ['path', { d: 'M7 9l10 6M17 9l-10 6', key: 'cross' }],
])

/** A roof window: a roof, a window lying in its right slope. */
export const RoofWindow = createLucideIcon('roof-window', [
  ['path', { d: 'M2 19 12 5l10 14', key: 'roof' }],
  ['path', { d: 'm14.2 8.2 3 4.2 2.4-1.7-3-4.2z', key: 'window' }],
])

/** A roof opening: a roof, a rectangle crossed under its ridge, where it is not. */
export const RoofOpening = createLucideIcon('roof-opening', [
  ['path', { d: 'M2 19 12 5l10 14', key: 'roof' }],
  ['path', { d: 'M8.5 12h7v7h-7zM8.5 12l7 7M15.5 12l-7 7', key: 'opening' }],
])

/** A lintel: the section of a steel beam, an I (an H on its side), as an IPN is drawn. */
export const Lintel = createLucideIcon('lintel', [['path', { d: 'M4 3h16v4h-6v10h6v4H4v-4h6V7H4z', key: 'section' }]])

/** A railing: two posts and a top rail between them, with a lower rail and a few bars. */
export const Railing = createLucideIcon('railing', [
  ['path', { d: 'M5 21V5M19 21V5M5 9h14M5 15h14M9 9v6M13 9v6M17 9v6', key: 'rail' }],
])

/** A radius dimension: an arc, and an arrow from its centre out to it, with an R. */
export const RadiusDimension = createLucideIcon('radius-dimension', [
  ['path', { d: 'M3 21a18 18 0 0 1 18-18', key: 'arc' }],
  ['path', { d: 'M21 21 9.5 9.5', key: 'radius' }],
  ['path', { d: 'M9.5 13.5v-4h4', key: 'tip' }],
])

/** An angle dimension: two lines from a corner, and an arc between them. */
export const AngleDimension = createLucideIcon('angle-dimension', [
  ['path', { d: 'M3 21h18', key: 'one' }],
  ['path', { d: 'M3 21 15 5', key: 'two' }],
  ['path', { d: 'M13 21a10 10 0 0 0-4-8', key: 'arc' }],
])

/*
 * The kinds of snap, each a little of what it holds to with the sign the canvas shows there
 * (`drawOverlay` in `canvas/draw.ts`): a square at a point, a triangle at a middle, a cross at a
 * crossing, a diamond on a curve's quarter, as CAD programs mark them.
 */

/** To the grid: its points, the pointer held on one. */
export const SnapGrid = createLucideIcon('snap-grid', [
  ['path', { d: 'M5 5h.01M12 5h.01M19 5h.01M5 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01', key: 'dots' }],
  ['rect', { x: '9', y: '9', width: '6', height: '6', key: 'held' }],
])

/** Ortho: the two ways it allows, a level and an upright line crossing at the point drawn from. */
export const Ortho = createLucideIcon('ortho', [
  ['path', { d: 'M3 12h18M12 3v18', key: 'axes' }],
  ['circle', { cx: '12', cy: '12', r: '2', key: 'from' }],
])

/** To a point of an object: a line, and the square at its end. */
export const SnapPoint = createLucideIcon('snap-point', [
  ['path', { d: 'M3 21 14 10', key: 'line' }],
  ['rect', { x: '14', y: '4', width: '6', height: '6', key: 'end' }],
])

/** To the middle of a line: the triangle standing on it halfway. */
export const SnapMiddle = createLucideIcon('snap-middle', [
  ['path', { d: 'M2 19h20', key: 'line' }],
  ['path', { d: 'M12 9l5 10H7z', key: 'middle' }],
])

/** To a centre: a circle, and the small cross in it. */
export const SnapCentre = createLucideIcon('snap-centre', [
  ['circle', { cx: '12', cy: '12', r: '9', key: 'circle' }],
  ['path', { d: 'M12 9.5v5M9.5 12h5', key: 'centre' }],
])

/** To a quadrant point: a circle, and the diamond at its top. */
export const SnapQuadrant = createLucideIcon('snap-quadrant', [
  ['circle', { cx: '12', cy: '14', r: '8', key: 'circle' }],
  ['path', { d: 'M12 2l4 4-4 4-4-4z', key: 'quadrant' }],
])

/** To a crossing: a line through a circle, and the cross where they meet. */
export const SnapCrossing = createLucideIcon('snap-crossing', [
  ['circle', { cx: '9', cy: '9.5', r: '7.5', key: 'circle' }],
  ['path', { d: 'M1 14h11M18 14h5', key: 'line' }],
  ['path', { d: 'M12.5 11.5l5 5M17.5 11.5l-5 5', key: 'crossing' }],
])

/** To a perpendicular: a line standing square on another, the corner marked. */
export const SnapPerpendicular = createLucideIcon('snap-perpendicular', [
  ['path', { d: 'M3 20h18', key: 'base' }],
  ['path', { d: 'M10 20V4', key: 'upright' }],
  ['path', { d: 'M10 15h5v5', key: 'square' }],
])

/** To a tangent: a line resting on a circle. */
export const SnapTangent = createLucideIcon('snap-tangent', [
  ['circle', { cx: '12', cy: '14', r: '7', key: 'circle' }],
  ['path', { d: 'M2 7h20', key: 'line' }],
])

/** Onto a line: the diamond anywhere along it. */
export const SnapEdge = createLucideIcon('snap-edge', [
  ['path', { d: 'M2 15h5M17 15h5', key: 'line' }],
  ['path', { d: 'M12 9l6 6-6 6-6-6z', key: 'along' }],
])

/** Past the end of a line: the line, carried on in dashes to the pointer's cross. */
export const SnapExtension = createLucideIcon('snap-extension', [
  ['path', { d: 'M2 22l7-7', key: 'line' }],
  ['path', { d: 'M12 12l1.5-1.5M16 8l1-1', key: 'dashes' }],
  ['path', { d: 'M20 1v6M17 4h6', key: 'pointer' }],
])

/** Lined up with a point: the point, and dashes level with it over to the pointer's cross. */
export const SnapAligned = createLucideIcon('snap-aligned', [
  ['rect', { x: '2', y: '9', width: '6', height: '6', key: 'point' }],
  ['path', { d: 'M10.5 12h2M15 12h.5', key: 'dashes' }],
  ['path', { d: 'M20 9v6M17 12h6', key: 'pointer' }],
])

/** Parallel to a line: the line, another going alongside in dashes, and the sign of a parallel. */
export const SnapParallel = createLucideIcon('snap-parallel', [
  ['path', { d: 'M2 13 13 2', key: 'line' }],
  ['path', { d: 'M8 19l2-2M13 14l2-2M18 9l2-2', key: 'dashes' }],
  ['path', { d: 'M15 23l3-6M19 23l3-6', key: 'sign' }],
])
