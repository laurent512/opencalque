import { add, ceilingKind, circuitOf, CONTROL, DEFAULT_WALL_HEIGHT, turnViewPatch, viewTurn, MOSAIC_COLUMNS, MOSAIC_MAX_COLUMNS, MOSAIC_MAX_ROWS, MOSAIC_MAX_SPAN, SHADE_FILL, SUNLIT_FILL, sheetScaleAt, viewScale, type NodeOf, type Document, drawnSolid, type LinkedDef, frameGrips, heightInPlace, heightOf, isOfSheets, levelCeiling, planWallHeight, rootOf, shapeMeasure, slabThickness, type Node, norm, OBJECT_FILL, type Op, type ParametricKind, portsOf, propsInPlace, resizeFrame, resizePatch, scale, sub, TAG_FIELDS, TEXT_FIELDS, type Pattern, type Remark, type WorkedDef } from '@opencalque/core'
import { msg, t } from '../../i18n'
import { registry } from '../../extensions'
import { frameShown } from '../../perspective/seen'
import { takesCircuit } from '../../actions/circuits'

/* The fields of the Properties panel, by type of object: which properties are shown, under which heading, as what kind of field. */

export interface Option {
  value: string
  label: string
  /** Shown, not to be chosen: what a choice says it is when none of the others is (Custom). */
  disabled?: boolean
}

export interface FieldSpec {
  /** Property path, one or two levels deep: "x", "a.x", "props.width", "style.stroke". */
  path: string
  label: string
  /**
   * 'dash' is a checkbox standing for a dash pattern; 'opacity' a slider from 0 to 1, shown as a
   * percentage; 'fill' what covers the inside of a shape, `style.fill` and `style.pattern` together.
   */
  type: 'number' | 'string' | 'boolean' | 'color' | 'dash' | 'weight' | 'fill' | 'opacity' | 'list' | 'stroke'
  /** Heading the field appears under. Defaults to "Geometry". */
  section?: string
  /** Shown when the property is unset. */
  fallback?: number | string | boolean
  /** Allowed values of a string property, shown as a dropdown. An empty value means unset. */
  options?: Option[]
  /** A text that may run over several lines. */
  multiline?: boolean
  /** The number is a length in mm, edited in the user's unit. */
  length?: boolean
  /** The number is an angle in degrees, which its box says. */
  angle?: boolean
  /** For what has no row, said beside the heading: how (`WorkedDef.aside`). */
  aside?: string
  /** What is wrong with it as it is, said from a mark beside it (`WorkedDef.warn`). */
  warn?: (node: Node, doc: Document) => Remark[]
  /** The most the number can be, from 0 up (a stair's nosing, `WorkedDef.max`). */
  max?: number
  /** The number is a percentage, set with a slider and kept from 0 to 100 (`PercentField`). */
  percent?: boolean
  /** The property may be cleared by emptying the field. */
  optional?: boolean
  /** For a number with no fallback: what it means unset, written faint in the empty field. Dragged with Alt, it starts from 0. */
  empty?: string
  /** For an optional number: what it is when it has none of its own (a wall's height, its level's or its page's), written faint in the empty field and dragged from with Alt. */
  implied?: (node: Node, doc: Document) => number | undefined
  /**
   * For an optional number taken from its level when it has none of its own (`implied`): an Auto
   * button beside it, lit while it is so, which a click puts back, and whose tooltip says what it
   * follows (`tied`, the level's `field` set; `untied`, the level's not set; `alone`, on no level)
   * and goes to the level to change it there (`go`). The texts may say {level} and {value}.
   */
  auto?: { field: 'slab' | 'ceiling'; tied: string; untied?: string; alone: string; go: string }
  /** For a color: what an unset value means, e.g. "from layer". */
  unset?: string
  /** Shown only for objects this is true of: a polygon has no ends, a line no fill. */
  when?: (node: Node, doc: Document) => boolean
  /** For a fill: the colour and pattern it takes from elsewhere (a room's floor, from its material) when it has none of its own. */
  inherited?: { fill?: string; pattern?: Pattern }
  /** For a fill: no fill at all may not be chosen. */
  filled?: boolean
  /** The options are the symbols of a line's end, shown as pictures to pick from: of its first end or of its last. */
  ends?: 'start' | 'end'
  /** The choice is of one of the drawing's materials, picked from a list showing each with its swatch (`MaterialChoice`). */
  material?: boolean
  /** The choice is of one of the drawing's circuits, or a new one (`CircuitChoice`). */
  circuit?: boolean
  /** Said when the pointer rests on the field: what the number is measured to. */
  note?: string
  /** Written faint after the number in its box: its unit when it is not a length nor an angle, as "%". */
  suffix?: string
  /** Written faint before the number in its box, and may be typed: the "1:" of a scale. */
  prefix?: string
  /** The row it shares with the fields beside it, when its path does not say (`ROWS`): which, and what it is called there. */
  row?: { id: string; name: string; size?: boolean; label?: string }
  /** Shown, not typed, for objects this is true of: the height of a tall unit, which its sections make. */
  readOnly?: (node: Node, doc: Document) => boolean
  /** For a choice among a few short words: buttons side by side (`OneOf`) rather than a list to open. */
  segmented?: boolean
  /**
   * A sub-property: set in under the field before it, a thin line down its left, as what only means
   * something with the value that one has (a tag's arrow under Show, a sun's shade colours under On
   * the plan). Every such field is nested, never listed as one of the others (the owner's choice).
   */
  nested?: boolean
  /**
   * For a choice of a parametric object: each value shown as a picture of the object with it, seen
   * from above or from in front (`ObjectPicture`), with the props each value gives it (`props`), the
   * value `crossed` struck through (a choice of none).
   */
  pictured?: { view: 'plan' | 'front'; props: (value: string) => Record<string, unknown>; crossed?: string }
  /** For a stroke: its colour, weight and kind of line, said together on its row and set in the window it opens (`StrokeRow`). */
  parts?: FieldSpec[]
  /** How it goes with the other fields of its object (`LinkedDef`), and the key it is known to them by (`LinkedRow`). */
  link?: LinkedDef & { key: string }
  /** Its name may run over two lines, where cut short it would say the same as another. */
  twoLines?: boolean
  /** For a list: the parameter it is, which says the fields of its rows (`ListField`, or `StackField` for rows that stand one over the other). */
  list?: ParametricKind['params'][number]
  /** For what is not a property of the node itself (a placement's width, its component's height): how it is read, and the operations that set it. */
  get?: (node: Node, doc: Document) => unknown
  set?: (node: Node, value: unknown, doc: Document) => Op[]
}

export const GEOMETRY = msg('Geometry')
/** Whether a table lists rows: a single-line diagram is drawn, with no rows nor total. */
const listsRows = (node: Node) => !(node.type === 'table' && node.schedule === 'diagram')
/** What is worked out of the rest, never typed (an area, a perimeter): a section of its own, last, apart from what is set (the owner's choice). */
export const MEASUREMENTS = msg('Measurements')
/** A sun's shade on the plan: whether it is drawn, and its colours. */
const SHADE = msg('Shade')
const shaded = (node: Node) => node.type === 'sun' && node.shadows !== false
/** The parts of a view's settings, as its parts are listed under it in Structure: its line of view (or a viewpoint's camera), on the plan; and its representation, on the sheet. */
export const VIEW_SEES = msg('Line of view')
/** The part of a view that is drawn on the sheet, a viewpoint's or an elevation's: where, how large, and how. */
export const REPRESENTATION = msg('Representation')
/** A viewpoint's part on the plan: where its eye is and how it looks, with its lens, its height and its tilt. */
export const CAMERA = msg('Camera')
/** A plan view's part on the plan: the rectangle of it it shows. */
export const PLAN_SHOWN = msg('Part of the plan')

/**
 * Where a viewpoint's view is on the plan and how large, as anything else's geometry: its frame's
 * corner, width and height, which give its picture its shape. A view with no frame yet has the one
 * it is shown in; given a width, it keeps the height it is shown at.
 */
function frameField(key: 'x' | 'y' | 'width' | 'height', label: string): FieldSpec {
  return {
    ...len(`frame.${key}`, label, undefined, REPRESENTATION),
    get: (node, doc) => (node.type === 'camera' ? frameShown(doc, node)[key] : undefined),
    set: (node, value, doc) => {
      if (node.type !== 'camera' || typeof value !== 'number' || ((key === 'width' || key === 'height') && !(value > 0))) return []
      return [{ op: 'update_node', id: node.id, patch: { frame: { ...frameShown(doc, node), [key]: Math.round(value) } } }]
    },
  }
}

/**
 * Fields shown side by side on one row when they follow one another, by their paths: which row, and
 * what each is called there; the row is called by those it has ("X, Y" or "X, Y, Z"), or by its
 * `label`. A `size` row can keep its proportions. A field may also say its row itself (`row`).
 */
