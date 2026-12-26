import { applyTransform, pointInPolygon, sub, type Transform, type Vec2 } from './geometry'
import { transformPrimitive, type Primitive } from './primitives'
import type { ParamDef, Registry } from './registry'
import type { Modifier, Node } from './schema'
import { hatchStrokes, PATTERNS, patternDefinition, patternPitch, type HatchLaid } from './patterns'
import { fillDefinition } from './pattern-families'

/**
 * A modifier changes how a node is drawn without changing the node: it takes the primitives the
 * node would draw and returns others. A node's modifiers apply one after the other, in the order
 * of its list, each working on what the one before produced; a group's or an instance's apply to
 * everything it holds, after the modifiers of the things inside.
 *
 * A modifier is pure: it sees primitives and its own parameters, never the document.
 */
export interface ModifierKind {
  type: string
  label: string
  description?: string
  params: ParamDef[]
  /**
   * `frame` places the modifier on the drawing: positions among the parameters are relative to
   * it. Moving, turning or scaling the node moves the frame, so no kind has to know how.
   */
  apply(prims: Primitive[], params: Record<string, any>, frame: Transform): Primitive[]
  /** The outline, in drawing coordinates, an editor can show and let the user drag, if the kind has one. */
  outline?(params: Record<string, any>, frame: Transform): Vec2[]
  /**
   * Offered only on views (an elevation, a section, a 3D view, a plan view), and read by the view
   * when it chooses what to show, before anything is drawn: its `apply` leaves the drawing as it is.
   */
  views?: boolean
}

const ORIGIN: Transform = { x: 0, y: 0 }

/** The corners of a crop, clockwise from its frame's origin. */
export function cropOutline(params: Record<string, any>, frame: Transform = ORIGIN): Vec2[] {
  const { width, height } = params
  return [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ].map((p) => applyTransform(p, frame))
}

/**
 * Shows only what lies inside a rectangle. Nothing is cut: every primitive is given the rectangle
 * as a clip outline, which renderers honour (and which the DXF export cuts lines against).
 */
export const cropModifier: ModifierKind = {
  type: 'crop',
  label: 'Crop',
  description: 'Shows only the part inside a rectangle.',
  params: [
    { key: 'width', label: 'Width', type: 'number', default: 1000, unit: 'length' },
    { key: 'height', label: 'Height', type: 'number', default: 1000, unit: 'length' },
  ],
  apply: (prims, params, frame) => {
    const outline = cropOutline(params, frame)
    return prims.map((prim) => ({ ...prim, clip: [...(prim.clip ?? []), outline] }))
  },
  outline: cropOutline,
}

export const HATCH_INK = '#9aa3b2'
/** The weight of a pattern's strokes, in screen pixels, when it does not say. */
export const HATCH_WEIGHT = 0.6

/**
 * The strokes of a fill pattern over one closed shape, before they are cut to it. The pattern is
 * laid from the origin of the drawing, so shapes side by side (the walls around a room) carry it
 * as one, without a break where they meet; or from `frame`, turned with it, as the layers of a
 * wall lay theirs along the wall.
 */
export function patternStrokes(shape: Vec2[], pattern: { kind: string; spacing?: number; angle?: number; family?: Record<string, unknown> }, frame: Transform = ORIGIN, drawn?: { step: number; laid?: HatchLaid }): [Vec2, Vec2][] {
  const usual = fillDefinition(pattern)
  if (!usual || shape.length < 3) return []
  // Its own sizes, when it carries them; a preset's, which a fill of a drawing made before may still scale or turn.
  const own = pattern.family !== undefined && usual !== patternDefinition(pattern.kind)
  return hatchStrokes(shape, usual, { spacing: own ? usual.spacing : (pattern.spacing ?? usual.spacing), angle: own ? (usual.angle ?? 0) : (pattern.angle ?? usual.angle ?? 0) }, frame, drawn)
}

/** The strokes of the hatch modifier over a shape: one of the patterns that ship, since a modifier never reads the drawing. */
function strokesOfModifier(shape: Vec2[], params: Record<string, any>, frame: Transform, drawn?: { step: number; laid?: HatchLaid }): [Vec2, Vec2][] {
  const definition = patternDefinition(String(params.pattern))
  return definition ? hatchStrokes(shape, definition, { spacing: Number(params.spacing), angle: Number(params.angle) || 0 }, frame, drawn) : []
}

