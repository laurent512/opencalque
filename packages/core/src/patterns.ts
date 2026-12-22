import type { Transform, Vec2 } from './geometry'

/*
 * The patterns a fill can be hatched with, written as data: what each draws is a few families of
 * parallel lines, as the hatch patterns of CAD programs (.pat) describe them, and strokes repeated
 * on a lattice of tiles, as bricks, parquet and pavers are laid. One generator draws them all
 * (`hatchStrokes`), so a new pattern is a definition and not code: those that ship (`PATTERNS`),
 * presets, and those a fill or a material carries with its own sizes (`fillDefinition`), alike.
 *
 * Every length in a definition is in units of the pattern: one unit is the spacing the fill gives
 * it, in mm, or the definition's own `spacing` when the fill does not say.
 */

/** A family of parallel lines running across the whole pattern. */
export interface PatternLines {
  /** Degrees the lines are turned by, in the pattern's own direction. */
  angle: number
  /** A point one of the lines goes through. (0, 0) when not given. */
  origin?: number[]
  /** The distance from one line to the next. */
  gap: number
  /** How far each line is moved along itself from the one before: where its dashes start. */
  shift?: number
  /** Lengths drawn and left out in turn, the drawn ones positive and the gaps negative. A full line when not given. */
  dashes?: number[]
}

/** Strokes drawn again in every tile of a lattice: its tiles are at every whole sum of `u` and `v`. */
export interface PatternTile {
  u: number[]
  v: number[]
  /** Each a run of points, as x, y, x, y…, drawn from one to the next; one that ends on its first point is closed. */
  strokes: number[][]
}

export interface PatternDefinition {
  /** The size of one unit of the pattern, in mm, when a fill does not give one. */
  spacing: number
  /** Degrees the pattern is turned by when a fill does not say. 0 when not given. */
  angle?: number
  /** The finest one unit is drawn, in mm, whatever spacing it is given: finer would print as a grey blur, and crawl. A twentieth of `spacing` when not given. */
  finest?: number
  lines?: PatternLines[]
  tile?: PatternTile
  /** The weight of its strokes, in screen pixels as in a style, `HATCH_WEIGHT` when not given. */
  strokeWidth?: number
  /** Laid along a straight wall from one face to the other, one unit being its thickness: the sign for insulation. */
  alongWall?: boolean
  /** How many units across a small picture of it shows. Worked out from its lines and tiles when not given (`previewOf`). */
  preview?: number
}