const ROWS: Record<string, { id: string; name: string; size?: boolean; label?: string }> = {
  x: { id: 'xyz', name: 'X' },
  y: { id: 'xyz', name: 'Y' },
  z: { id: 'xyz', name: 'Z' },
  cx: { id: 'centre', name: 'X' },
  cy: { id: 'centre', name: 'Y' },
  'a.x': { id: 'a', name: 'X1' },
  'a.y': { id: 'a', name: 'Y1' },
  'b.x': { id: 'b', name: 'X2' },
  'b.y': { id: 'b', name: 'Y2' },
  width: { id: 'size', name: 'W', size: true },
  height: { id: 'size', name: 'H', size: true },
  rx: { id: 'radii', name: 'rx', size: true, label: msg('Radii') },
  ry: { id: 'radii', name: 'ry', size: true, label: msg('Radii') },
}

/** The row a field is shown on with others, if any. */
export const rowOf = (field: FieldSpec) => field.row ?? ROWS[field.path]

/** What a row of fields is called, and whether it is a size, which can keep its proportions. */
export function rowName(fields: FieldSpec[]): { label: string; size: boolean } {
  const rows = fields.map(rowOf)
  return { label: rows[0]?.label ?? rows.map((row) => row!.name).join(', '), size: !!rows[0]?.size }
}

/** Fields in the rows they are shown on: those of one row (`ROWS`) that follow one another together, any other alone. */
export function rowsOf(fields: FieldSpec[]): FieldSpec[][] {
  const rows: FieldSpec[][] = []
  for (const field of fields) {
    const last = rows[rows.length - 1]
    const row = rowOf(field)
    if (row && last && rowOf(last[0])?.id === row.id) last.push(field)
    else rows.push([field])
  }
  return rows
}

const num = (path: string, label: string, fallback?: number, section?: string): FieldSpec => ({ path, label, type: 'number', fallback, section })

/** A number that is a distance: shown and typed in the user's unit. */
const len = (path: string, label: string, fallback?: number, section?: string): FieldSpec => ({ ...num(path, label, fallback, section), length: true })

const options = (...pairs: [string, string][]): Option[] => pairs.map(([value, label]) => ({ value, label }))

/** The units a dimension writes its value in; DIN 1356 writes it as German plans do, 2,01⁵, its unit and decimals its own. */
const DIMENSION_UNITS = options(['mm', 'mm'], ['cm', 'cm'], ['m', 'm'], ['in', 'in'], ['ft', 'ft'], ['ft-in', msg('ft and in')], ['din', msg('DIN 1356 (2,01⁵ and 36⁵)')])
/** Whether a dimension writes its own decimals and unit: not in DIN 1356, whose are set. */
const notDin = (node: Node) => (node as { unit?: string }).unit !== 'din'

export const FONTS = options(['', msg('Sans-serif')], ['"Arial Narrow", sans-serif', msg('Condensed')], ['serif', msg('Serif')], ['monospace', msg('Monospace')])

const MARKERS = options(['tick', msg('Tick')], ['arrow', msg('Arrow')], ['open-arrow', msg('Open arrow')], ['dot', msg('Dot')], ['none', msg('None')])

const AB = [len('a.x', msg('X1')), len('a.y', msg('Y1')), len('b.x', msg('X2')), len('b.y', msg('Y2'))]

// No "mirror" box: it could only say left to right (top to bottom is that and a half turn), so a
// thing mirrored top to bottom read as mirrored and turned 180°. Mirroring is a command (Shift+H,
// Shift+V), which knows both.
const PLACEMENT: FieldSpec[] = [len('x', msg('X')), len('y', msg('Y')), num('rotation', msg('Rotation'), 0)]

/** The name of a line's row: its colour, its weight and its kind of line, in one window. */
export const STROKE = msg('Stroke')

/** Where the look of an object is: its stroke, its fill, its material. */
export const LOOK = msg('Appearance')

/**
 * A line's colour, weight and kind of line as one row (the owner's choice: three rows said too
 * much of what is seldom changed), which says them all and opens a window to set them in.
 */
const stroke = (section: string, label = STROKE): FieldSpec => ({
  path: 'style.stroke',
  label,
  type: 'stroke',
  section,
  parts: [
    { path: 'style.stroke', label: msg('Color'), type: 'color', section, fallback: '#1f1f1f', unset: msg('from layer') },
    { path: 'style.strokeWidth', label: msg('Weight'), type: 'weight', section, fallback: 1 },
    { path: 'style.dash', label: msg('Line'), type: 'dash', section },
  ],
})

const EXTENSION_LINES = msg('Extension lines')

/** A dimension's extension lines, of the dimension line's look unless given their own. */
const EXTENSION: FieldSpec = {
  path: 'extension.stroke',
  label: STROKE,
  type: 'stroke',
  section: EXTENSION_LINES,
  parts: [
    { path: 'extension.stroke', label: msg('Color'), type: 'color', section: EXTENSION_LINES, fallback: '#1f1f1f', unset: msg('from line') },
    { path: 'extension.strokeWidth', label: msg('Weight'), type: 'weight', section: EXTENSION_LINES, unset: msg('from line') },
    { path: 'extension.dash', label: msg('Line'), type: 'dash', section: EXTENSION_LINES },
  ],
}

/** Every property on its own, a stroke's parts in its place: for where each is set apart (a dimension style ticks each). */
export const flatFields = (fields: FieldSpec[]): FieldSpec[] => fields.flatMap((field) => (field.type === 'stroke' ? field.parts! : [field]))

/**
 * What covers the inside of a shape: none, a colour, or a pattern over one, in one window. `fallback`
 * is what is drawn when the shape says nothing: a colour, or 'none'.
 */
const fill = (fallback: string, unset: string, more: Partial<FieldSpec> = {}): FieldSpec => ({ path: 'style.fill', label: msg('Fill'), type: 'fill', section: LOOK, fallback, unset, ...more })

/** A plain shape is filled with nothing until it is given a fill. */
const SHAPE_STYLE: FieldSpec[] = [stroke(LOOK), fill('none', msg('none'))]

/** Whether a closed shape or a room is listed in the tables of areas, and added or taken away there. */
const COUNTED: FieldSpec = {
  path: 'counted',
  label: msg('Area table'),
  type: 'string',
  section: msg('Area'),
  fallback: '',
  options: [
    { value: '', label: msg('Not counted') },
    { value: 'add', label: msg('Add it') },
    { value: 'less', label: msg('Take it away') },
  ],
  set: (node, value) => [{ op: 'update_node', id: node.id, patch: { counted: value || null } }],
  note: msg('Listed by its name in the table of areas (Object library › Tables of quantities): draw round the building and add it, then take away shafts and voids.'),
  when: (node) => node.type === 'room' || shapeMeasure(node) !== null,
}

/** A parametric object draws its own fills, white unless its style says. */
const STYLE: FieldSpec[] = [stroke(LOOK), fill('#ffffff', msg('default'))]

/** A room in two parts: what is written in it (its name, its area), and its floor. */
const ROOM_LABEL = msg('Label')
/** What a room writes under its name: its area, its perimeter, its length and width. */
const UNDER_NAME = msg('Shown under the name')

/** A room's finishes: what its floor is covered with, and what is over it. */
export const FINISHES = msg('Finishes')

/** How far under the slab a false ceiling chosen on a level with none comes, in mm. */
const FALSE_CEILING_GAP = 300

/** What a room's Ceiling choice writes (`ceilingKind`): the sky, the slab over it, or a false ceiling, its level's when it has one. */
function ceilingOps(doc: Document, room: Node, value: unknown): Op[] {
  if (room.type !== 'room' || value === ceilingKind(doc, room)) return []
  const set = (patch: Record<string, unknown>): Op[] => [{ op: 'update_node', id: room.id, patch }]
  if (value === 'open') return set({ open: true })
  if (value === 'slab') return set({ open: null, ceiling: 'slab' })
  const level = rootOf(doc, room.parent)
  const kept = typeof room.ceiling === 'number' ? room.ceiling : null
  // The level's own false ceiling when it has one, followed (Auto); else one a little under the slab.
  if (kept !== null || (level?.type === 'level' && levelCeiling(level) < level.height)) return set({ open: null, ceiling: kept })
  return set({ open: null, ceiling: Math.max(1, (level?.type === 'level' ? level.height : DEFAULT_WALL_HEIGHT) - FALSE_CEILING_GAP) })
}

/** Where the look of a selection is changed, and so where it can be taken from another object. */
export const LOOK_SECTIONS = [LOOK, 'Style']