/**
 * Covers every closed shape of what it is given with a pattern of strokes: plain lines, floor
 * boards, or tiles. The strokes are clipped to the shape they cover, so nothing is cut and the
 * pattern follows the shape when it changes, as a room's floor does when its walls move.
 */
export const hatchModifier: ModifierKind = {
  type: 'hatch',
  label: 'Hatch',
  description: 'Covers closed shapes with a pattern: lines, materials, floor boards or tiles.',
  params: [
    { key: 'pattern', label: 'Pattern', type: 'string', default: 'Lines', options: Object.keys(PATTERNS) },
    { key: 'spacing', label: 'Spacing', type: 'number', default: 150, unit: 'length' },
    { key: 'angle', label: 'Angle', type: 'number', default: 0, unit: 'angle' },
  ],
  apply: (prims, params, frame) => [
    ...prims,
    ...prims.flatMap((prim): Primitive[] => {
      if (prim.kind !== 'path' || !prim.closed || prim.points.length < 3) return []
      const clip = [...(prim.clip ?? []), prim.points]
      const definition = patternDefinition(String(params.pattern))
      const drawn: { step: number; laid?: HatchLaid } = { step: 0 }
      const strokes = strokesOfModifier(prim.points, params, frame, drawn)
      // How far apart its strokes lie as drawn, which is not always the spacing asked.
      const pitch = definition && drawn.step > 0 ? patternPitch(definition) * drawn.step : undefined
      return strokes.map((points): Primitive => ({ kind: 'path', points, stroke: HATCH_INK, strokeWidth: HATCH_WEIGHT, texture: true, ...(pitch ? { pitch } : {}), ...(drawn.laid ? { hatch: drawn.laid } : {}), backdrop: prim.backdrop, clip }))
    }),
  ],
}

/** A repeat never draws more copies than this, whatever is typed. */
const MAX_COPIES = 400

/**
 * Draws what it is given again and again at a steady step: a row of copies, or rows and columns.
 * The copies are drawn, not made: they are one object, and follow it when it changes.
 */
export const arrayModifier: ModifierKind = {
  type: 'array',
  label: 'Repeat',
  description: 'Draws copies at a steady step: in a row, or in rows and columns.',
  params: [
    { key: 'count', label: 'Across', type: 'number', default: 3 },
    { key: 'dx', label: 'Step across', type: 'number', default: 1000, unit: 'length' },
    { key: 'rows', label: 'Rows', type: 'number', default: 1 },
    { key: 'dy', label: 'Step down', type: 'number', default: 1000, unit: 'length' },
  ],
  apply: (prims, params, frame) => {
    const whole = (value: unknown) => Math.max(1, Math.round(Number(value) || 1))
    const columns = Math.min(whole(params.count), MAX_COPIES)
    const rows = Math.min(whole(params.rows), Math.max(1, Math.floor(MAX_COPIES / columns)))
    // The steps turn and scale with the object, so a turned row stays a row of the object.
    const origin = applyTransform({ x: 0, y: 0 }, frame)
    const across = sub(applyTransform({ x: Number(params.dx) || 0, y: 0 }, frame), origin)
    const down = sub(applyTransform({ x: 0, y: Number(params.dy) || 0 }, frame), origin)
    const out: Primitive[] = []
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const by = { x: across.x * column + down.x * row, y: across.y * column + down.y * row }
        out.push(...(row === 0 && column === 0 ? prims : prims.map((prim) => transformPrimitive(prim, by))))
      }
    }
    return out
  },
}

/**
 * The layers a view shows: each as on the plan until set otherwise in the view, shown or hidden
 * (`params.layers`, by layer id, only those that differ). It changes nothing drawn: the view reads it
 * when it chooses what to show (`viewLayers`), so that a 3D view can show the furniture the plan
 * hides, or an elevation leave out the notes of a layer the plan shows.
 */
export const layersModifier: ModifierKind = {
  type: 'layers',
  label: 'Layers',
  description: 'Shows, fades or hides layers in this view only; the others are shown as on the plan.',
  params: [],
  apply: (prims) => prims,
  views: true,
}