/* The scattered patterns, laid out once by a seeded random placement that wraps around the tile, so it repeats without a seam. */
const CONCRETE: number[][] = [[0.022, 0.495, 0.132, 0.502, 0.078, 0.604, 0.022, 0.495], [0.539, 0.444, 0.643, 0.401, 0.633, 0.506, 0.539, 0.444], [0.457, 0.911, 0.445, 0.803, 0.554, 0.828, 0.457, 0.911], [0.743, 0.195, 0.629, 0.193, 0.68, 0.102, 0.743, 0.195], [0.099, 0.269, 0.223, 0.213, 0.211, 0.346, 0.099, 0.269], [0.346, 0.329, 0.448, 0.362, 0.38, 0.442, 0.346, 0.329], [0.819, 0.763, 0.791, 0.774], [0.333, 0.621, 0.303, 0.625], [0.256, 0.042, 0.247, 0.071], [0.746, 0.963, 0.736, 0.992], [0.3, 0.132, 0.293, 0.161], [0.743, 0.332, 0.744, 0.362], [0.539, 0.572, 0.568, 0.581], [0.852, 0.13, 0.839, 0.157], [0.392, 0.012, 0.378, 0.039], [0.092, 0.841, 0.062, 0.842], [0.28, 0.49, 0.261, 0.514], [0.431, 0.629, 0.458, 0.641], [0.971, 0.422, 0.998, 0.434], [0.055, 0.72, 0.042, 0.747], [0.175, 0.117, 0.145, 0.12], [0.623, 0.61, 0.637, 0.637], [0.392, 0.934, 0.363, 0.941], [0.847, 0.616, 0.859, 0.644]]
const SAND: number[][] = [[0.114, 0.045, 0.071, 0.092], [0.659, 0.289, 0.605, 0.322], [0.344, 0.189, 0.304, 0.239], [0.481, 0.952, 0.544, 0.955], [0.798, -0.006, 0.853, 0.024], [0.724, 0.182, 0.694, 0.237], [0.851, 0.444, 0.827, 0.501], [0.429, 0.635, 0.476, 0.675], [0.977, 0.183, 0.994, 0.243], [0.823, 0.209, 0.869, 0.252], [0.168, 0.762, 0.214, 0.805], [0.378, 0.477, 0.365, 0.54], [0.978, 0.765, 0.915, 0.765], [0.614, 0.81, 0.677, 0.813], [0.828, 0.62, 0.791, 0.67], [0.317, 0.876, 0.32, 0.939], [0.175, 0.383, 0.232, 0.406], [0.614, 0.527, 0.551, 0.534], [0.758, 0.332, 0.744, 0.392], [0.309, 0.026, 0.276, 0.079], [0.679, 0.083, 0.616, 0.087], [0.095, 0.812, 0.045, 0.849]]
const GRAVEL: number[][] = [[0.692, 0.435, 0.619, 0.412, 0.593, 0.332, 0.604, 0.25, 0.665, 0.2, 0.744, 0.191, 0.803, 0.254, 0.811, 0.344, 0.761, 0.411, 0.692, 0.435], [0.106, 0.73, 0.107, 0.657, 0.145, 0.585, 0.23, 0.563, 0.308, 0.577, 0.336, 0.644, 0.313, 0.716, 0.248, 0.768, 0.163, 0.779, 0.106, 0.73], [0.931, 1.016, 0.897, 0.96, 0.902, 0.882, 0.954, 0.82, 1.02, 0.781, 1.077, 0.811, 1.084, 0.887, 1.062, 0.967, 0.997, 1.016, 0.931, 1.016], [-0.057, 0.358, -0.053, 0.294, -0.007, 0.236, 0.068, 0.196, 0.131, 0.219, 0.172, 0.265, 0.137, 0.332, 0.075, 0.385, -0.006, 0.397, -0.057, 0.358], [0.544, 1.07, 0.489, 1.09, 0.418, 1.058, 0.363, 0.994, 0.361, 0.928, 0.4, 0.892, 0.464, 0.898, 0.534, 0.941, 0.565, 1.015, 0.544, 1.07], [0.459, 0.615, 0.385, 0.584, 0.344, 0.512, 0.354, 0.427, 0.418, 0.371, 0.501, 0.376, 0.555, 0.436, 0.576, 0.513, 0.536, 0.587, 0.459, 0.615], [0.821, 0.763, 0.75, 0.794, 0.672, 0.761, 0.627, 0.688, 0.638, 0.607, 0.702, 0.568, 0.776, 0.57, 0.838, 0.619, 0.854, 0.697, 0.821, 0.763], [0.383, 0.336, 0.33, 0.343, 0.271, 0.303, 0.242, 0.227, 0.256, 0.163, 0.305, 0.139, 0.364, 0.165, 0.406, 0.225, 0.422, 0.297, 0.383, 0.336], [0.805, 0.102, 0.746, 0.129, 0.678, 0.095, 0.642, 0.028, 0.645, -0.04, 0.695, -0.075, 0.76, -0.068, 0.816, -0.022, 0.836, 0.047, 0.805, 0.102], [1.066, 0.579, 1.039, 0.63, 0.974, 0.64, 0.909, 0.62, 0.875, 0.564, 0.888, 0.503, 0.947, 0.474, 1.014, 0.478, 1.064, 0.521, 1.066, 0.579], [0.517, 0.825, 0.475, 0.816, 0.449, 0.766, 0.443, 0.708, 0.473, 0.671, 0.512, 0.66, 0.549, 0.693, 0.561, 0.748, 0.551, 0.8, 0.517, 0.825], [0.299, 0.031, 0.274, 0.077, 0.222, 0.095, 0.164, 0.091, 0.126, 0.051, 0.128, 0, 0.173, -0.03, 0.227, -0.041, 0.274, -0.013, 0.299, 0.031]]
const AGGREGATE: number[][] = [[0.336, 0.201, 0.419, 0.134, 0.488, 0.226, 0.388, 0.326, 0.336, 0.201], [0.351, 0.634, 0.355, 0.816, 0.213, 0.759, 0.188, 0.63, 0.351, 0.634], [0.773, 0.433, 0.714, 0.332, 0.723, 0.217, 0.829, 0.247, 0.877, 0.294, 0.888, 0.394, 0.773, 0.433], [0.926, 0.62, 0.992, 0.773, 0.835, 0.794, 0.771, 0.658, 0.926, 0.62], [0.643, 1.04, 0.524, 1.008, 0.542, 0.871, 0.678, 0.915, 0.643, 1.04], [-0.09, 0.011, -0.008, -0.072, 0.117, -0.065, 0.107, 0.068, 0.002, 0.072, -0.09, 0.011], [0.458, 0.538, 0.545, 0.474, 0.632, 0.517, 0.618, 0.595, 0.58, 0.664, 0.507, 0.624, 0.458, 0.538], [0.122, 0.373, 0.046, 0.348, 0.023, 0.257, 0.118, 0.24, 0.184, 0.305, 0.122, 0.373], [0.289, 0.973, 0.31, 0.911, 0.367, 0.913, 0.396, 0.946, 0.397, 1, 0.339, 1.01, 0.289, 0.973], [0.409, 0.486, 0.393, 0.511], [0.301, 0.376, 0.279, 0.397], [0.213, 0.144, 0.225, 0.171], [0.814, 0.892, 0.843, 0.899], [0.734, 0.089, 0.74, 0.119], [0.969, 0.491, 0.965, 0.521], [0.203, 0.014, 0.211, 0.043], [0.056, 0.535, 0.064, 0.564], [0.136, 0.46, 0.124, 0.488], [0.57, 0.769, 0.59, 0.791]]
const GRASS: number[][] = [[0.052, 0.821, 0.019, 0.757], [0.064, 0.821, 0.068, 0.742], [0.076, 0.821, 0.109, 0.757], [0.071, 0.533, 0.038, 0.476], [0.083, 0.533, 0.087, 0.462], [0.095, 0.533, 0.128, 0.476], [0.526, 0.954, 0.493, 0.896], [0.538, 0.954, 0.542, 0.881], [0.55, 0.954, 0.583, 0.896], [0.723, 0.831, 0.69, 0.752], [0.735, 0.831, 0.739, 0.733], [0.747, 0.831, 0.78, 0.752], [0.212, 0.679, 0.179, 0.609], [0.224, 0.679, 0.228, 0.592], [0.236, 0.679, 0.269, 0.609], [0.421, 0.138, 0.388, 0.067], [0.433, 0.138, 0.437, 0.049], [0.445, 0.138, 0.478, 0.067], [0.164, 0.14, 0.131, 0.075], [0.176, 0.14, 0.18, 0.059], [0.188, 0.14, 0.221, 0.075], [0.801, 0.296, 0.768, 0.233], [0.813, 0.296, 0.817, 0.217], [0.825, 0.296, 0.858, 0.233], [0.243, 0.888, 0.21, 0.818], [0.255, 0.888, 0.259, 0.8], [0.267, 0.888, 0.3, 0.818], [0.773, 0.096, 0.74, 0.028], [0.785, 0.096, 0.789, 0.011], [0.797, 0.096, 0.83, 0.028], [0.793, 0.583, 0.76, 0.524], [0.805, 0.583, 0.809, 0.509], [0.817, 0.583, 0.85, 0.524], [0.397, 0.403, 0.364, 0.339], [0.409, 0.403, 0.413, 0.323], [0.421, 0.403, 0.454, 0.339], [0.479, 0.731, 0.446, 0.665], [0.491, 0.731, 0.495, 0.649], [0.503, 0.731, 0.536, 0.665], [0.199, 0.388, 0.166, 0.318], [0.211, 0.388, 0.215, 0.301], [0.223, 0.388, 0.256, 0.318]]