export const DIMENSION: FieldSpec[] = [
  ...AB,
  len('offset', msg('Offset')),
  stroke(msg('Dimension line')),
  { path: 'startMarker', label: msg('Start'), type: 'string', section: msg('Ends'), fallback: 'tick', options: MARKERS, ends: 'start' },
  { path: 'endMarker', label: msg('End'), type: 'string', section: msg('Ends'), fallback: 'tick', options: MARKERS, ends: 'end' },
  len('markerSize', msg('Size'), 100, msg('Ends')),
  EXTENSION,
  len('extensionGap', msg('Gap'), 0, EXTENSION_LINES),
  { path: 'text', label: msg('Override'), type: 'string', section: msg('Text'), optional: true },
  { path: 'font', label: msg('Font'), type: 'string', section: msg('Text'), options: FONTS },
  len('size', msg('Size'), 150, msg('Text')),
  { path: 'textColor', label: msg('Color'), type: 'color', section: msg('Text'), fallback: '#1f1f1f', unset: msg('from line') },
  { path: 'textPosition', label: msg('Position'), type: 'string', section: msg('Text'), fallback: 'above', options: options(['above', msg('Above line')], ['center', msg('On line')], ['below', msg('Below line')]) },
  { path: 'textRotation', label: msg('Rotation'), type: 'string', section: msg('Text'), fallback: 'aligned', options: options(['aligned', msg('Along line')], ['horizontal', msg('Horizontal')]) },
  // Which way the head turns to read the text of a vertical dimension.
  {
    path: 'verticalText',
    label: msg('Vertical text'),
    type: 'string',
    section: msg('Text'),
    fallback: 'down',
    options: options(['up', msg('Bottom to top (head turned left)')], ['down', msg('Top to bottom (head turned right)')]),
  },
  { path: 'unit', label: msg('Unit'), type: 'string', section: msg('Text'), fallback: 'mm', options: DIMENSION_UNITS },
  { ...num('decimals', msg('Decimals'), undefined, msg('Text')), optional: true, when: notDin },
  { path: 'showUnit', label: msg('Show unit'), type: 'boolean', section: msg('Text'), fallback: false, when: notDin },
  // 1,01 over 2,11: across a door or a window, its height on the other side of the line.
  { path: 'openingHeight', label: msg('Opening height'), type: 'boolean', section: msg('Text'), fallback: false },
]

/** The look of the words of a radius or an angle dimension, as a dimension's. */
const MEASURE_TEXT: FieldSpec[] = [
  { path: 'text', label: msg('Override'), type: 'string', section: msg('Text'), optional: true },
  { path: 'font', label: msg('Font'), type: 'string', section: msg('Text'), options: FONTS },
  len('size', msg('Size'), 150, msg('Text')),
  { path: 'textColor', label: msg('Color'), type: 'color', section: msg('Text'), fallback: '#1f1f1f', unset: msg('from line') },
]

/** A radius dimension: its leader, the symbol on the arc, and its words, which write the radius in a unit. */
export const RADIAL_DIMENSION: FieldSpec[] = [
  len('leader', msg('Leader'), 300),
  stroke(msg('Dimension line')),
  { path: 'startMarker', label: msg('On the arc'), type: 'string', section: msg('Ends'), fallback: 'arrow', options: MARKERS, ends: 'start' },
  len('markerSize', msg('Size'), 100, msg('Ends')),
  ...MEASURE_TEXT,
  { path: 'unit', label: msg('Unit'), type: 'string', section: msg('Text'), fallback: 'mm', options: DIMENSION_UNITS },
  { ...num('decimals', msg('Decimals'), undefined, msg('Text')), optional: true, when: notDin },
  { path: 'showUnit', label: msg('Show unit'), type: 'boolean', section: msg('Text'), fallback: false, when: notDin },
]

/** An angle dimension: how far out its arc is, its end symbols, its extension lines and its words, in degrees. */
export const ANGLE_DIMENSION: FieldSpec[] = [
  len('radius', msg('Radius')),
  stroke(msg('Dimension line')),
  { path: 'startMarker', label: msg('Start'), type: 'string', section: msg('Ends'), fallback: 'arrow', options: MARKERS, ends: 'start' },
  { path: 'endMarker', label: msg('End'), type: 'string', section: msg('Ends'), fallback: 'arrow', options: MARKERS, ends: 'end' },
  len('markerSize', msg('Size'), 100, msg('Ends')),
  EXTENSION,
  len('extensionGap', msg('Gap'), 0, EXTENSION_LINES),
  ...MEASURE_TEXT,
  { ...num('decimals', msg('Decimals'), 0, msg('Text')), optional: true },
]

/** The symbols an annotation's leader can end in. A bullet is the dot. */
const TIPS = options(['arrow', msg('Arrow')], ['open-arrow', msg('Open arrow')], ['dot', msg('Dot')], ['tick', msg('Tick')], ['none', msg('None')])

/** What a tag's own settings are under, in Properties. */
export const TAG = msg('Tag')
/** What the arrow of a tag is under, in Properties. */
const ARROW = msg('Arrow')
const arrowShown = (node: Node) => node.type === 'instance' && node.leader === true
/**
 * A tag's own settings: the unit and decimals of the sizes it writes, whether the unit is written, and its arrow to its object,
 * set as a genuine arrow is: whether it is shown, its path, its curve, the symbol at the object and
 * its size, the rest shown once it is.
 */
const TAG_FIELDS_OF: FieldSpec[] = [
  { path: 'unit', label: msg('Unit'), type: 'string', section: TAG, fallback: 'm', options: options(['mm', 'mm'], ['cm', 'cm'], ['m', 'm'], ['in', 'in'], ['ft', 'ft'], ['ft-in', msg('ft and in')]) },
  { path: 'decimals', label: msg('Decimals'), type: 'number', section: TAG, optional: true, empty: '2', when: (node) => node.type === 'instance' && node.unit !== 'ft-in' },
  { path: 'showUnit', label: msg('Show unit'), type: 'boolean', section: TAG, fallback: false, when: (node) => node.type === 'instance' && node.unit !== 'ft-in' },
  { path: 'leader', label: msg('Show'), type: 'boolean', section: ARROW, fallback: false },
  { path: 'leaderPath', label: msg('Path'), type: 'string', section: ARROW, nested: true, fallback: 'straight', options: options(['straight', msg('Straight')], ['curve', msg('Curved')], ['elbow', msg('Elbow (square turn)')]), when: arrowShown },
  { ...num('leaderBend', msg('Curve'), 0.2, ARROW), nested: true, when: (node) => arrowShown(node) && node.type === 'instance' && node.leaderPath === 'curve' },
  { path: 'leaderEnd', label: msg('At the tip'), type: 'string', section: ARROW, nested: true, fallback: 'arrow', options: TIPS, ends: 'start', when: arrowShown },
  { ...len('leaderSize', msg('Size'), 120, ARROW), nested: true, when: arrowShown },
]

export const ANNOTATION: FieldSpec[] = [
  { path: 'text', label: msg('Text'), type: 'string', multiline: true },
  ...AB,
  { path: 'startMarker', label: msg('At the tip'), type: 'string', section: msg('Ends'), fallback: 'arrow', options: TIPS, ends: 'start' },
  { path: 'endMarker', label: msg('At the text'), type: 'string', section: msg('Ends'), fallback: 'none', options: TIPS, ends: 'end' },
  { ...len('markerSize', msg('Size'), undefined, msg('Ends')), optional: true },
  { path: 'shape', label: msg('Path'), type: 'string', section: msg('Line'), fallback: 'curve', options: options(['curve', msg('Curved')], ['straight', msg('Straight')], ['elbow', msg('Elbow (square turn)')]) },
  num('bend', msg('Curve'), 0.2, msg('Line')),
  stroke(msg('Line')),
  len('size', msg('Size'), 200, msg('Text')),
  { path: 'font', label: msg('Font'), type: 'string', section: msg('Text'), options: FONTS },
]

/** A grid line: what its bubble says and where it is, and its line, usually dashed. */
export const GRIDLINE: FieldSpec[] = [
  { path: 'label', label: msg('Label'), type: 'string', section: msg('Bubble') },
  { path: 'bubbles', label: msg('At'), type: 'string', section: msg('Bubble'), fallback: 'start', options: options(['start', msg('Start')], ['end', msg('End')], ['both', msg('Both ends')], ['none', msg('None')]) },
  len('size', msg('Size'), 800, msg('Bubble')),
  { path: 'font', label: msg('Font'), type: 'string', section: msg('Bubble'), options: FONTS },
  ...AB,
  stroke(LOOK),
]

/** The symbols at the ends of a plain line, which has none unless asked. */
const LINE_ENDS: FieldSpec[] = [
  { path: 'startMarker', label: msg('Start'), type: 'string', section: msg('Ends'), fallback: 'none', options: TIPS, ends: 'start' },
  { path: 'endMarker', label: msg('End'), type: 'string', section: msg('Ends'), fallback: 'none', options: TIPS, ends: 'end' },
  len('markerSize', msg('Size'), 150, msg('Ends')),
]

/** How a mosaic lays out what it holds, in Properties. */
export const MOSAIC = msg('Mosaic')
/** The cell of the mosaic a picture or a view fills, in Properties. */
export const IN_MOSAIC = msg('Cell')