/**
 * Which levels a view shows (the owner's choice, December 2026: in the list of modifiers, as layers
 * are, rather than as properties of the view): on a page that has levels, the other levels than
 * the one the view is on, each named (`params.levels`, by level id, true for one shown), the others
 * left out, in an elevation or a section (`viewLevels`) as in a 3D view. A 3D view, the other levels than the one it
 * stands on (`levelModifier`): each also seen through (a number, how opaque), what they show of what
 * they hold, their ceilings and roofs, their plans laid on their floors, and how far apart the levels
 * are spread (`levelsShown`). Like `layersModifier`, it changes nothing drawn: the view reads it.
 */
export const levelsModifier: ModifierKind = {
  type: 'levels',
  label: 'Visibility of other levels',
  description: 'Which other levels of the building this view shows, solid or seen through, what they show of what they hold, and how far apart.',
  params: [],
  apply: (prims) => prims,
  views: true,
}

/**
 * What a 3D view shows of the level it stands on (`levelsShown`): what of what it holds, its
 * ceilings and roofs, its plan laid on its floor. Apart from `levelsModifier`, which says the other
 * levels, so that each is set, kept and switched off alone (the owner's choice). Read by the view too.
 */
export const levelModifier: ModifierKind = {
  type: 'level',
  label: 'Visibility of the current level',
  description: 'What this view shows of the level it stands on: which elements, its ceilings and roofs, its plan laid on its floor.',
  params: [],
  apply: (prims) => prims,
  views: true,
}

/** The modifiers every drawing can use, whatever extensions are in use. */
export const BUILT_IN_MODIFIERS: ReadonlyMap<string, ModifierKind> = new Map([
  [cropModifier.type, cropModifier],
  [hatchModifier.type, hatchModifier],
  [arrayModifier.type, arrayModifier],
  [layersModifier.type, layersModifier],
  [levelsModifier.type, levelsModifier],
  [levelModifier.type, levelModifier],
])

/** The layers a view's Layers modifier, switched on, sets, by id: true, false, or 'faded'. */
function layersSet(view: Pick<Node, 'modifiers'>): Record<string, unknown> | undefined {
  const modifier = view.modifiers?.find((m) => m.type === layersModifier.type && m.enabled !== false)
  const set = modifier?.params?.layers
  return set && typeof set === 'object' ? (set as Record<string, unknown>) : undefined
}

/**
 * How each layer a view sets is shown there, by layer id: from its Layers modifier, switched on. None
 * when it sets none: every layer as on the plan. A layer faded there (`'faded'`) is shown: only a plan
 * view draws it faded (`viewFadedLayers`); elsewhere, as a version that does not know the value
 * would, it is shown whole.
 */