/* The veins of marble: three that wander on from tile to tile, down or across, back on their line where tiles meet, and short ones branching off. */
const MARBLE: number[][] = [[0.2, 0.0, 0.262, 0.015, 0.308, 0.045, 0.349, 0.082, 0.401, 0.107, 0.46, 0.125, 0.509, 0.152, 0.545, 0.193, 0.585, 0.23, 0.641, 0.252, 0.698, 0.271, 0.735, 0.311, 0.749, 0.375, 0.752, 0.448, 0.761, 0.516, 0.779, 0.575, 0.795, 0.636, 0.81, 0.698, 0.842, 0.742, 0.899, 0.763, 0.963, 0.775, 1.019, 0.797, 1.066, 0.826, 1.111, 0.859, 1.15, 0.896, 1.179, 0.944, 1.2, 1.0], [0.7, 0.0, 0.674, 0.045, 0.669, 0.091, 0.684, 0.136, 0.707, 0.182, 0.735, 0.227, 0.767, 0.273, 0.798, 0.318, 0.82, 0.364, 0.819, 0.409, 0.785, 0.455, 0.731, 0.5, 0.688, 0.545, 0.673, 0.591, 0.679, 0.636, 0.685, 0.682, 0.681, 0.727, 0.67, 0.773, 0.663, 0.818, 0.664, 0.864, 0.672, 0.909, 0.685, 0.955, 0.7, 1.0], [0.45, 0.0, 0.469, 0.092, 0.512, 0.161, 0.572, 0.211, 0.637, 0.257, 0.704, 0.302, 0.771, 0.345, 0.834, 0.394, 0.885, 0.454, 0.929, 0.521, 0.983, 0.578, 1.057, 0.615, 1.138, 0.645, 1.202, 0.693, 1.245, 0.76, 1.285, 0.831, 1.336, 0.891, 1.394, 0.945, 1.45, 1.0], [0.585, 0.23, 0.624, 0.212, 0.664, 0.196, 0.704, 0.182, 0.742, 0.163, 0.774, 0.134, 0.803, 0.102, 0.836, 0.075], [0.842, 0.742, 0.809, 0.768, 0.771, 0.785, 0.73, 0.791, 0.688, 0.79, 0.648, 0.781, 0.607, 0.77], [0.767, 0.273, 0.784, 0.306, 0.785, 0.342, 0.789, 0.379, 0.8, 0.414, 0.793, 0.45, 0.783, 0.485], [0.685, 0.682, 0.651, 0.693, 0.615, 0.695, 0.581, 0.708, 0.546, 0.7, 0.518, 0.677]]

const SQRT3_2 = 0.866025
const ROWS: PatternLines = { angle: 0, gap: 1 }
const COLUMNS: PatternLines = { angle: 90, gap: 1 }

/**
 * The patterns there are, by name: the names are what is stored, and what is translated for
 * display. The first six were drawn by code of their own until 2.5, and draw as they did.
 */