/** A whole number of a node, from 1 to `most`, typed or dragged: `key` set at `path` (one or two levels deep), left out at its default. */
function wholeNumber(path: string, label: string, section: string, fallback: number, most: number): FieldSpec {
  const [head, key] = path.split('.')
  const read = (node: Node) => {
    const held = (node as Record<string, any>)[head]
    return (key ? held?.[key] : held) ?? fallback
  }
  return {
    path,
    label,
    type: 'number',
    section,
    fallback,
    get: read,
    set: (node, value) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return []
      const n = Math.min(most, Math.max(1, Math.round(value)))
      if (!key) return [{ op: 'update_node', id: node.id, patch: { [head]: n } }]
      const next: Record<string, unknown> = { ...(node as Record<string, any>)[head], [key]: n }
      if (n === fallback) delete next[key]
      return [{ op: 'update_node', id: node.id, patch: { [head]: Object.keys(next).length > 0 ? next : null } }]
    },
  }
}

/** A mosaic: its box, then how it lays out its cells, then its background and its edge. */
const MOSAIC_FIELDS: FieldSpec[] = [
  len('x', msg('X')),
  len('y', msg('Y')),
  len('width', msg('W')),
  len('height', msg('H')),
  wholeNumber('columns', msg('Columns'), MOSAIC, MOSAIC_COLUMNS, MOSAIC_MAX_COLUMNS),
  { ...wholeNumber('rows', msg('Rows'), MOSAIC, 1, MOSAIC_MAX_ROWS), note: msg('More come when its pictures need them.') },
  { ...len('gap', msg('Gap'), 0, MOSAIC), note: msg('The space between two cells.') },
  { ...len('padding', msg('Margin'), 0, MOSAIC), note: msg('The space between its edge and its cells.') },
]

/** A picture's or a view's place in the mosaic that holds it: how many columns and rows it covers, and for a picture how it fills its cell. */
const CELL_FIELDS: FieldSpec[] = [
  { ...wholeNumber('cell.columns', msg('Width'), IN_MOSAIC, 1, MOSAIC_MAX_SPAN), note: msg('How many columns of the mosaic it covers.') },
  { ...wholeNumber('cell.rows', msg('Height'), IN_MOSAIC, 1, MOSAIC_MAX_SPAN), note: msg('How many rows of the mosaic it covers.') },
  {
    path: 'cell.fit',
    label: msg('Picture'),
    type: 'string',
    section: IN_MOSAIC,
    fallback: 'fill',
    options: options(['fill', msg('Cropped')], ['fit', msg('Whole')]),
    segmented: true,
    note: msg('Cropped, it fills its cell; whole, it is as large as its cell holds.'),
    when: (node) => node.type === 'image',
  },
]

/** What the mosaic that holds a picture or a view sets for it: where it is and how large, which are left out of its fields. */
const LAID_OUT = new Set(['x', 'y', 'width', 'height', 'rotation', 'scale', 'frame.x', 'frame.y', 'frame.width', 'frame.height'])

