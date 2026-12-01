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

/** A construction line: a dashed line running right across, through the two points that place it. */
export const ConstructionLine = createLucideIcon('construction-line', [
  ['path', { d: 'M2 22l2.5-2.5', key: 'a' }],
  ['path', { d: 'M7 17l3-3', key: 'b' }],
  ['path', { d: 'M14 10l3-3', key: 'c' }],
  ['path', { d: 'M19.5 4.5 22 2', key: 'd' }],
  ['circle', { cx: '12', cy: '12', r: '1.5', key: 'p' }],
])

/** A lintel: a beam laid across over an opening, on the two sides of it. */
export const Lintel = createLucideIcon('lintel', [
  ['path', { d: 'M2 6h20v4H2z', key: 'beam' }],
  ['path', { d: 'M5 10v11', key: 'left' }],
  ['path', { d: 'M19 10v11', key: 'right' }],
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