export const PATTERNS: Record<string, PatternDefinition> = {
  Lines: { spacing: 100, angle: 45, finest: 5, lines: [ROWS], preview: 4 },
  Cross: { spacing: 150, angle: 45, finest: 10, lines: [ROWS, COLUMNS], preview: 3 },
  Concrete: { spacing: 150, angle: 0, finest: 30, tile: { u: [1, 0], v: [0, 1], strokes: CONCRETE }, preview: 1.4 },
  Aggregate: { spacing: 300, angle: 0, finest: 60, tile: { u: [1, 0], v: [0, 1], strokes: AGGREGATE }, preview: 1.2 },
  Gravel: { spacing: 250, angle: 0, finest: 50, tile: { u: [1, 0], v: [0, 1], strokes: GRAVEL }, preview: 1.2 },
  Sand: { spacing: 120, angle: 0, finest: 20, tile: { u: [1, 0], v: [0, 1], strokes: SAND }, preview: 2 },
  Earth: {
    spacing: 100,
    angle: 45,
    finest: 20,
    // Three short lines one way, three the other, in a checkerboard.
    tile: { u: [2, 0], v: [1, 1], strokes: [[0.1, 0.2, 0.9, 0.2], [0.1, 0.5, 0.9, 0.5], [0.1, 0.8, 0.9, 0.8], [1.2, 0.1, 1.2, 0.9], [1.5, 0.1, 1.5, 0.9], [1.8, 0.1, 1.8, 0.9]] },
    preview: 3,
  },
  Stone: { spacing: 100, angle: 45, finest: 10, lines: [ROWS, { angle: 0, origin: [0, 0.5], gap: 1, dashes: [0.3, -0.15] }], preview: 3},
  Steel: { spacing: 80, angle: 45, finest: 10, lines: [ROWS, { angle: 0, origin: [0, 0.3], gap: 1 }], preview: 3},
  Glass: { spacing: 300, angle: 0, finest: 50, tile: { u: [1, 0], v: [0.5, 0.5], strokes: [[0, 0.14, 0.14, 0], [0.06, 0.24, 0.24, 0.06], [0.17, 0.25, 0.25, 0.17]] }, preview: 2 },
  // Grain: two gentle waves together, each row out of step with the one before, so that they gather and part as the grain of timber does.
  Wood: { spacing: 40, angle: 0, finest: 8, tile: { u: [8, 0], v: [8 / 3, 1], strokes: [[0.0, 0.0, 0.25, 0.029, 0.5, 0.037, 0.75, 0.027, 1.0, 0.007, 1.25, -0.011, 1.5, -0.017, 1.75, -0.007, 2.0, 0.017, 2.25, 0.049, 2.5, 0.076, 2.75, 0.089, 3.0, 0.079, 3.25, 0.047, 3.5, -0.002, 3.75, -0.055, 4.0, -0.101, 4.25, -0.13, 4.5, -0.138, 4.75, -0.128, 5.0, -0.108, 5.25, -0.09, 5.5, -0.084, 5.75, -0.094, 6.0, -0.118, 6.25, -0.15, 6.5, -0.177, 6.75, -0.189, 7.0, -0.18, 7.25, -0.148, 7.5, -0.099, 7.75, -0.046, 8.0, -0.0]] }, preview: 6 },
  Zigzag: { spacing: 100, angle: 0, finest: 5, tile: { u: [1, 0], v: [0, 1], strokes: [[0, 1, 0.5, 0, 1, 1]] }, alongWall: true, preview: 3.5},
  // Short dashes on a staggered grid: a light speckle.
  Dots: { spacing: 120, angle: 0, finest: 40, tile: { u: [1, 0], v: [0.5, 1], strokes: [[-0.09, 0, 0.09, 0]] }, preview: 4 },
  // Boards eight widths long, their ends staggered from one row to the next.
  Planks: { spacing: 150, angle: 0, finest: 20, lines: [ROWS], tile: { u: [8, 0], v: [8 / 3, 1], strokes: [[0, 0, 0, 1]] }, preview: 8 },
  Tiles: { spacing: 300, angle: 0, finest: 20, lines: [ROWS, COLUMNS], preview: 3 },
  // Courses of stretchers, each three courses long, half a brick over from one course to the next.
  Bricks: { spacing: 75, angle: 0, finest: 15, lines: [ROWS], tile: { u: [3, 0], v: [1.5, 1], strokes: [[0, 0, 0, 1]] }, preview: 7},
  // Blocks four widths long, one along and one across; each draws its left side and its top, the rest being its neighbours'.
  Herringbone: { spacing: 80, angle: 45, finest: 15, tile: { u: [1, 1], v: [4, -4], strokes: [[0, 1, 0, 0, 4, 0], [4, 1, 4, -3, 5, -3]] }, preview: 7},
  // Squares of two bricks, laid one way and the other in turn.
  Basketweave: { spacing: 200, angle: 0, finest: 30, lines: [ROWS, COLUMNS], tile: { u: [2, 0], v: [1, 1], strokes: [[0, 0.5, 1, 0.5], [1.5, 0, 1.5, 1]] }, preview: 4 },
  // Each hexagon draws three of its sides, the other three being its neighbours'.
  Hexagons: { spacing: 100, angle: 0, finest: 20, tile: { u: [2 * SQRT3_2, 0], v: [SQRT3_2, 1.5], strokes: [[0, 1, -SQRT3_2, 0.5, -SQRT3_2, -0.5, 0, -1]] }, preview: 6 },
  Grass: { spacing: 400, angle: 0, finest: 80, tile: { u: [1, 0], v: [0, 1], strokes: GRASS }, preview: 1.2 },
  Marble: { spacing: 1600, angle: 0, finest: 300, tile: { u: [1, 0], v: [0, 1], strokes: MARBLE }, preview: 1.2 },
}

/** The names of the patterns there are, in the order they are offered. */
/**
 * Patterns that ship which are another one with other sizes: planks are rows of a length and a
 * course moved along, as bricks are; a grid is a cross-hatch, turned. They are that one (the owner's
 * choice: two patterns with the same parameters are one), offered once, and still draw as they did
 * where a drawing names them, shown as that pattern with their own sizes.
 */
export const PATTERN_ALIASES: Readonly<Record<string, string>> = { Planks: 'Bricks', Tiles: 'Cross' }

/** The pattern a kind is shown as: itself, or the one it is with other sizes (`PATTERN_ALIASES`). */
export const patternConcept = (kind: string): string => (Object.hasOwn(PATTERN_ALIASES, kind) ? PATTERN_ALIASES[kind] : kind)