const FIELDS: Partial<Record<Node['type'], FieldSpec[]>> = {
  mosaic: MOSAIC_FIELDS,
  line: [...AB, ...LINE_ENDS, stroke(LOOK)],
  // A wall's fill is its material's: it has none of its own to set.
  wall: [...AB, len('bulge', msg('Curve'), 0), len('thickness', msg('Thickness')), {
      ...len('height', msg('Height')),
      optional: true,
      // Left out, up to the slab above on a level (its height), else as its page says.
      implied: (n, doc) => (n.type === 'wall' ? planWallHeight(doc, n.parent) : undefined),
      auto: {
        field: 'ceiling',
        tied: msg('As high as its level, {level}, from its floor to the underside of the slab above: {value} now. It follows it as that changes.'),
        alone: msg('As high as the walls of its page: {value} now.'),
        go: msg('Set the heights of {level}'),
      },
    }, {
      // How a railing is made is how it looks: under its material, first of its Appearance.
      path: 'railingStyle',
      label: msg('Railing style'),
      type: 'string',
      section: LOOK,
      fallback: 'solid',
      options: options(['solid', msg('Solid panel')], ['glass', msg('Glass panel')], ['posts', msg('Posts')]),
      when: (n) => n.type === 'wall' && n.railing === true,
    }, stroke(LOOK)],
  dimension: DIMENSION,
  radialDimension: RADIAL_DIMENSION,
  angleDimension: ANGLE_DIMENSION,
  construction: [...AB, stroke(LOOK)],
  annotation: ANNOTATION,
  gridline: GRIDLINE,
  rect: [len('x', msg('X')), len('y', msg('Y')), len('width', msg('W')), len('height', msg('H')), num('rotation', msg('Rotation'), 0), ...SHAPE_STYLE, COUNTED],
  // A paper's size is its format and scale, set under Sheet: here only where it lies.
  paper: [{ ...len('x', msg('X')), row: { id: 'at', name: 'X', label: msg('Position') } }, { ...len('y', msg('Y')), row: { id: 'at', name: 'Y', label: msg('Position') } }],
  // Where the name is written is where the room is: its X and Y are the name's.
  // A room in three parts, each a section whose name says what its fields are of, so that their
  // labels stay short enough to be read whole: its label (where its name is written, how large,
  // in what colour), what is written under its name, and its finishes (its floor, what is over it).
  room: [
    { ...len('x', msg('X'), undefined, ROOM_LABEL), row: { id: 'at', name: 'X', label: msg('Position') } },
    { ...len('y', msg('Y'), undefined, ROOM_LABEL), row: { id: 'at', name: 'Y', label: msg('Position') } },
    len('size', msg('Size'), 250, ROOM_LABEL),
    { path: 'style.stroke', label: msg('Color'), type: 'color', section: ROOM_LABEL, fallback: '#1f1f1f', unset: msg('from layer') },
    { path: 'showArea', label: msg('Area'), type: 'boolean', section: UNDER_NAME, fallback: true },
    { path: 'showPerimeter', label: msg('Perimeter'), type: 'boolean', section: UNDER_NAME, fallback: false },
    { path: 'showSize', label: msg('Length × width'), type: 'boolean', section: UNDER_NAME, fallback: false },
    fill('#dfe6f0', msg('default'), { section: FINISHES }),
    {
      path: 'ceilingKind',
      label: msg('Ceiling'),
      type: 'string',
      section: FINISHES,
      options: [
        { value: 'slab', label: msg('Under the slab') },
        { value: 'lowered', label: msg('False ceiling') },
        { value: 'open', label: msg('Open to the sky') },
      ],
      note: msg('What is over the room: the slab of the level above, a false ceiling under it, or nothing, a courtyard or a terrace, which no slab above covers'),
      get: (n, doc) => (n.type === 'room' ? ceilingKind(doc, n) : undefined),
      set: (n, value, doc) => ceilingOps(doc, n, value),
    },
    {
      ...len('ceiling', msg('Ceiling height')),
      section: FINISHES,
      nested: true,
      when: (n, doc) => n.type === 'room' && ceilingKind(doc, n) === 'lowered',
      optional: true,
      note: msg('From its floor to its ceiling. Left out, the ceiling height of its level; never over the slab above'),
      auto: {
        field: 'ceiling',
        tied: msg('At the ceiling height of its level, {level}: {value} now. It follows it as that changes.'),
        alone: msg('On the walls round it, as high as the highest.'),
        go: msg('Set the ceiling height of {level}'),
      },
      implied: (n, doc) => {
        const level = n.type === 'room' ? rootOf(doc, n.parent) : undefined
        return level?.type === 'level' ? levelCeiling(level) : undefined
      },
    },
    COUNTED,
  ],
  divider: AB,
  // Its outline is dragged by its corners; its material is chosen as a wall's is, under Appearance.
  // A floor opening (`hole`) is its outline and what it shows inside: no thickness, height nor material.
  slab: [
    {
      path: 'inside',
      label: msg('Inside it'),
      type: 'string',
      fallback: 'below',
      when: (n) => n.type === 'slab' && !!n.hole,
      options: [
        { value: 'below', label: msg('The level below') },
        { value: 'cross', label: msg('A cross') },
        { value: 'both', label: msg('Both') },
      ],
      note: msg('What the plan shows in the opening, printed too: what stands on the level below, seen through it (a stairwell), a cross (a void), or the cross over it'),
    },
    {
      ...len('thickness', msg('Thickness')),
      when: (n) => n.type === 'slab' && !n.hole,
      optional: true,
      implied: (n, doc) => (n.type === 'slab' ? slabThickness(doc, n) : undefined),
      auto: {
        field: 'slab',
        tied: msg('As thick as the slab of its level, {level}: {value} now. It follows it as that changes.'),
        untied: msg('{value}, until {level} is given a slab: it then follows it.'),
        alone: msg('{value}: a page without levels has no slab to follow.'),
        go: msg('Set the slab of {level}'),
      },
    }, // Its top over the floor as Z, as a placed object's (the owner's choice: "Height" was taken for its thickness).
    { ...len('height', msg('Z'), 0), when: (n) => n.type === 'slab' && !n.hole, note: msg('How high its top is over the floor; 0 lays it under the floor, negative lowers it') }, stroke(LOOK)],
  // What it counts, and its columns, are set above (`TableSettings`); here, how it is written.
  // A view, in its two parts, each a section named as its row under the view in Structure (the
  // owner's choice): its representation, where it is drawn, at what scale (as dragged by its label
  // and its corners) and how; then its line of view, on the plan (from its start to its end, as
  // dragged there, and how far it sees), apart, so that its X and Y are not taken for its place.
  // Its name, above, names it in the Structure list; it is not written on the drawing. Its
  // dimensions are what it holds (`autodimensions`), each set apart.
  elevation: [
    { ...len('x', msg('X'), undefined, REPRESENTATION), row: { id: 'at', name: 'X', label: msg('Position') } },
    { ...len('y', msg('Y'), undefined, REPRESENTATION), row: { id: 'at', name: 'Y', label: msg('Position') } },
    // Its scale on the sheet it lies on, the N of 1:N, a number dragged with Alt as any other; kept
    // as a factor of the plan's (`scale`), so that it stays as large on the page when the sheet's
    // scale changes.
    {
      path: 'scale',
      label: msg('Scale'),
      type: 'number',
      section: REPRESENTATION,
      prefix: '1:',
      note: msg('The scale it is drawn at on the sheet it lies on (on none, at 1:100): at 1:50 on a sheet at 1:100 it is twice as large as the plan. Its dimensions still say the real lengths.'),
      get: (node, doc) => {
        const n = sheetScaleAt(doc, node.parent, node as NodeOf<'elevation'>) / viewScale(node as NodeOf<'elevation'>)
        return n >= 10 ? Math.round(n) : Math.round(n * 10) / 10
      },
      set: (node, value, doc) => {
        if (typeof value !== 'number' || !(value > 0)) return []
        const factor = Math.min(20, sheetScaleAt(doc, node.parent, node as NodeOf<'elevation'>) / value)
        return [{ op: 'update_node', id: node.id, patch: { scale: Math.abs(factor - 1) < 1e-9 ? null : factor } }]
      },
    },
    { path: 'marker', label: msg('Marker on the plan'), type: 'boolean', fallback: true, section: VIEW_SEES, note: msg('The printed symbol at the middle of its line, pointing the way it looks, with its number. A section has none: its line is its mark.') },
    { ...len('a.x', msg('X'), undefined, VIEW_SEES), row: { id: 'a', name: 'X', label: msg('Start') } },
    { ...len('a.y', msg('Y'), undefined, VIEW_SEES), row: { id: 'a', name: 'Y', label: msg('Start') } },
    { ...len('b.x', msg('X'), undefined, VIEW_SEES), row: { id: 'b', name: 'X', label: msg('End') } },
    { ...len('b.y', msg('Y'), undefined, VIEW_SEES), row: { id: 'b', name: 'Y', label: msg('End') } },
    // The way its line runs, worked out from its ends; typed, the line turns about its middle (`turnViewPatch`), as its knob on the plan turns it.
    {
      path: 'turn',
      label: msg('Rotation'),
      type: 'number',
      angle: true,
      section: VIEW_SEES,
      note: msg('The way its line runs, from its start to its end. Changed, the line turns about its middle: an elevation turned off its wall becomes a section.'),
      get: (node) => Math.round(viewTurn(node as NodeOf<'elevation'>) * 100) / 100,
      set: (node, value) => (typeof value === 'number' && Number.isFinite(value) ? [{ op: 'update_node', id: node.id, patch: turnViewPatch(node as NodeOf<'elevation'>, value) }] : []),
    },
    len('depth', msg('Depth'), 6000, VIEW_SEES),
    { path: 'walls', label: msg('Walls in front'), type: 'boolean', fallback: true, section: REPRESENTATION, note: msg('The walls between its line and the faces it looks at, cut or in the way, drawn grey; without them, all of each face shows.') },
  ],
  // A viewpoint: where the eye is and what it looks towards, also dragged on the plan. How far it
  // looks towards says nothing of what it sees: it has no length to show. Its lens, its eye's height
  // and its tilt are in sections of their own (`viewpoint.tsx`), with how its view is drawn.
  // A plan view: where it is drawn and at what scale, as an elevation; then the part of the plan it
  // shows, also dragged by its sides once gone into.
  planview: [
    { ...len('x', msg('X'), undefined, REPRESENTATION), row: { id: 'at', name: 'X', label: msg('Position') } },
    { ...len('y', msg('Y'), undefined, REPRESENTATION), row: { id: 'at', name: 'Y', label: msg('Position') } },
    {
      path: 'scale',
      label: msg('Scale'),
      type: 'number',
      section: REPRESENTATION,
      prefix: '1:',
      note: msg('The scale it is drawn at on the sheet it lies on (on none, at 1:100): at 1:50 on a sheet at 1:100 it is twice as large as the plan.'),
      get: (node, doc) => {
        const n = sheetScaleAt(doc, node.parent, node as NodeOf<'elevation'>) / viewScale(node as NodeOf<'elevation'>)
        return n >= 10 ? Math.round(n) : Math.round(n * 10) / 10
      },
      set: (node, value, doc) => {
        if (typeof value !== 'number' || !(value > 0)) return []
        const factor = Math.min(20, sheetScaleAt(doc, node.parent, node as NodeOf<'elevation'>) / value)
        return [{ op: 'update_node', id: node.id, patch: { scale: Math.abs(factor - 1) < 1e-9 ? null : factor } }]
      },
    },
    { ...len('area.x', msg('X'), undefined, PLAN_SHOWN), row: { id: 'area', name: 'X', label: msg('Corner') } },
    { ...len('area.y', msg('Y'), undefined, PLAN_SHOWN), row: { id: 'area', name: 'Y', label: msg('Corner') } },
    { ...len('area.width', msg('W'), undefined, PLAN_SHOWN), row: { id: 'areaSize', name: 'W', size: true, label: msg('Size') } },
    { ...len('area.height', msg('H'), undefined, PLAN_SHOWN), row: { id: 'areaSize', name: 'H', size: true, label: msg('Size') } },
  ],
  camera: [
    { ...frameField('x', msg('X')), row: { id: 'at', name: 'X', label: msg('Position') } },
    { ...frameField('y', msg('Y')), row: { id: 'at', name: 'Y', label: msg('Position') } },
    { ...frameField('width', msg('W')), row: { id: 'size', name: 'W', size: true, label: msg('Size') } },
    { ...frameField('height', msg('H')), row: { id: 'size', name: 'H', size: true, label: msg('Size') } },
    { ...len('a.x', msg('X'), undefined, CAMERA), row: { id: 'a', name: 'X', label: msg('Eye') } },
    { ...len('a.y', msg('Y'), undefined, CAMERA), row: { id: 'a', name: 'Y', label: msg('Eye') } },
    { ...len('b.x', msg('X'), undefined, CAMERA), row: { id: 'b', name: 'X', label: msg('Looks towards') } },
    { ...len('b.y', msg('Y'), undefined, CAMERA), row: { id: 'b', name: 'Y', label: msg('Looks towards') } },
  ],
  // A sun: where its circle of the sky is drawn and how large, and whether it shades the plan. Its
  // day and hour, and where the building is, are in sections of their own (`sun.tsx`).
  sun: [
    { ...len('x', msg('X')), row: { id: 'at', name: 'X', label: msg('Position') } },
    { ...len('y', msg('Y')), row: { id: 'at', name: 'Y', label: msg('Position') } },
    { ...len('radius', msg('Size'), 2000), note: msg('The radius of its circle of the sky.') },
    // The hours along its path, and N in proportion; unset, in proportion to its circle.
    { ...len('size', msg('Text size')), optional: true, empty: msg('in proportion') },
    // Its shade, in a section of its own: whether it is drawn, and in what colours. How long it is
    // is not a setting: it is where the sun is, and a shadow study must say it right.
    { path: 'shadows', label: msg('On the plan'), type: 'boolean', fallback: true, section: SHADE, note: msg('The shade it casts on the ground, and the floors it lights through the doors and windows, drawn under everything on the page.') },
    { path: 'shade', label: msg('Shade'), type: 'color', fallback: SHADE_FILL, unset: msg('default'), section: SHADE, nested: true, when: shaded, note: msg('See-through, to show what is under it: set its opacity in the colour window.') },
    { path: 'sunlit', label: msg('Sunlit floors'), type: 'color', fallback: SUNLIT_FILL, unset: msg('default'), section: SHADE, nested: true, when: shaded },
  ],
  table: [
    { path: 'title', label: msg('Title'), type: 'string', optional: true },
    len('x', msg('X')),
    len('y', msg('Y')),
    len('size', msg('Text size'), 200),
    { path: 'totals', label: msg('Total row'), type: 'boolean', fallback: true, when: listsRows },
    // Past this many, its rows go on in a block beside it: a long legend stays on the sheet.
    { ...num('rowsPerBlock', msg('Rows per block')), optional: true, when: listsRows },
    stroke(LOOK),
    fill('#ffffff', msg('default'), { filled: true }),
  ],
  ellipse: [
    len('cx', msg('X')),
    len('cy', msg('Y')),
    len('rx', msg('Radius X')),
    len('ry', msg('Radius Y')),
    num('rotation', msg('Rotation'), 0),
    // Given a start or an end, the ellipse is drawn as an arc between them; emptied, it is whole again.
    { ...num('from', msg('Arc from (°)')), optional: true },
    { ...num('to', msg('Arc to (°)')), optional: true },
    ...SHAPE_STYLE,
    COUNTED,
  ],
  text: [
    // Its words are typed on the drawing, where they are seen (a double-click on it), not here.
    len('x', msg('X')),
    len('y', msg('Y')),
    len('size', msg('Size')),
    num('rotation', msg('Rotation'), 0),
    // Its font, its alignment, its colour and what sets its words apart are set in the bar over it while it is typed (`TextFormatBar.tsx`).
  ],
  // Open, a polyline has ends and nothing inside it; closed, a polygon, the other way round. Closing,
  // opening, curving and straightening it are commands (Object menu, right-click), not properties.
  polyline: [
    ...LINE_ENDS.map((field) => ({ ...field, when: (node: Node) => !(node.type === 'polyline' && node.closed) })),
    stroke(LOOK),
    fill('none', msg('none'), { when: (node) => node.type === 'polyline' && !!node.closed }),
    COUNTED,
  ],
  image: [len('x', msg('X')), len('y', msg('Y')), len('width', msg('W')), len('height', msg('H')), num('rotation', msg('Rotation'), 0), { path: 'opacity', label: msg('Opacity'), type: 'opacity', fallback: 1 }],
  // Of everything in it, on top of the opacity of each thing. Not under Style, whose eyedropper takes a stroke and a fill.
  group: [{ path: 'opacity', label: msg('Opacity'), type: 'opacity', fallback: 1, section: msg('Appearance') }],
  // A placed component looks as the component does, in the colour of its layer where the
  // component gives none: it has no stroke or fill of its own to set (see fieldsOf).
  instance: PLACEMENT,
  parametric: PLACEMENT,
}