export function viewLayers(view: Pick<Node, 'modifiers'>): Readonly<Record<string, boolean>> | undefined {
  const set = layersSet(view)
  if (!set) return undefined
  const out: Record<string, boolean> = {}
  for (const [id, shown] of Object.entries(set)) if (typeof shown === 'boolean') out[id] = shown
  else if (shown === 'faded') out[id] = true
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * The layers a plan view draws faded, light grey under what it shows whole (`'faded'` in its Layers
 * modifier): the furniture on the plan of the lighting designer, read without hiding its symbols
 * (spec of the experts, §9.4).
 */
export function viewFadedLayers(view: Pick<Node, 'modifiers'>): ReadonlySet<string> {
  const set = layersSet(view)
  return new Set(set ? Object.keys(set).filter((id) => set[id] === 'faded') : [])
}

/**
 * The other levels an elevation or a section shows, by id: those its `levelsModifier`, switched on,
 * names (true, or a number over 0, as a 3D view's are; it draws none seen through). None when it has
 * none (the owner's choice, December 2026, as for a 3D view): a view shows the level it is on alone,
 * so that a level's plan moved with its views leaves them as they were, and a level added later
 * changes no view already drawn.
 */
export function viewLevels(view: Pick<Node, 'modifiers'>): ReadonlySet<string> {
  const modifier = onOf(view, levelsModifier)
  return new Set(modifier ? Object.keys(levelsShown({ modifiers: [modifier] }).fades) : [])
}

/** What a level of a 3D view shows (`levelsShown`): what it holds, by category (null: all), its ceilings and roofs, its plan laid on its floor. */
export interface LevelLook {
  shows: readonly string[] | null
  ceilings: boolean
  plans: boolean
}

/** What a 3D view shows of the levels of its building (`levelModifier`, `levelsModifier`). */
export interface LevelsShown {
  /** How opaque it shows each other level it names, by id: 0 not at all, 1 solid, between seen through. One it does not name, not at all. */
  fades: Readonly<Record<string, number>>
  /** The level it stands on (`levelModifier`), and the others (`levelsModifier`). */
  own: LevelLook
  others: LevelLook
  /** How far apart it spreads the levels, in mm. */
  spread: number
}

/** A level as a view shows it when nothing says otherwise: all it holds, closed, no plan laid. */
const WHOLE: LevelLook = { shows: null, ceilings: true, plans: false }

/**
 * What a 3D view shows with neither modifier, or both switched off: the level it stands on alone,
 * whole and closed, as built. The others are shown only once named (the owner's choice): a view
 * drawn on a plan stays as it was when levels are added to the building later.
 */
export const LEVEL_ALONE: LevelsShown = { fades: {}, own: WHOLE, others: WHOLE, spread: 0 }

/** What of a level a modifier's `shows`, `ceilings` and `plans` say (as in a file: anything); what they leave out, as when nothing says. */
function lookIn(value: Record<string, unknown>): LevelLook {
  const shows = value.shows === null ? null : Array.isArray(value.shows) ? value.shows.slice(0, 20).filter((one): one is string => typeof one === 'string') : WHOLE.shows
  return { shows, ceilings: typeof value.ceilings === 'boolean' ? value.ceilings : WHOLE.ceilings, plans: typeof value.plans === 'boolean' ? value.plans : WHOLE.plans }
}

/** A view's modifier of `kind`, switched on. */
const onOf = (view: Pick<Node, 'modifiers'>, kind: ModifierKind) => view.modifiers?.find((m) => m.type === kind.type && m.enabled !== false)

/**
 * What a 3D view shows of the levels of its building, from two modifiers switched on:
 * `levelModifier` for the level it stands on (`shows`, `ceilings`, `plans`; each only taking away
 * from the whole level), `levelsModifier` for the others (`levels`, by id, true or 1 for a level
 * shown solid, a number under 1 for one seen through, as opaque as it says, false, 0 or not named
 * for one left out; `shows`, `ceilings`, `plans`; `spread`). Read as a file gives them: anything
 * else is left out.
 */
export function levelsShown(view: Pick<Node, 'modifiers'>): LevelsShown {
  const mine = onOf(view, levelModifier)?.params
  const theirs = onOf(view, levelsModifier)?.params
  if (!mine && !theirs) return LEVEL_ALONE
  const fades: Record<string, number> = {}
  if (theirs?.levels && typeof theirs.levels === 'object') {
    for (const [id, value] of Object.entries(theirs.levels as Record<string, unknown>).slice(0, 1000)) {
      if (value === true) fades[id] = 1
      else if (typeof value === 'number' && Number.isFinite(value) && value > 0) fades[id] = Math.min(1, value)
    }
  }
  const spread = typeof theirs?.spread === 'number' && Number.isFinite(theirs.spread) ? Math.min(1e5, Math.max(0, theirs.spread)) : 0
  return { fades, own: mine ? lookIn(mine) : WHOLE, others: theirs ? lookIn(theirs) : WHOLE, spread }
}

export const modifierKind = (registry: Registry, type: string): ModifierKind | undefined => registry.modifiers.get(type) ?? BUILT_IN_MODIFIERS.get(type)

/** Every modifier kind available: the built-in ones, then those of the extensions in use. */
export const modifierKinds = (registry: Registry): ModifierKind[] => [...BUILT_IN_MODIFIERS.values(), ...registry.modifiers.values()]

/** The parameters of a modifier completed with its kind's defaults. */
export function modifierParams(kind: ModifierKind, params: Record<string, unknown> = {}): Record<string, any> {
  const out: Record<string, unknown> = {}
  for (const p of kind.params) {
    const value = params[p.key]
    out[p.key] = typeof value === typeof p.default && (!p.options || p.options.includes(value as string)) ? value : p.default
  }
  return out
}

/**
 * Runs a node's modifiers over its primitives, in order. One that is switched off, or whose kind
 * is not known here (its extension is not installed), is skipped and left in the document.
 */
export function applyModifiers(node: Node, prims: Primitive[], registry: Registry): Primitive[] {
  let out = prims
  for (const modifier of node.modifiers ?? []) {
    if (modifier.enabled === false) continue
    const kind = modifierKind(registry, modifier.type)
    if (kind) out = kind.apply(out, modifierParams(kind, modifier.params), modifier.frame ?? ORIGIN)
  }
  return out
}

/** Whether a modifier has no place on the drawing: one of a view's (`views`), which says what it shows, its frame meaning nothing. */
export const placeless = (modifier: Modifier): boolean => BUILT_IN_MODIFIERS.get(modifier.type)?.views === true

/** The patch that carries a node's modifiers along when the node is moved by `d`, or nothing when it has none to carry. */
export function movedModifiers(node: Node, d: Vec2): { modifiers?: Modifier[] } {
  if (!node.modifiers?.some((m) => !placeless(m))) return {}
  return { modifiers: node.modifiers.map((m) => (placeless(m) ? m : { ...m, frame: { ...m.frame, x: (m.frame?.x ?? 0) + d.x, y: (m.frame?.y ?? 0) + d.y } })) }
}

/**
 * The part of a segment that lies inside a convex outline, or null when none does. Used where a
 * clip outline cannot be left to the renderer, as in DXF.
 */
export function clipSegment(a: Vec2, b: Vec2, outline: Vec2[]): [Vec2, Vec2] | null {
  const cross = (u: Vec2, v: Vec2) => u.x * v.y - u.y * v.x
  // Which side is inside depends on the way round the outline is listed.
  let area = 0
  outline.forEach((p, i) => (area += cross(p, outline[(i + 1) % outline.length])))
  const side = area >= 0 ? 1 : -1
  const d = sub(b, a)
  let from = 0
  let to = 1
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]
    const edge = sub(outline[(i + 1) % outline.length], p)
    const inside = cross(edge, sub(a, p)) * side
    const towards = cross(edge, d) * side
    if (Math.abs(towards) < 1e-12) {
      if (inside < 0) return null
      continue
    }
    const t = -inside / towards
    if (towards > 0) from = Math.max(from, t)
    else to = Math.min(to, t)
    if (from > to) return null
  }
  return [
    { x: a.x + d.x * from, y: a.y + d.y * from },
    { x: a.x + d.x * to, y: a.y + d.y * to },
  ]
}