/** The patterns offered, each once: those that ship, less those that are another with other sizes. */
export const HATCH_PATTERNS: readonly string[] = Object.keys(PATTERNS).filter((kind) => !Object.hasOwn(PATTERN_ALIASES, kind))

/** The definition of a pattern that ships, by its name; none for 'None', or a name this version does not know. */
export function patternDefinition(kind: string): PatternDefinition | undefined {
  return Object.hasOwn(PATTERNS, kind) ? PATTERNS[kind] : undefined
}

/** The finest one unit of a pattern is drawn, in mm. */
export const finestOf = (definition: PatternDefinition): number => definition.finest ?? definition.spacing / 20

/**
 * How many units across a small picture of a pattern shows: as much as holds about a dozen of its
 * strokes (a brick, a pebble, a hexagon), so that a tile of many small stones is shown close and
 * one of a single long plank from further away; for lines alone, four of them.
 */
export function previewOf(definition: PatternDefinition): number {
  if (definition.preview) return definition.preview
  const tile = definition.tile
  const area = tile ? Math.abs(tile.u[0] * tile.v[1] - tile.u[1] * tile.v[0]) : 0
  // A picture is 28 by 18: its height is 0.643 of its width.
  const span = tile && area > 0 && tile.strokes.length > 0 ? Math.sqrt((12 * area) / (0.643 * tile.strokes.length)) : 4 * Math.max(0, ...(definition.lines ?? []).map((family) => family.gap))
  return Math.min(40, Math.max(1, span))
}

/**
 * About how far apart the strokes of a pattern lie, in units: the gap between its lines, or for a
 * tile the side of the square each of its strokes has to itself, a stroke being one shape however
 * many segments it is drawn of (a pebble, a plank's end).
 */
export function patternPitch(definition: PatternDefinition): number {
  const gaps = (definition.lines ?? []).map((family) => family.gap)
  const tile = definition.tile
  const pieces = tile ? tile.strokes.length : 0
  const area = tile ? Math.abs(tile.u[0] * tile.v[1] - tile.u[1] * tile.v[0]) : 0
  const spread = pieces > 0 && area > 0 ? [Math.sqrt(area / pieces)] : []
  const all = [...gaps, ...spread].filter((value) => value > 0)
  return all.length > 0 ? Math.min(...all) : 1
}

/** The spacing in mm and the angle in degrees each pattern has when a fill does not say. */
export const PATTERN_DEFAULTS: Record<string, { spacing: number; angle: number }> = Object.fromEntries(Object.entries(PATTERNS).map(([kind, { spacing, angle }]) => [kind, { spacing, angle: angle ?? 0 }]))

/**
 * The finest each pattern is drawn, in mm a unit, whatever spacing it is given. It holds for every
 * shape alike, so that walls of one material carry one pattern, whatever their size. A zigzag is
 * laid across the thickness of thin insulation, and may be finer.
 */
export const PATTERN_FINEST: Record<string, number> = Object.fromEntries(Object.entries(PATTERNS).map(([kind, definition]) => [kind, finestOf(definition)]))

/**
 * What the strokes of one hatch were laid from, shared by all of them: its pattern, the size of one
 * unit as asked (no finer than the pattern's finest, and never widened, unlike the strokes over a
 * large shape), the degrees it is turned by and the point it is laid from, and how far apart its
 * strokes lie at that size, in mm. The canvas paints a hatch from it, by its tile, so that a pattern
 * is the same size over every shape, however large.
 */
export interface HatchLaid {
  definition: PatternDefinition
  step: number
  turn: number
  origin: Vec2
  pitch: number
}

/** The rectangle a pattern repeats by, in units of it: across, then down. */
export interface PatternPeriod {
  width: number
  height: number
}

const periods = new WeakMap<PatternDefinition, Map<number, PatternPeriod | null>>()

/**
 * The smallest rectangle, upright once the pattern is turned by `turn` degrees, that the pattern
 * repeats by, in units: painted once, a picture of it covers any shape. None when there is none
 * small enough (lines at an angle whose steps never meet again, a lattice turned off its axes):
 * then the pattern can only be drawn stroke by stroke.
 */
export function patternPeriod(definition: PatternDefinition, turn = 0): PatternPeriod | null {
  let known = periods.get(definition)
  if (!known) periods.set(definition, (known = new Map()))
  if (!known.has(turn)) known.set(turn, findPeriod(definition, turn))
  return known.get(turn)!
}

/** A pattern repeats over no more than this many units each way, and is tried at no more than this many steps of each length that may repeat it. */
const PERIOD_MOST = 64