/** The fields only a sheet can fill in: offered for the texts of what is on every sheet, and not elsewhere, where they would stay as written. */
export const SHEET_FIELDS: string[] = ['sheet', 'scale', 'format']
/** The fields only a title block can fill in, from what is typed for each sheet: offered for the texts of the drawing's own. */
export const TITLE_ONLY: string[] = ['number', 'revisions']

/** Whether a field of a text means something in the component `inside`, or on a page when it is none. */
export function fieldOffered(field: string, inside: Node | undefined): boolean {
  const component = inside?.type === 'component' ? inside : undefined
  if (TITLE_ONLY.includes(field)) return component?.titleBlock !== undefined
  if (SHEET_FIELDS.includes(field)) return component !== undefined && isOfSheets(component)
  return !TAG_ONLY.includes(field) || (component !== undefined && component.titleBlock === undefined)
}

/** The fields only a tag can fill in, from the object it is the tag of: offered for the texts of components, any of which may be placed as a tag. */
export const TAG_ONLY: string[] = [...TAG_FIELDS]

/** What each field of a text is called. */
export const FIELD_NAMES: Record<(typeof TEXT_FIELDS)[number], string> = {
  date: msg('Today’s date'),
  page: msg('Name of the page'),
  'page-number': msg('Number of the page'),
  pages: msg('Number of pages'),
  document: msg('Name of the drawing'),
  project: msg('Project'),
  client: msg('Client'),
  address: msg('Address'),
  author: msg('Author'),
  sheet: msg('Name of the sheet'),
  scale: msg('Scale of the sheet'),
  format: msg('Format of the sheet'),
  number: msg('Sheet number'),
  revisions: msg('Revisions'),
  width: msg('Width of the object tagged'),
  height: msg('Height of the object tagged'),
  sill: msg('Sill height of the object tagged'),
  name: msg('Name (mark) of the object tagged'),
}

/**
 * A room's fields, with what its floor is made of among the drawing's materials. A floor of a
 * material looks as the material does, as a wall does, and has no fill to set: its look is changed
 * in the Materials panel. One given a fill of its own before (by a script, a file of 1.3) shows it,
 * to be taken off.
 */
function roomFields(node: Extract<Node, { type: 'room' }>, doc: Document): FieldSpec[] {
  const material = node.material ? doc.materials?.[node.material] : undefined
  // Every material is offered (`materialChoices`), and a floor of none shows the default it is made of.
  const choice: FieldSpec = { path: 'material', label: msg('Floor'), type: 'string', section: FINISHES, material: true }
  // A floor is given a material, never a fill and a hatch of its own (the owner's choice: both at once
  // confused). One a file or a script gave it is shown, to be taken off: it says what it overrides.
  const own = !!node.style && ('fill' in node.style || 'pattern' in node.style)
  return (FIELDS.room ?? []).flatMap((field) =>
    field.type !== 'fill' ? [field] : !own ? [choice] : material ? [choice, { ...field, inherited: { fill: material.fill, pattern: material.pattern }, unset: msg('from its material') }] : [choice, field],
  )
}

/** The properties several objects all have, to be set on all of them at once. */
export function commonFields(nodes: Node[], doc: Document): FieldSpec[] {
  const [first, ...rest] = nodes.map((node) => fieldsOf(node, doc))
  return first.filter((field) => rest.every((fields) => fields.some((other) => other.path === field.path && other.type === field.type && other.label === field.label)))
}

/**
 * A shape left unfilled in a component is backed with white wherever the component is placed
 * (`objectBacking`): its fill says so, and choosing None then writes 'none', which is see-through.
 */
const placedFill = (field: FieldSpec): FieldSpec => (field.type === 'fill' && field.fallback === 'none' ? { ...field, fallback: OBJECT_FILL, unset: msg('default') } : field)



/**
 * A link's fields: which button of a double switch it starts from (a choice only where there are
 * several), how much it bows, and its line.
 */
function linkFields(node: Extract<Node, { type: 'link' }>, doc: Document): FieldSpec[] {
  const buttons = portsOf(doc.nodes[node.from], registry).filter((port) => port.way === 'out' && port.carries === CONTROL)
  const button: FieldSpec[] =
    (node.role ?? 'control') === 'control' && buttons.length > 1
      ? [{ path: 'fromPort', label: msg('Button'), type: 'string', fallback: buttons[0].key, options: buttons.map((port) => ({ value: port.key, label: port.label })) }]
      : []
  // Empty, it bows into the plan by itself (`linkBend`).
  return [...button, { ...num('bend', msg('Curve')), optional: true }, stroke(LOOK)]
}

/** Rounded to a thousandth of a millimetre, as lengths are kept. */
const tidy = (n: number) => Math.round(n * 1000) / 1000

/** A field of the size of a placed object, on the row of its width, depth and height. */
const SIZE = (name: string) => ({ id: 'object size', name, size: true })

/**
 * How high above the floor an object is, as Z: its underside, unless it is fixed on a wall by its
 * centre. Empty, it is on the floor, or for what hangs (`hangs`), on the ceiling, which it says; or
 * at the height its kind stands at (`standsAt`: a lintel, a boxing), which it shows.
 */
const aboveFloor = (fixed?: ParametricKind['mount'], hangs?: boolean, standsAt?: number): FieldSpec => ({
  path: 'z',
  label: msg('Height above floor'),
  type: 'number',
  length: true,
  optional: true,
  ...(fixed?.on === 'wall' ? { fallback: fixed.height ?? 0 } : standsAt !== undefined ? { fallback: standsAt } : { empty: hangs ? msg('Ceiling') : msg('Floor') }),
  note: fixed?.on === 'wall' && fixed.measured !== 'bottom' ? msg('Height above the floor, to its centre') : hangs ? msg('Height above the floor, to its underside; empty, on the ceiling') : msg('Height above the floor, to its underside'),
})

/** The side `moving` of a placement's frame (`frameGrips`) put `value` from the side across it, `fixed`, which stays. */
function frameSideTo(node: Node, value: unknown, doc: Document, moving: number, fixed: number): Op[] {
  const frame = resizeFrame(node, registry, doc)
  if (!frame || typeof value !== 'number' || !(value > 0)) return []
  const grips = frameGrips(frame)
  const patch = resizePatch(node, moving, add(grips[fixed], scale(norm(sub(grips[moving], grips[fixed])), value)), false, registry, doc)
  return patch ? [{ op: 'update_node', id: node.id, patch }] : []
}

/** How large a placement of a component is: as wide and deep as it is drawn on the plan, as tall as its component says (which every placement of it shares). */
const PLACEMENT_SIZE: FieldSpec[] = [
  { path: 'size.width', label: msg('Width'), type: 'number', length: true, row: SIZE('W'), get: (n, doc) => resizeFrame(n, registry, doc)?.width, set: (n, v, doc) => frameSideTo(n, v, doc, 5, 7) },
  { path: 'size.depth', label: msg('Depth'), type: 'number', length: true, row: SIZE('D'), get: (n, doc) => resizeFrame(n, registry, doc)?.height, set: (n, v, doc) => frameSideTo(n, v, doc, 6, 4) },
  {
    path: 'size.height',
    label: msg('Height'),
    type: 'number',
    length: true,
    optional: true,
    empty: msg('None'),
    row: SIZE('H'),
    get: (n, doc) => {
      const component = n.type === 'instance' ? doc.nodes[n.component] : undefined
      return n.type === 'instance' && component?.type === 'component' && component.height ? tidy(component.height * (n.scale ?? 1)) : undefined
    },
    set: (n, v) => (n.type === 'instance' ? [{ op: 'update_node', id: n.component, patch: { height: typeof v === 'number' && v > 0 ? tidy(v / (n.scale ?? 1)) : null } }] : []),
  },
]