/**
 * The parts of a segment that lie inside an outline of any shape, hollow corners included: it is
 * cut wherever it crosses the outline, and the pieces whose middle is inside are kept.
 */
export function segmentsInside(a: Vec2, b: Vec2, outline: Vec2[]): [Vec2, Vec2][] {
  const d = sub(b, a)
  const cuts = [0, 1]
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]
    const edge = sub(outline[(i + 1) % outline.length], p)
    const denominator = d.x * edge.y - d.y * edge.x
    if (Math.abs(denominator) < 1e-12) continue
    const between = sub(p, a)
    const t = (between.x * edge.y - between.y * edge.x) / denominator
    const u = (between.x * d.y - between.y * d.x) / denominator
    if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t)
  }
  cuts.sort((p, q) => p - q)
  const point = (t: number): Vec2 => ({ x: a.x + d.x * t, y: a.y + d.y * t })
  const pieces: [Vec2, Vec2][] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    if (cuts[i + 1] - cuts[i] < 1e-9 || !pointInPolygon(point((cuts[i] + cuts[i + 1]) / 2), outline)) continue
    // Pieces that touch end to end are one piece.
    const last = pieces[pieces.length - 1]
    if (last && Math.abs(cuts[i] - (last as any).to) < 1e-9) {
      last[1] = point(cuts[i + 1])
      ;(last as any).to = cuts[i + 1]
    } else {
      const piece: [Vec2, Vec2] = [point(cuts[i]), point(cuts[i + 1])]
      ;(piece as any).to = cuts[i + 1]
      pieces.push(piece)
    }
  }
  return pieces.map(([from, to]) => [from, to])
}