function findPeriod(definition: PatternDefinition, turn: number): PatternPeriod | null {
  const [c, s] = turnOf(turn)
  const turned = ([x, y]: number[]): [number, number] => [x * c - y * s, x * s + y * c]
  const whole = (value: number) => Math.abs(value - Math.round(value)) < 1e-6
  const tile = definition.tile && definition.tile.strokes.length > 0 ? { u: turned(definition.tile.u), v: turned(definition.tile.v) } : undefined
  const det = tile ? tile.u[0] * tile.v[1] - tile.u[1] * tile.v[0] : 1
  if (tile && !(Math.abs(det) > 1e-9)) return null
  const families = (definition.lines ?? [])
    .filter((family) => family.gap > 0)
    .map((family) => {
      const [fc, fs] = turnOf(family.angle + turn)
      const period = (family.dashes ?? []).reduce((sum, length) => sum + Math.abs(length), 0)
      return { d: [fc, fs], n: [-fs, fc], gap: family.gap, shift: family.shift ?? 0, period }
    })
  if (!tile && families.length === 0) return null
  /** Whether the pattern moved by (x, y) lies on itself: its lattice by whole steps, each family of lines by whole gaps, their dashes by whole lengths. */
  const repeats = (x: number, y: number): boolean => {
    if (tile && (!whole((x * tile.v[1] - y * tile.v[0]) / det) || !whole((tile.u[0] * y - tile.u[1] * x) / det))) return false
    for (const { d, n, gap, shift, period } of families) {
      const lines = (x * n[0] + y * n[1]) / gap
      if (!whole(lines)) return false
      if (period > 0 && !whole((x * d[0] + y * d[1] - Math.round(lines) * shift) / period)) return false
    }
    return true
  }
  /** The shortest length along one axis that the pattern repeats by. */
  const along = (axis: 0 | 1): number | null => {
    const lengths: number[] = []
    if (tile) {
      for (let a = -12; a <= 12; a++) {
        for (let b = -12; b <= 12; b++) {
          const step = [a * tile.u[0] + b * tile.v[0], a * tile.u[1] + b * tile.v[1]]
          if (Math.abs(step[1 - axis]) < 1e-9 && step[axis] > 1e-9) lengths.push(step[axis])
        }
      }
    }
    for (const { d, n, gap, period } of families) {
      if (Math.abs(n[axis]) > 1e-9) lengths.push(gap / Math.abs(n[axis]))
      if (period > 0 && Math.abs(d[axis]) > 1e-9) lengths.push(period / Math.abs(d[axis]))
    }
    // Lines that all run along this axis, undashed: any length repeats them; a lattice with no step along it, none.
    if (lengths.length === 0) return tile ? null : 1
    const tried = [...new Set(lengths.flatMap((length) => Array.from({ length: PERIOD_MOST }, (_, k) => length * (k + 1))))].filter((length) => length <= PERIOD_MOST).sort((p, q) => p - q)
    return tried.find((length) => (axis === 0 ? repeats(length, 0) : repeats(0, length))) ?? null
  }
  const width = along(0)
  const height = along(1)
  return width && height ? { width, height } : null
}

/**
 * A hatch never draws more strokes than this over one shape; one so large that its pattern would
 * need more (a floor of hundreds of square metres) has its spacing widened to fit. Below it, the
 * spacing is the same for every shape.
 */
export const HATCH_LIMIT = 5000

/** The cosine and sine of an angle in degrees, exact on the quarter turns, so that lines across a pattern fall where lines along it do. */
function turnOf(degrees: number): [number, number] {
  const quarter = (((degrees % 360) + 360) % 360) / 90
  if (Number.isInteger(quarter)) return ([[1, 0], [0, 1], [-1, 0], [0, -1]] as [number, number][])[quarter]
  const r = (degrees * Math.PI) / 180
  return [Math.cos(r), Math.sin(r)]
}

const range = (values: number[]): [number, number] => [Math.min(...values), Math.max(...values)]

/**
 * A family of lines over a shape: `d` along them, `n` across, and where the shape lies along each.
 * `n` points to the right, or down for lines that run across, so that lines come in order from
 * left to right, or from the top down.
 */
function familyOver(family: PatternLines, local: { u: number; v: number }[]) {
  const [c, s] = turnOf(family.angle)
  const d = { u: c, v: s }
  const n = { u: -s, v: c }
  const flip = n.u < 0 || (n.u === 0 && n.v < 0)
  const [o0, o1] = family.origin ?? [0, 0]
  return {
    d,
    n,
    flip,
    origin: { u: o0, v: o1 },
    across: range(local.map((p) => n.u * p.u + n.v * p.v)),
    along: range(local.map((p) => d.u * p.u + d.v * p.v)),
  }
}

/**
 * The lattice points of a tile whose strokes may fall over a rectangle of the pattern, given as
 * [minU, maxU, minV, maxV] widened by how far the strokes reach from their tile; row by row of `v`,
 * and along `u` in each. Visits nothing, and returns false, for a lattice whose tiles have no area.
 */
function eachTile(tile: PatternTile, step: number, [x0, x1, y0, y1]: number[], visit: (i: number, j: number) => void): boolean {
  const [ux, uy] = [tile.u[0] * step, tile.u[1] * step]
  const [vx, vy] = [tile.v[0] * step, tile.v[1] * step]
  const det = ux * vy - uy * vx
  if (!(Math.abs(det) > 1e-6 * Math.hypot(ux, uy) * Math.hypot(vx, vy))) return false
  // The rows of v that meet the rectangle, from its corners in lattice coordinates.
  const js = [x0, x1].flatMap((x) => [y0, y1].map((y) => (ux * y - uy * x) / det))
  const [jFrom, jTo] = [Math.floor(Math.min(...js)), Math.ceil(Math.max(...js))]
  if (jTo - jFrom > 4 * HATCH_LIMIT) return false
  for (let j = jFrom; j <= jTo; j++) {
    // Along that row, the tiles whose corner lies in the rectangle, on each axis u has a part on.
    let [lo, hi] = [-Infinity, Infinity]
    for (const [w, a, b] of [[ux, x0 - j * vx, x1 - j * vx], [uy, y0 - j * vy, y1 - j * vy]]) {
      if (Math.abs(w) < 1e-12) {
        if (a > 1e-9 || b < -1e-9) [lo, hi] = [1, 0]
        continue
      }
      const [p, q] = w > 0 ? [a / w, b / w] : [b / w, a / w]
      lo = Math.max(lo, Math.ceil(p - 1e-9))
      hi = Math.min(hi, Math.floor(q + 1e-9))
    }
    for (let i = lo; i <= hi; i++) visit(i, j)
  }
  return true
}