/**
 * The parameters a kind is sized by on the plan, found by asking its box (`ParametricKind.box`) for
 * another width, then another depth, and seeing which parameter it changes; else its size along its X
 * (a door's width) and the one across it, when it has one (a boxing's width, `size.across`). And its
 * height, a `height` parameter. Each only when it is one number, and a length: never how many of
 * something it has. None for what climbs from floor to floor (a stair): its height follows its levels
 * and has a row of its own, with the room to say so, and what its sides change is the depth of its
 * treads, or the gap between its flights, which a D or a W did not say (the owner's choice).
 */
function sizeKeys(kind: ParametricKind, props: Record<string, unknown>): { W?: string; D?: string; H?: string } {
  if (kind.climbs) return {}
  const numeric = (key: string | undefined) => (key && kind.params.some((p) => p.key === key && p.type === 'number' && p.unit === 'length') ? key : undefined)
  const changed = (size: { width?: number; height?: number }) => {
    const keys = Object.keys(kind.box!.resize(props, size))
    return keys.length === 1 ? keys[0] : undefined
  }
  const W = numeric(kind.box ? changed({ width: 1000 }) : kind.size?.x)
  const D = numeric(kind.box ? changed({ height: 1000 }) : kind.size?.across?.(props)?.key)
  // One parameter that is both (a round column's diameter) is one size, shown once.
  return { W, D: D === W ? undefined : D, H: numeric('height') }
}

/**
 * The choices of a parameter, each said as "Parameter: Value" where its kind says it so for that
 * parameter: "Single" glazing is not a "Single" door. Given the object's parameters, only those its
 * kind offers for it (`offered`: what goes under a sink), and `chosen`, the value it has, whatever it is.
 */
export const paramOptions = (p: ParametricKind['params'][number], props?: Record<string, any>, chosen?: unknown): Option[] | undefined => {
  const offered = props && p.offered ? p.offered(props) : null
  return p.options
    ?.filter((value) => !offered || offered.includes(value) || value === chosen)
    .map((value) => ({ value, label: t(`${p.label}: ${value}`) !== `${p.label}: ${value}` ? `${p.label}: ${value}` : value }))
}

/** What a choice is shown as while the list it stands for has rows of its own. */
const OWN_ROWS = '\u0000own'

/**
 * A choice that stands for the rows of the list `list` until it has its own (`presets`: a base
 * unit's Fronts, its sections): Custom while it has, and chosen, the list's own rows taken out so
 * that what is chosen is drawn again.
 */
function presetChoice(field: FieldSpec, key: string, list: string, shown: Node): FieldSpec {
  const own = (node: Node) => node.type === 'parametric' && Array.isArray(node.props[list]) && (node.props[list] as unknown[]).length > 0
  return {
    ...field,
    options: own(shown) ? [...(field.options ?? []), { value: OWN_ROWS, label: msg('Custom'), disabled: true }] : field.options,
    get: (node) => (own(node) ? OWN_ROWS : node.type === 'parametric' ? node.props[key] : undefined),
    set: (node, value) => {
      if (node.type !== 'parametric' || typeof value !== 'string' || value === OWN_ROWS) return []
      const props: Record<string, unknown> = { ...node.props, [key]: value }
      delete props[list]
      return [{ op: 'update_node', id: node.id, patch: { props } }]
    },
  }
}

/** What a choice offered with None (`none`) stands for: None, the yes-or-no `none` false; any other value, that value with it true. */
const NONE = '\u0000none'
const noneProps = (key: string, none: string, value: string): Record<string, unknown> => (value === NONE ? { [none]: false } : { [key]: value, [none]: true })

/**
 * A choice that offers first None, which stands for the yes-or-no `none` false (a base unit with no
 * worktop, before a plain one, a sink and a hob): shown as None while it is false; chosen, it sets
 * it false, and any other value sets it back, the two kept apart in the object as they were.
 */
function noneChoice(field: FieldSpec, key: string, none: string, label: string): FieldSpec {
  return {
    ...field,
    options: [{ value: NONE, label: `${label}: None` }, ...(field.options ?? [])],
    get: (node) => (node.type !== 'parametric' ? undefined : node.props[none] === false ? NONE : node.props[key]),
    set: (node, value) => {
      if (node.type !== 'parametric' || typeof value !== 'string') return []
      const props: Record<string, unknown> = { ...node.props, ...noneProps(key, none, value) }
      // True is what it says when it says nothing.
      if (props[none] === true) delete props[none]
      return [{ op: 'update_node', id: node.id, patch: { props } }]
    },
  }
}

/**
 * The height of what its kind may work out where it stands (`heightIn`): when it does, the height it
 * has there (a wall cabinet up to the ceiling, a tall unit as high as its sections). Typed, it makes
 * it that high as its kind says (`heightSet`: a wall cabinet no longer up to the ceiling); where its
 * kind says nothing, it is shown, not typed.
 */
const heightThere = (field: FieldSpec): FieldSpec => {
  const key = field.path.slice('props.'.length)
  const worked = (node: Node, doc: Document) => (node.type === 'parametric' ? heightInPlace(doc, node, registry) : null)
  return {
    ...field,
    get: (node, doc) => worked(node, doc) ?? (node.type === 'parametric' ? node.props[key] : undefined),
    set: (node, value, doc) => {
      const kind = node.type === 'parametric' ? registry.parametric.get(node.kind) : undefined
      if (!kind || node.type !== 'parametric' || typeof value !== 'number') return []
      const patch = worked(node, doc) === null ? { [key]: value } : kind.heightSet?.(registry.resolveProps(kind, node.props), value)
      return patch ? [{ op: 'update_node', id: node.id, patch: { props: { ...node.props, ...patch } } }] : []
    },
    // Shown, not typed, where its kind cannot make it another height there (a tall unit up to the ceiling with a filler).
    readOnly: (node, doc) => {
      const there = worked(node, doc)
      if (there === null) return false
      const kind = node.type === 'parametric' ? registry.parametric.get(node.kind) : undefined
      return !kind?.heightSet?.(registry.resolveProps(kind, (node as Extract<Node, { type: 'parametric' }>).props), there)
    },
  }
}

/**
 * The height of what climbs from floor to floor (`climbs`: a stair), which follows its level (Auto)
 * until one is typed: from its floor to the next, the slab between them included.
 */
const climbingHeight = (field: FieldSpec): FieldSpec => {
  const key = field.path.slice('props.'.length)
  const { fallback, ...rest } = field
  return {
    ...rest,
    optional: true,
    implied: (node, doc) => heightInPlace(doc, node.type === 'parametric' ? { ...node, props: { ...node.props, [key]: undefined } } : node, registry) ?? (typeof fallback === 'number' ? fallback : undefined),
    // Emptied, the parameter goes: what is left of its parameters, none at all included, stays as it is.
    set: (node, value) => {
      if (node.type !== 'parametric') return []
      const { [key]: _was, ...props } = node.props
      return [{ op: 'update_node', id: node.id, patch: { props: typeof value === 'number' ? { ...props, [key]: value } : props } }]
    },
    auto: {
      field: 'ceiling',
      tied: msg('From floor to floor, the slab between them included, as {level} and the level it goes to are: {value} now. It follows them as they change.'),
      alone: msg('{value}: a page without levels has no floor to reach.'),
      go: msg('Set the heights of {level}'),
    },
  }
}

/**
 * The last worked out number set on an object: its parameters before, and those it made. Set again
 * with nothing else changed since, as while it is dragged, it is worked out from what they were
 * before, so that what is rounded (which step an L-shaped stair turns after) does not add up, and
 * the number it had gives back the object as it was.
 */
const settings = new Map<string, { key: string; from: Record<string, unknown>; made: Record<string, unknown> }>()

/** A number its kind works out from its parameters (`worked`: a stair's step height), shown to a tenth of a millimetre; typed, it sets those that make it so. */
const workedField = (worked: WorkedDef): FieldSpec => ({
  path: `worked.${worked.key}`,
  label: worked.label,
  note: worked.note,
  type: 'number',
  length: worked.unit === 'length',
  ...(worked.unit === 'percent' ? { suffix: '%' } : {}),
  max: worked.max,
  get: (node, doc) => (node.type === 'parametric' ? Math.round(worked.get(propsInPlace(doc, node, registry)) * 10) / 10 : undefined),
  ...(worked.set ? {} : { readOnly: () => true }),
  aside: worked.aside,
  ...(worked.warn ? { warn: (node: Node, doc: Document) => (node.type === 'parametric' ? worked.warn!(propsInPlace(doc, node, registry)) : []) } : {}),
  set: (node, value, doc) => {
    if (!worked.set || node.type !== 'parametric' || typeof value !== 'number' || !(value > 0 || (value === 0 && worked.max !== undefined))) return []
    const last = settings.get(node.id)
    const from = last?.key === worked.key && JSON.stringify(last.made) === JSON.stringify(node.props) ? last.from : node.props
    const made = { ...from, ...worked.set(propsInPlace(doc, { ...node, props: from }, registry), value) }
    settings.set(node.id, { key: worked.key, from, made })
    return [{ op: 'update_node', id: node.id, patch: { props: made } }]
  },
})