/**
 * The strokes of a pattern covering a shape, as pairs of points, before they are clipped to it, at a
 * spacing and an angle. `drawn` is told the size one unit was drawn at, in mm: no finer than the
 * pattern's finest, and widened over a shape too large for its strokes, so not always the spacing asked;
 * and what the hatch was laid from (`laid`), at the size asked.
 */
export function hatchStrokes(shape: Vec2[], definition: PatternDefinition, params: { spacing: number; angle: number }, frame: Transform, drawn?: { step: number; laid?: HatchLaid }): [Vec2, Vec2][] {
  if (shape.length < 3 || !(params.spacing > 0)) return []
  const turn = (((frame.rotation ?? 0) + params.angle) * Math.PI) / 180
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  // The pattern is laid out from the frame, in its own direction: u along its rows, v down them.
  const local = shape.map((p) => ({ u: (p.x - frame.x) * cos + (p.y - frame.y) * sin, v: -(p.x - frame.x) * sin + (p.y - frame.y) * cos }))
  const world = (u: number, v: number): Vec2 => ({ x: frame.x + u * cos - v * sin, y: frame.y + u * sin + v * cos })
  const [minU, maxU] = range(local.map((p) => p.u))
  const [minV, maxV] = range(local.map((p) => p.v))
  const families = (definition.lines ?? []).filter((family) => family.gap > 0).map((family) => ({ family, ...familyOver(family, local) }))
  const tile = definition.tile
  // How far the strokes of a tile reach from its corner, and the box of each.
  const boxes = (tile?.strokes ?? []).map((stroke) => {
    const xs = stroke.filter((_, k) => k % 2 === 0)
    const ys = stroke.filter((_, k) => k % 2 === 1)
    return [...range(xs), ...range(ys)]
  })
  const reach = boxes.length > 0 ? [Math.min(...boxes.map((b) => b[0])), Math.max(...boxes.map((b) => b[1])), Math.min(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))] : [0, 0, 0, 0]
  const near = (step: number) => [minU - reach[1] * step, maxU - reach[0] * step, minV - reach[3] * step, maxV - reach[2] * step]
  const pieces = (tile?.strokes ?? []).reduce((sum, stroke) => sum + Math.max(0, stroke.length / 2 - 1), 0)

  /** How many strokes the pattern draws over the shape with one unit `step` mm long: never fewer than it will. */
  const count = (step: number): number => {
    let total = 0
    for (const { family, across, along } of families) {
      const lines = (across[1] - across[0]) / (family.gap * step) + 2
      const period = (family.dashes ?? []).reduce((sum, length) => sum + Math.abs(length), 0) * step
      const dashes = family.dashes && period > 0 ? ((along[1] - along[0]) / period + 2) * family.dashes.filter((length) => length >= 0).length : 1
      total += lines * dashes
    }
    if (tile && pieces > 0) {
      let tiles = 0
      if (!eachTile(tile, step, near(step), () => tiles++)) return Infinity
      total += tiles * pieces
    }
    return total
  }
  const asked = Math.max(finestOf(definition), params.spacing * (frame.scale ?? 1))
  if (drawn) drawn.laid = { definition, step: asked, turn: (frame.rotation ?? 0) + params.angle, origin: { x: frame.x, y: frame.y }, pitch: patternPitch(definition) * asked }
  let step = asked
  for (let widened = 0; count(step) > HATCH_LIMIT; widened++) {
    if (widened > 60) return []
    step *= 2
  }
  if (drawn) drawn.step = step

  const strokes: [Vec2, Vec2][] = []
  for (const { family, d, n, flip, origin, across, along } of families) {
    const gap = family.gap * step
    const start = (n.u * origin.u + n.v * origin.v) * step
    const lines: number[] = []
    for (let k = Math.ceil((across[0] - start) / gap); start + k * gap <= across[1]; k++) lines.push(k)
    if (flip) lines.reverse()
    const dashes = family.dashes?.map((length) => length * step)
    const period = dashes?.reduce((sum, length) => sum + Math.abs(length), 0) ?? 0
    // A dash of no length is a dot, drawn as a dash a tenth of the gap long, so that it shows.
    const dot = Math.min(gap, period) * 0.1
    for (const k of lines) {
      // A point of line k, `t` along it.
      const at = (t: number) => world(n.u * (start + k * gap) + d.u * t, n.v * (start + k * gap) + d.v * t)
      if (!dashes || period <= 0) {
        strokes.push([at(along[0]), at(along[1])])
        continue
      }
      const base = (d.u * origin.u + d.v * origin.v) * step + k * (family.shift ?? 0) * step
      for (let from = base + Math.floor((along[0] - base) / period) * period; from < along[1]; ) {
        for (const length of dashes) {
          if (length === 0 && from >= along[0] && from <= along[1]) strokes.push([at(from - dot / 2), at(from + dot / 2)])
          else if (length > 0 && from + length > along[0] && from < along[1]) strokes.push([at(from), at(from + length)])
          from += Math.abs(length)
        }
      }
    }
  }
  if (tile && pieces > 0) {
    // A tile's strokes, from its corner at (i, j); each only where its box meets the shape's: overlaps
    // it, or for a box flat on that axis, lies within it, edges included.
    const meets = (lo: number, hi: number, min: number, max: number) => (hi > lo ? hi > min && lo < max : lo >= min && lo <= max)
    eachTile(tile, step, near(step), (i, j) => {
      const ou = (i * tile.u[0] + j * tile.v[0]) * step
      const ov = (i * tile.u[1] + j * tile.v[1]) * step
      tile.strokes.forEach((stroke, s) => {
        const [bx0, bx1, by0, by1] = boxes[s]
        if (!meets(ou + bx0 * step, ou + bx1 * step, minU, maxU) || !meets(ov + by0 * step, ov + by1 * step, minV, maxV)) return
        for (let k = 2; k + 1 < stroke.length; k += 2) strokes.push([world(ou + stroke[k - 2] * step, ov + stroke[k - 1] * step), world(ou + stroke[k] * step, ov + stroke[k + 1] * step)])
      })
    })
  }
  return strokes
}