/** A view's automatic dimensions: the rows it draws, each on unless it says not, and the dimension style they are drawn in, among the drawing's. */
function autoDimensionFields(doc: Document): FieldSpec[] {
  const ROWS_OF = msg('Dimensions drawn')
  const styles = Object.values(doc.dimensionStyles ?? {})
  return [
    { path: 'fixed', label: msg('Fixed on the face'), type: 'boolean', fallback: true, section: ROWS_OF, note: msg('Sockets, switches and wall cabinets, from the start of the view to each.') },
    { path: 'pieces', label: msg('Along the floor'), type: 'boolean', fallback: true, section: ROWS_OF, note: msg('The sides of the doors, windows and furniture, one after the other.') },
    { path: 'overall', label: msg('End to end'), type: 'boolean', fallback: true, section: ROWS_OF, note: msg('The face from end to end, and its height.') },
    { path: 'heights', label: msg('Heights'), type: 'boolean', fallback: true, section: ROWS_OF, note: msg('Of what is fixed on the face, and of a door\'s or a window\'s sill and top.') },
    { path: 'dimensionStyle', label: msg('Dimension style'), type: 'string', section: ROWS_OF, options: [{ value: '', label: msg('default') }, ...styles.map((style) => ({ value: style.id, label: style.name }))] },
    { path: 'unit', label: msg('Unit'), type: 'string', section: ROWS_OF, fallback: 'mm', options: DIMENSION_UNITS, note: msg('Unless their dimension style gives one.') },
  ]
}

export function fieldsOf(node: Node, doc: Document): FieldSpec[] {
  const fields = node.type === 'room' ? roomFields(node, doc) : node.type === 'link' ? linkFields(node, doc) : node.type === 'autodimensions' ? autoDimensionFields(doc) : (FIELDS[node.type] ?? [])
  // What every placed object has, first: where it is (X, Y, and Z, its height above the floor),
  // how it is turned, and how large it is (W, D, H). What is its own comes after.
  const [x, y, rotation] = PLACEMENT
  // A placement looks as its component is drawn: it has no look of its own to set.
  // A tag may point at what it is the tag of.
  if (node.type === 'instance') return [x, y, aboveFloor(), rotation, ...PLACEMENT_SIZE, ...(node.of ? TAG_FIELDS_OF : [])]
  // In a mosaic, a picture or a view is where its cell puts it: what is set there is its cell.
  if (node.parent !== null && doc.nodes[node.parent]?.type === 'mosaic') return [...fields.filter((field) => !LAID_OUT.has(field.path)), ...CELL_FIELDS]
  if (node.type !== 'parametric') return drawnSolid(doc, node.parent) ? fields.map(placedFill) : fields
  const kind = registry.parametric.get(node.kind)
  const params = kind?.params ?? []
  const props = kind ? registry.resolveProps(kind, node.props) : {}
  const asField = (p: ParametricKind['params'][number]): FieldSpec => {
    if (p.type === 'list') return { path: `props.${p.key}`, label: p.label, type: 'list', list: p }
    const field: FieldSpec = {
      path: `props.${p.key}`,
      label: p.label,
      type: p.type,
      length: p.unit === 'length',
      angle: p.unit === 'angle',
      percent: p.unit === 'percent',
      fallback: Array.isArray(p.default) ? undefined : p.default,
      options: paramOptions(p, props, props[p.key]),
      ...(p.segmented && p.options ? { segmented: true } : {}),
      // Pictured as the object would be with each value: as it says (None, `none`, struck through:
      // without it, what is left may look much the same, a unit with no worktop), or for what stands
      // for a list's rows (a base unit's Fronts), from in front, for a kind that has a front.
      ...(p.options && p.pictures
        ? { pictured: { view: p.pictures, props: (value: string) => (p.none ? noneProps(p.key, p.none, value) : { [p.key]: value }), ...(p.none ? { crossed: NONE } : {}) } }
        : p.presets && kind?.front
          ? { pictured: { view: 'front' as const, props: (value: string) => ({ [p.key]: value, [p.presets!]: [] }) } }
          : {}),
    }
    return p.presets ? presetChoice(field, p.key, p.presets, node) : p.none ? noneChoice(field, p.key, p.none, p.label) : field
  }
  // The heading a parameter says it goes under (a base unit's Top, its Fronts), else the kind's name.
  const groupOf = (p: ParametricKind['params'][number]) => (typeof p.group === 'function' ? p.group(props) : p.group) || kind!.label
  // A door or a window is as high above the floor as its sill: that parameter is its Z, beside X and Y
  // (it is kept with the rest of its parameters, where elevations and extensions read it).
  const sill = kind?.sill ? params.find((p) => p.key === kind.sill && p.type === 'number') : undefined
  // What is set in a roof is as high as the slope it is in, where it is: it has no height of its own.
  const z = kind?.roof
    ? []
    : kind?.opening
    ? sill
      ? [{ ...asField(sill), label: msg('Height above floor'), note: msg('Height above the floor, to its sill'), row: ROWS.z }]
      : []
    : [aboveFloor(kind?.mount, kind?.hangs, kind?.mount?.on === 'wall' ? undefined : kind?.standsAt)]
  const shown = kind?.mount?.on === 'wall' ? [{ path: 'showHeight', label: msg('Height on plan'), type: 'boolean' as const, fallback: false }] : []
  const keys = kind ? sizeKeys(kind, props) : {}
  const sized = (['W', 'D', 'H'] as const).flatMap((name): FieldSpec[] => {
    const param = params.find((p) => p.key === keys[name])
    if (!param) return []
    const field = { ...asField(param), row: SIZE(name) }
    return [name === 'H' && kind?.heightIn ? heightThere(field) : field]
  })
  // The rest of its parameters, under its own name, those that mean something with the values it has.
  const listed = params.filter((p) => !Object.values(keys).includes(p.key) && p !== sill && (p.shown?.(props) ?? true))
  // One that says more about another (`under`: a roof's pitch, under its shape) is set in right under
  // it, wherever its kind lists it, when that one is listed here too, under the same heading.
  const parentOf = (p: ParametricKind['params'][number]) => {
    const parent = p.under === undefined ? undefined : listed.find((q) => q.key === p.under && q !== p)
    return parent && groupOf(parent) === groupOf(p) ? parent : undefined
  }
  const withSubs = (p: ParametricKind['params'][number], depth = 0): ParametricKind['params'][number][] => [p, ...(depth < 4 ? listed.filter((q) => parentOf(q) === p).flatMap((q) => withSubs(q, depth + 1)) : [])]
  const own = listed
    .filter((p) => !parentOf(p))
    .flatMap((p) => withSubs(p))
    .flatMap((p): FieldSpec[] => {
      const worked = (kind?.worked ?? []).filter((one) => one.after === p.key)
      const instead = worked.find((one) => one.instead)
      return [
        { ...(instead ? workedField(instead) : kind?.climbs && p.key === 'height' ? climbingHeight(asField(p)) : asField(p)), section: groupOf(p), ...(parentOf(p) ? { nested: true } : {}), ...(kind?.worked ? { link: instead ?? p } : {}) },
        ...worked.filter((one) => one !== instead).map((one) => ({ ...workedField(one), section: one.group ?? groupOf(p), link: one })),
      ]
    })
    // A stair's are named in full, over two lines: which height, and which depth, is what is asked.
    .map((field) => (kind?.climbs ? { ...field, label: field.link?.short ?? field.label, twoLines: true } : field))
  // One made of a material, as a wall is (a column), has its material's fill and none of its own to set.
  return [x, y, ...z, rotation, ...shown, ...sized, ...own, ...circuitFields(node, doc), ...(kind?.material ? [stroke(LOOK)] : STYLE)]
}

/** The circuit of the consumer unit a socket, a light or an appliance is on, and whether its number is written beside it on the plan. */
const ELECTRICAL_SECTION = msg('Electrical')
function circuitFields(node: Node, doc: Document): FieldSpec[] {
  if (!takesCircuit(doc, node)) return []
  return [
    { path: 'networks', label: msg('Circuit'), type: 'string', section: ELECTRICAL_SECTION, circuit: true, get: (n, d) => circuitOf(d, n)?.id ?? '' },
    { path: 'showCircuit', label: msg('Circuit on plan'), type: 'boolean', fallback: false, section: ELECTRICAL_SECTION, nested: true, when: (n, d) => circuitOf(d, n) !== null },
  ]
}