/**
 * How far the ends of a stroke of a tile may move as it is turned about its middle to lie along its
 * lattice, in units of the pattern: half a millimetre at the usual spacing of the stones, which
 * nobody sees on paper.
 */
const LATTICE_SLACK = 0.003
/** The longest step along the lattice tried for a stroke, in tiles each way. */
const LATTICE_REACH = 24

const asLines = new WeakMap<PatternDefinition, PatternLines[] | null>()

/**
 * A pattern as families of lines alone, as a .pat file and a DXF hatch describe one: its lines as
 * they are, and each stroke of its tile as a dashed line along the lattice, one dash a tile, which
 * draws the stroke again in every tile. A stroke that runs along no direction of the lattice (the
 * stones and grains, scattered at any angle) is turned about its middle onto a near one, its ends
 * moved no further than `LATTICE_SLACK`; null when one would have to be moved further, or the
 * tiles have no area.
 */
export function patternAsLines(definition: PatternDefinition): PatternLines[] | null {
  const known = asLines.get(definition)
  if (known !== undefined) return known
  const lines = findLines(definition)
  asLines.set(definition, lines)
  return lines
}

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b))

function findLines(definition: PatternDefinition): PatternLines[] | null {
  const lines: PatternLines[] = (definition.lines ?? []).filter((family) => family.gap > 0)
  const tile = definition.tile
  if (!tile) return lines
  const [ux, uy, vx, vy] = [tile.u[0], tile.u[1], tile.v[0], tile.v[1]]
  const det = ux * vy - uy * vx
  if (!(Math.abs(det) > 1e-9)) return null
  const steps: { i: number; j: number; x: number; y: number; length: number }[] = []
  for (let i = -LATTICE_REACH; i <= LATTICE_REACH; i++) {
    for (let j = -LATTICE_REACH; j <= LATTICE_REACH; j++) {
      if ((i === 0 && j === 0) || gcd(i, j) !== 1) continue
      const [x, y] = [i * ux + j * vx, i * uy + j * vy]
      steps.push({ i, j, x, y, length: Math.hypot(x, y) })
    }
  }
  steps.sort((a, b) => a.length - b.length)
  for (const stroke of tile.strokes) {
    for (let k = 2; k + 1 < stroke.length; k += 2) {
      const [px, py, qx, qy] = [stroke[k - 2], stroke[k - 1], stroke[k], stroke[k + 1]]
      const long = Math.hypot(qx - px, qy - py)
      if (long < 1e-9) continue
      // The shortest step of the lattice along the stroke, else the shortest near enough to it.
      const off = (step: (typeof steps)[number]) => {
        const dot = (step.x * (qx - px) + step.y * (qy - py)) / (step.length * long)
        return dot <= 0 ? Infinity : Math.abs(Math.atan2(Math.abs(step.x * (qy - py) - step.y * (qx - px)) / (step.length * long), dot))
      }
      const step = steps.find((each) => off(each) < 1e-9) ?? steps.find((each) => (off(each) * long) / 2 <= LATTICE_SLACK)
      if (!step) return null
      // The next line of the family is one more step of the lattice across: (k, l) with i l - j k = 1.
      const [, a, b] = euclid(step.i, step.j)
      let [mx, my] = [-b * ux + a * vx, -b * uy + a * vy]
      const [dx, dy] = [step.x / step.length, step.y / step.length]
      let gap = -dy * mx + dx * my
      if (gap < 0) [mx, my, gap] = [-mx, -my, -gap]
      const along = dx * mx + dy * my
      const shift = along - Math.floor(along / step.length) * step.length
      const drawn = Math.min(long, step.length)
      // Turned about its middle, it starts half its length back from there.
      const [cx, cy] = [(px + qx) / 2, (py + qy) / 2]
      lines.push({
        angle: (Math.atan2(dy, dx) * 180) / Math.PI,
        origin: [cx - (dx * long) / 2, cy - (dy * long) / 2],
        gap,
        ...(shift > 1e-9 && step.length - shift > 1e-9 ? { shift } : {}),
        ...(drawn < step.length - 1e-9 ? { dashes: [drawn, -(step.length - drawn)] } : {}),
      })
    }
  }
  return lines
}

/** [g, x, y] with a x + b y = g, the greatest common divisor of a and b. */
function euclid(a: number, b: number): [number, number, number] {
  if (b === 0) return a < 0 ? [-a, -1, 0] : [a, 1, 0]
  const [g, x, y] = euclid(b, a % b)
  return [g, y, x - Math.trunc(a / b) * y]
}
