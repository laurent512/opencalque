import { create } from 'zustand'
import { applyEdit, applyOps, equalValues, span, createDocument, holdsChildren, layerIn, layersOf, mosaicsLayoutOps, movesMuch, newId, pickedIn, withoutHeldPieces, numbersOps, pagesOf, planOfPage, roomsAfterEdit, type Document, type NodeInput, type NodeOf, type Op, type Pattern, type Vec2, wallEndsAt } from '@opencalque/core'
import { registry } from './extensions'
import { t } from './i18n'
import { usePrefs } from './prefs'
import type { StoredFile } from './platform'
import type { Tool } from './tools'
import { readModuleFrom, readNumbers } from './units'
import { LOOK, planFor, showable } from './plans'
import type { Category } from './categories'
import type { View } from './view'
import { closeWindows, toast } from './windows'

export type { Tool } from './tools'
export type { View } from './view'

/**
 * What the place tool puts down; `carried` while it is being dragged from the object library, to be
 * put down where the button is let go. A component of a library comes into the drawing with its
 * first placement, in the same step, so that none is left behind when the placing is given up;
 * `names` are the library's translations, in the language in use. A table of quantities is put
 * down as it is given, its top-left corner where the pointer is.
 */
export type Placing = (
  | { type: 'instance'; component: string }
  | { type: 'parametric'; kind: string; props?: Record<string, unknown> }
  | { type: 'library'; library: Document; component: string; names: Record<string, string> }
  | { type: 'table'; table: Omit<NodeOf<'table'>, 'id' | 'parent' | 'order' | 'x' | 'y'> }
  /**
   * A view, put down holding its line: its name, and what it sees. With `sided`, a section: the
   * side of its line it is put down on is the side it is seen from.
   */
  | { type: 'elevation'; name: string; line: { a: Vec2; b: Vec2; depth?: number }; sided?: boolean }
  /**
   * Views put down together, in a group named `name` (the elevations of a room's walls): each its
   * line, and where it is drawn from the pointer (`x`, `y`), so that they keep their row.
   */
  | { type: 'views'; name: string; views: { a: Vec2; b: Vec2; depth: number; x: number; y: number }[] }
) & { carried?: boolean }

/**
 * One undoable step. In `past`, `doc` is the drawing before the step; in `future`, the drawing after
 * it. Either way `ops` are the operations that turn the earlier of the two into the later: every
 * change the editor records is a list of operations, which is what a shared drawing would send.
 */
export interface Step {
  doc: Document
  ops: Op[]
}

/** Where the eye of a page's 3D stands and how it looks, its height over the floor of the page's lowest level (`view3d` on the page). */
export interface Eye3 {
  a: Vec2
  b: Vec2
  eyeHeight: number
  pitch?: number
  fov?: number
}

/**
 * How the editor shows the levels of a page (the 2D and 3D settings, `ViewMenus.tsx`):
 * which its 3D shows, how far apart, with their plans on their floors or not, and which levels the
 * plan of one draws faint under it. Navigation, as where the 3D's eye is: one for the page, following
 * the level shown, never a step of undo nor a change to save (the owner's choice, after it was kept
 * on each level and set in Properties, where it read as something of the level).
 */
export interface Look {
  /** In 3D, the ceilings and roofs of the level shown, closed; else open above, to see into the rooms. */
  closed: boolean
  /** How far apart the levels are spread, in mm. */
  spread: number
  /** In 3D, the plan of the level shown laid flat on its floor. */
  plans: boolean
  /**
   * How opaque the levels under the one shown are drawn faint under its plan, the nearest first, 0
   * not drawn; those over it. Counted from the level shown, so the rule follows it.
   */
  below: readonly number[]
  above: readonly number[]
  /**
   * How opaque the 3D shows the levels under the one shown, the nearest first, from 0 (not shown)
   * to 1 (solid); those over it. Counted from the level shown, as `below` and `above` are.
   */
  below3d: readonly number[]
  above3d: readonly number[]
  /**
   * What the levels drawn faint under the plan show of what they hold (`categories.ts`), the same
   * for all; null, what they show when nothing says (`SHOWN_2D`).
   */
  faintShows: readonly Category[] | null
  /** What the 3D shows of the level shown (`SHOWN_3D` when nothing says). */
  shows3d: readonly Category[] | null
  /**
   * How the 3D shows the other levels, set apart from the level shown (the owner's choice, December
   * 2026: one list for the level one is on, one for the others): what they show, their ceilings and
   * roofs, their plans on their floors (of those shown solid).
   */
  others3d: Others3d
}

/** How the 3D shows the levels other than the one shown (`Look`). */
export interface Others3d {
  shows: readonly Category[] | null
  closed: boolean
  plans: boolean
}

/**
 * The open drawing, its history, and where in it the user is. Opening another drawing replaces all
 * of it; a drawing in a tab not shown keeps its own aside (`sessionNow`, `showSession`, `tabs.ts`).
 */
export interface Session {
  doc: Document
  past: Step[]
  future: Step[]
  /** The document before the gesture in progress; `doc` is then a preview that is not in history yet. */
  base: Document | null
  saved: Document
  file: StoredFile | null
  /** The page being shown, or the one to return to while a component is being edited. */
  page: string
  /** The page, component or group whose direct children are shown and edited. */
  scope: string
  /**
   * The instances double-clicked, outermost first, to reach the component being edited from the
   * page, so the view can keep it where it was drawn; null when it was opened some other way.
   */
  through: string[] | null
  /**
   * The deepest place left, with the placements it was reached through, while the way to the scope
   * still leads into it: the breadcrumb shows what is past the scope, to go back in at once.
   */
  trail: { scope: string; through: string[] | null } | null
  /**
   * The 3D view gone into (a viewpoint, by a double-click on its picture): the one where a click
   * picks what it shows and a drag looks around (ARCHITECTURE §10, "Views: one way to work in them").
   * An elevation is gone into as a group is, by `scope`. Esc, a press on the plan, or another page
   * or scope lets it go (`goIntoView`, `comeOutOfView` in `navigation.ts`).
   */
  openView: string | null
  /**
   * Whether the plan shown is seen in 3D, in place of the plan (the 2D / 3D switch, `Stage3D`): it
   * and the plan are two ways to see the same page.
   */
  stage3d: boolean
  /**
   * Where the eye of each page's 3D is, by page, once moved: navigation, as panning the plan is, so
   * neither a step of undo nor a change to save; written into the file when it is saved (`forFile`).
   */
  eyes: Readonly<Record<string, Eye3>>
  /** How each page's levels are shown, by page, once changed (`Look`): written into the file when it is saved, as `eyes`. */
  looks: Readonly<Record<string, Partial<Look>>>
  /**
   * The plan view gone into (a double-click): the plan it looks at is shown, framed on its area,
   * the rest faded, and edited there; `back` is where it was gone into from, where Esc comes back
   * to (`goIntoView`, `comeOutOfView`). Any other way to another page or scope lets it go.
   */
  openPlan: { id: string; back: { page: string; scope: string; through: string[] | null } } | null
  selection: string[]
  /**
   * The wall corner that is selected, as the point where the wall ends are: a corner is not an
   * object of its own, so it is known by where it is. It and `selection` are never both set.
   */
  corner: Vec2 | null
  activeLayer: string
  view: View
  /**
   * Where each page was looked at when it was left, by page (the levels of a page share its view,
   * being drawn over one another): coming back to a page shows it as it was left (`showPage`).
   * Navigation, as `view` is: neither a step of undo nor a change to save, and not kept in the file.
   */
  views: Readonly<Record<string, View>>
}

/** What is being done right now: the tool, the shape in progress, what the pointer is on. Opening a drawing starts it afresh. */
interface Interaction {
  tool: Tool
  placing: Placing | null
  /**
   * The last tool chosen other than Select, with what it placed: Enter or a tap of Space in the
   * Select tool goes back to it (`repeatTool`), as in AutoCAD. Forgotten when another drawing opens,
   * whose components are not the same.
   */
  lastTool: { tool: Tool; placing: Placing | null } | null
  /** Rotation, in degrees, of the object following the cursor in the place tool. */
  placingRotation: number
  /** Whether the door being placed keeps the way chosen for it (`chooseWay`), rather than opening to the side the pointer is on. */
  placingKept: boolean
  /**
   * Sizes typed in the quick bar for the shape being drawn; they win over the pointer. For a
   * rectangle or ellipse `a` is the width and `b` the height; for a line, wall or polyline segment
   * `a` is the length and `b` the angle in degrees, counter-clockwise from the right.
   */
  drawLocks: { a?: number; b?: number }
  /**
   * The direction the line being drawn is held to, with the arrow keys: 'x' keeps it level, 'y'
   * upright. The pointer then only says how far it goes, and may say so by pointing at something
   * elsewhere. Let go when the line is finished.
   */
  axisLock: 'x' | 'y' | null
  /** The same two sizes as they currently are while drawing, to show in the quick bar. */
  drawLive: { a: number; b: number } | null
  /**
   * How far the shape being drawn has got: 0 when nothing is started, then the number of points
   * placed so far. Hints and the size fields show only what applies at that step.
   */
  drawStep: number
  /** The two points picked with the calibrate tool, waiting for their real distance. */
  calibration: { a: Vec2; b: Vec2 } | null
  /** The line of a wall the pointer is over in the properties panel, to show on the drawing. */
  edgeHover: { wall: string; edge: 'left' | 'right' | 'a' | 'b' } | null
  /**
   * Set while the pointer is on a face of the selected wall, or drags one to change its thickness,
   * or is on the line across one of its free ends, or drags it to change its length: for the hints
   * to say so.
   */
  wallFace: 'hover' | 'drag' | 'end hover' | 'end drag' | null
  /**
   * The text being typed in place. `create` is the node to add when it is a new text that is not in
   * the drawing yet (it exists only as a preview until the typing ends).
   */
  /** The node whose words are being typed in place; for a grid line, which of its bubbles (`gridlineBubbles`). */
  editingText: { id: string; create?: NodeInput; bubble?: number } | null
  /**
   * Which of the temporary dimensions of the one selected object (`clearances`) is being typed, by
   * its place in their whole list (some are not shown), and where its length was written, in the
   * drawing's coordinates, for the field to open there.
   */
  measuring: { index: number; at: Vec2 } | null
  /** Whether the length of a temporary dimension is being dragged with Alt, as a number field's is: they stay shown meanwhile. */
  clearanceDrag: boolean
  /** Whether a value is being dragged with Alt in a field (`holdEdits`), a change of the drawing or not (a 3D's opacity): what draws slowly draws quickly meanwhile. */
  scrubbing: boolean
  /**
   * Which part of the view selected was picked: its line or eye on the plan (`line`), or its
   * picture (`view`). Properties opens on that part's settings. Any other selecting forgets it.
   */
  viewPart: ViewPart | null
  /** Where the right-click menu is open, in window coordinates. */
  contextMenu: { x: number; y: number } | null
  /** Where on the drawing the last right-click was, for commands of its menu that act at that very place. */
  menuPoint: Vec2 | null
  status: string
}

/** How the tools draw, as the user left them: these belong to the session, not to a drawing, and outlive opening another. */
interface ToolSettings {
  wallThickness: number
  /** How thick and how high the railing tool draws railings, in mm, and of what material (null for none), apart from the wall tool's own. */
  railingThickness: number
  railingHeight: number
  /** How the railing tool makes its railings: a solid balustrade, one of glass, or one of upright bars between posts. */
  railingStyle: 'solid' | 'glass' | 'posts'
  railingMaterial: string | null
  /** Where the points clicked with the wall tool lie on the wall: along its middle, or along its left or right face as it is drawn. */
  wallJustify: 'left' | 'center' | 'right'
  /** The material last chosen for the wall tool (in its bar, or by saved settings), by its id; null for none, walls not specified. Left out of a drawing that does not have it. */
  wallMaterial: string | null
  /** How thick the slab tool draws slabs, in mm (null: as thick as the slab of their level, which they follow), and how high their top is over the floor; and of what material, as for walls (null for none). */
  slabThickness: number | null
  slabHeight: number
  slabMaterial: string | null
  /** The eyedropper takes only a material (started beside a Material choice), not a whole look. Any change of tool ends it. */
  eyedropMaterial: boolean
  /**
   * The eyedropper as a brush: the object whose look was taken with nothing selected, which each
   * click then gives to what it lands on, until Esc or another tool.
   */
  brush: string | null
  /** The drawing scale (the N of 1:N) given to the papers the paper tool makes, which sets how large the standard formats are. */
  paperScale: number
  /**
   * The tools used, the last first, each once: a button of the toolbar that lists several shows
   * the one of them used last (`toolbar.ts`). It starts with those its lists showed before any was used.
   */
  recentTools: Tool[]
  /** Stroke colour given to the shapes drawn next, or null for the layer's colour. */
  drawColor: string | null
  /** The weight of the lines of the shapes drawn next, in pixels as kept, and their dashes; null for the plain line. */
  drawWidth: number | null
  drawDash: number[] | null
  /** The fill of the closed shapes drawn next, its colour and its pattern; null for none. */
  drawFill: string | null
  drawPattern: Pattern | null
  /** Look of the dimensions the dimension tool draws next: any dimension property except its points. */
  dimensionTemplate: Record<string, unknown>
  /** Likewise for the annotations the annotation tool draws next: their ends, curve and text size. */
  annotationTemplate: Record<string, unknown>
  /** Likewise for the grid lines drawn next, with the label of the next one, which goes up by one as each is drawn. */
  gridlineTemplate: Record<string, unknown>
}

/** The size of the drawing area on screen, which outlives drawings too. */
interface Screen {
  viewport: { width: number; height: number }
}

type State = Session & Interaction & ToolSettings & Screen

const HISTORY_LIMIT = 200

/** The layer a drawing opens on: the one in use when it was saved (`forFile`), if it is still there, else the first. */
function layerToOpen(doc: Document): string {
  const kept = doc.meta?.activeLayer
  return typeof kept === 'string' && Object.hasOwn(doc.layers, kept) ? kept : layersOf(doc)[0].id
}

function session(doc: Document, file: StoredFile | null): Session {
  // The first page, or its ground floor when it has levels.
  const page = planOfPage(doc, pagesOf(doc)[0].id)
  return {
    doc,
    past: [],
    future: [],
    base: null,
    saved: doc,
    file,
    page,
    scope: page,
    through: [],
    trail: null,
    openView: null,
    openPlan: null,
    stage3d: false,
    eyes: {},
    looks: {},
    selection: [],
    corner: null,
    activeLayer: layerToOpen(doc),
    view: { x: 320, y: 220, zoom: 0.1 },
    views: {},
  }
}

const IDLE: Interaction = {
  tool: 'select',
  placing: null,
  lastTool: null,
  placingRotation: 0,
  placingKept: false,
  drawLocks: {},
  axisLock: null,
  drawLive: null,
  drawStep: 0,
  calibration: null,
  edgeHover: null,
  wallFace: null,
  editingText: null,
  measuring: null,
  clearanceDrag: false,
  scrubbing: false,
  viewPart: null,
  contextMenu: null,
  menuPoint: null,
  status: '',
}

const SETTINGS: ToolSettings = {
  wallThickness: 200,
  railingThickness: 50,
  railingHeight: 1100,
  railingStyle: 'solid',
  railingMaterial: null,
  wallJustify: 'center',
  wallMaterial: null,
  slabThickness: null,
  slabHeight: 0,
  slabMaterial: null,
  eyedropMaterial: false,
  brush: null,
  paperScale: 100,
  recentTools: ['rect', 'room', 'text', 'measure', 'split', 'rotate'],
  drawColor: null,
  drawWidth: null,
  drawDash: null,
  drawFill: null,
  drawPattern: null,
  dimensionTemplate: {},
  annotationTemplate: {},
  // Dash and dot, as an axis is drawn (the last of DASHES in strokes.ts).
  gridlineTemplate: { label: 'A', style: { dash: [9, 3, 1.5, 3] } },
}

export const useStore = create<State>(() => ({ ...session(createDocument(), null), ...IDLE, ...SETTINGS, viewport: { width: 0, height: 0 } }))
// "*2" typed in a length is two main lines of the open drawing's grid (`parseLength`).
readModuleFrom(() => useStore.getState().doc.settings?.grid?.spacing)

/**
 * The drawing as it stands outside the preview under way (a drag, a text being typed): `base` while
 * there is one, else `doc`. What lists what the drawing holds (the panels at the side, the chooser
 * of its components, the Export window) reads this rather than `doc`, so that it is not drawn again
 * at every key or movement of the pointer, which made typing on a large drawing lag; it catches up
 * once the preview is committed or given up. What shows the preview itself (the canvas, Properties)
 * reads `doc`.
 */
export const useSettledDoc = () => useStore((s) => s.base ?? s.doc)
const get = useStore.getState
const set = useStore.setState

/** State that refers to things in the document, repaired after the document changed under it. */
function settle(s: State, doc: Document): Partial<State> {
  // A level taken away, its page.
  // A page that has levels, its lowest: levels first made on the page shown, or the last but one taken away and undone.
  const page = planFor(doc, showable(doc, s.page) ? s.page : s.doc.nodes[s.page]?.parent && showable(doc, s.doc.nodes[s.page]!.parent!) ? s.doc.nodes[s.page]!.parent! : pagesOf(doc)[0].id)
  const scopeNode = doc.nodes[s.scope]
  const scope = page === s.page && scopeNode && holdsChildren(scopeNode) ? s.scope : page
  // What is selected is in the place being edited; but something an elevation shows, inside a group
  // there, is picked where it is shown and stays selected while it stays in its group.
  // So are the notes of a plan view gone into, over the plan.
  const selection = s.selection.filter((id) => pickedIn(doc, id, scope) || (scope === s.scope && doc.nodes[id] !== undefined && doc.nodes[id].parent === s.doc.nodes[id]?.parent) || (!!s.openPlan && scope === s.scope && doc.nodes[id]?.parent === s.openPlan.id))
  return {
    doc,
    page,
    scope,
    through: scope === s.scope ? s.through : [],
    trail: scope === s.scope ? s.trail : null,
    openView: s.openView && doc.nodes[s.openView]?.type === 'camera' && scope === s.scope ? s.openView : null,
    openPlan: s.openPlan && doc.nodes[s.openPlan.id]?.type === 'planview' && scope === s.scope ? s.openPlan : null,
    // The same list when nothing left it: a new one, at every key typed or movement of a drag, drew
    // again everything that shows the selection.
    selection: selection.length === s.selection.length ? s.selection : selection,
    // A corner is a place, not an object: after an undo no wall may end there any more.
    corner: s.corner && wallEndsAt(doc, scope, s.corner).length > 0 ? s.corner : null,
    activeLayer: doc.layers[s.activeLayer] ? s.activeLayer : layersOf(doc)[0].id,
  }
}

/** The operations of the preview shown now, computed from `base`; what `commit` records. */
let pending: Op[] = []
/** The operations the preview shown now was asked for, from which drawing, and what it made (`preview`). */
let shown: { base: Document; ops: Op[]; doc: Document } | null = null

/**
 * Records `doc`, made from the document before the gesture (or the current one) by `ops`, as one
 * undoable step. Every change kept in history passes through here, with the operations that made it.
 */
function record(doc: Document, ops: Op[]): void {
  const s = get()
  const before = s.base ?? s.doc
  pending = []
  if (doc === before) return set({ ...settle(s, doc), base: null })
  set({ ...settle(s, doc), base: null, past: [...s.past, { doc: before, ops }].slice(-HISTORY_LIMIT), future: [] })
  const shown = ops.find((op) => shownAgain.has(op))
  if (shown?.op === 'update_layer') toast(t('The layer “{layer}” was hidden: it is shown again', { layer: doc.layers[shown.id]?.name ?? shown.id }))
}

/**
 * Applies operations that keep in the drawing what is worked out from it (the picture of each 3D
 * view, `keepViewPictures`), outside the history: there is nothing to undo, and an undo leaves the
 * picture of the state it goes back to, made again when the drawing is next saved. A drawing that
 * was saved stays so. Not during a gesture: false then, and nothing is applied.
 */
export function keep(ops: Op[]): boolean {
  const s = get()
  if (s.base || ops.length === 0) return false
  const doc = applyEdit(s.doc, ops, registry).doc
  set({ ...settle(s, doc), saved: s.saved === s.doc ? doc : s.saved })
  return true
}

/**
 * `ops` applied to `doc`, with what follows from them (`applyEdit`), and, unless the person turned
 * it off, a room in each space the edit closed and a room it covered moved off the wall
 * (`roomsAfterEdit`), named as the Room tool names them: in the same step, so that one undo takes
 * back the walls and their room.
 */
function applied(doc: Document, ops: Op[], previewing = false): { doc: Document; ops: Op[] } {
  return span('editor: edit', () => withLayerShown(appliedNow(doc, ops, previewing)))
}

/**
 * `ops` applied to `doc` as an edit of the editor is (`applied`), without touching the drawing open:
 * the draft of the assistant (`ai/draft.ts`) is made this way, so that approving it gives what was seen.
 */
export const editedWith = (doc: Document, ops: Op[]): { doc: Document; ops: Op[] } => applied(doc, ops)

/** The operations `withLayerShown` added, for `record` to say so once the step is kept. */
const shownAgain = new WeakSet<Op>()

/**
 * `done`, with the layer new objects go on shown again when the edit put something on it while it
 * was hidden: drawn there, it would not be seen, nor even its preview (#95). In the same step, so
 * that one undo takes back both.
 */
function withLayerShown(done: { doc: Document; ops: Op[] }): { doc: Document; ops: Op[] } {
  const id = get().activeLayer
  if (done.doc.layers[id]?.visible !== false) return done
  if (!done.ops.some((op) => op.op === 'add_node' && op.node.layer === id)) return done
  const show: Op = { op: 'update_layer', id, patch: { visible: true } }
  shownAgain.add(show)
  return { doc: applyOps(done.doc, [show]), ops: [...done.ops, show] }
}

/**
 * Whether the preview shown now left out the rooms it would put in by themselves: it moved much at
 * once (`movesMuch`), and looking for the spaces a plan of a thousand objects closes, at each step,
 * took a sixth of it. They are looked for once, over the whole gesture, when it is committed.
 */
let roomsWaiting = false

function appliedNow(doc: Document, ops: Op[], previewing = false): { doc: Document; ops: Op[] } {
  const done = applyEdit(doc, ops, registry)
  if (!usePrefs.getState().autoRooms) return done
  if (previewing && movesMuch(doc, done.ops)) {
    roomsWaiting = true
    return done
  }
  return withRooms(doc, done)
}

/** `done`, made from `doc`, with the rooms it puts in by themselves and the rooms it moves off a wall (`roomsAfterEdit`). */
function withRooms(doc: Document, done: { doc: Document; ops: Op[] }): { doc: Document; ops: Op[] } {
  const s = get()
  const { moved, spots } = roomsAfterEdit(doc, done.doc, s.scope, done.ops)
  if (spots.length === 0 && moved.length === 0) return done
  const count = Object.values(done.doc.nodes).filter((n) => n.type === 'room').length
  const layer = layerHere({ doc: done.doc, scope: s.scope, activeLayer: s.activeLayer })
  const rooms = spots.map(
    (p, i): Op => ({ op: 'add_node', node: { id: newId(), type: 'room', parent: s.scope, ...layer, name: t('Room {n}', { n: String(count + i + 1).padStart(2, '0') }), x: p.x, y: p.y } as NodeInput }),
  )
  const follow: Op[] = [...moved.map(({ id, x, y }): Op => ({ op: 'update_node', id, patch: { x, y } })), ...rooms]
  return { doc: applyOps(done.doc, follow), ops: [...done.ops, ...follow] }
}

/**
 * Applies operations as one undoable step, or throws when one fails. During a gesture they go on
 * top of its preview, which becomes part of the same step.
 */
export function applyOrThrow(ops: Op[]): void {
  const s = get()
  const done = applied(s.doc, ops)
  if (holding) {
    // One step of a value dragged in a field: shown as a preview is, from the drawing as it is now.
    set({ ...settle(s, done.doc), base: s.base ?? s.doc })
    pending = [...pending, ...done.ops]
    return
  }
  record(done.doc, s.base ? [...pending, ...done.ops] : done.ops)
}

/** Whether the edits applied now are the steps of a value dragged in a field (`holdEdits`). */
let holding = false

/**
 * Makes the edits applied from now until `releaseEdits` one gesture, as a drag on the canvas is: a
 * value dragged with Alt in a field changes the drawing at every pixel, and as separate edits each
 * drew again what waits for an edit to be over (the panels at the side, the 3D views, the autosave).
 * Shown as they come, they are recorded as one step when released.
 */
export function holdEdits(): void {
  holding = true
  set({ scrubbing: true })
}

export function releaseEdits(): void {
  holding = false
  commit()
  set({ scrubbing: false })
}

/** Applies operations as one undoable step. Reports failures to the user and returns false. */
export function apply(ops: Op[]): boolean {
  try {
    applyOrThrow(ops)
    return true
  } catch (error) {
    toast((error as Error).message)
    return false
  }
}

/**
 * Shows the result of operations without recording them, always computed from the document as it
 * was when the gesture started. Follow with `commit` or `cancel`.
 */
export function preview(ops: Op[]): boolean {
  const s = get()
  const base = s.base ?? s.doc
  // The very same operations from the same drawing (the pointer moved within a step of the grid):
  // the same preview, kept, rather than the same drawing made again of new objects, which drew
  // everything dragged again at each movement of the pointer.
  if (shown && shown.base === base && shown.doc === s.doc && equalValues(shown.ops, ops)) return true
  try {
    roomsWaiting = false
    const done = applied(base, ops, true)
    set({ ...settle(s, done.doc), base })
    pending = done.ops
    shown = { base, ops, doc: get().doc }
    return true
  } catch (error) {
    set({ status: (error as Error).message.split('\n')[0] })
    return false
  }
}

/**
 * Merges every undo step taken since the history was `mark` entries long into one, so that a
 * request carried out in several edits (as the assistant does) is undone in one go.
 */
export function collapseHistory(mark: number): Step | null {
  const { past } = get()
  if (past.length <= mark + 1) return null
  const merged = past.slice(mark)
  const step = { doc: merged[0].doc, ops: merged.flatMap((one) => one.ops) }
  set({ past: [...past.slice(0, mark), step] })
  return step
}

export function commit(): void {
  const { base, doc } = get()
  if (!base) return
  // The rooms the preview left out, it having moved much: looked for once, in the same step.
  if (roomsWaiting && usePrefs.getState().autoRooms) {
    roomsWaiting = false
    const done = span('editor: edit', () => withRooms(base, { doc, ops: pending }))
    return record(done.doc, done.ops)
  }
  roomsWaiting = false
  record(doc, pending)
}

export function cancel(): void {
  const s = get()
  pending = []
  roomsWaiting = false
  if (s.base) set({ ...settle(s, s.base), base: null })
}

export function undo(): void {
  cancel()
  const s = get()
  const step = s.past.at(-1)
  if (step) set({ ...settle(s, step.doc), past: s.past.slice(0, -1), future: [...s.future, { doc: s.doc, ops: step.ops }] })
}

export function redo(): void {
  cancel()
  const s = get()
  const step = s.future.at(-1)
  if (step) set({ ...settle(s, step.doc), future: s.future.slice(0, -1), past: [...s.past, { doc: s.doc, ops: step.ops }] })
}

/**
 * Opens a drawing: its session and what is being done start afresh, every window closes, and how
 * the tools draw stays as it was. It writes its numbers as the user reads them (`readNumbers`),
 * whoever made it, without counting as a change to save.
 */
export function loadDocument(doc: Document, file: StoredFile | null): void {
  pending = []
  const read = numbersOps(doc, readNumbers())
  const written = read.length > 0 ? applyOps(doc, read) : doc
  // Its mosaics laid out, should a file written by hand not have put their pictures and views in their cells.
  const laid = mosaicsLayoutOps(written, registry)
  set({ ...session(laid.length > 0 ? applyOps(written, laid) : written, file), ...IDLE })
  closeWindows()
}

/** What a session holds, to take it out of the store whole. */
const SESSION_KEYS = Object.keys(session(createDocument(), null)) as (keyof Session)[]

/**
 * The open drawing with its history and where in it the user is, to keep aside while the drawing of
 * another tab is shown (`tabs.ts`). A gesture in progress is given up first: it is only a preview.
 */
export function sessionNow(): Session {
  cancel()
  holding = false
  const s = get()
  return Object.fromEntries(SESSION_KEYS.map((key) => [key, s[key]])) as unknown as Session
}

/**
 * Shows a drawing kept aside by `sessionNow`, as it was left, its history with it; what was being
 * done (the tool, a shape begun) starts afresh, as when a drawing is opened.
 */
export function showSession(kept: Session): void {
  pending = []
  roomsWaiting = false
  set({ ...kept, ...IDLE })
  closeWindows()
}

/**
 * Changes the open drawing, and each state of it that undo and redo go back to, by the operations
 * `opsFor` gives for each, outside the history: how the user reads is not an edit of the drawing,
 * so it takes no step of undo, an undo does not bring the old way back, and a drawing that was
 * saved stays so. A gesture in progress is dropped first.
 */
export function restate(opsFor: (doc: Document) => Op[]): void {
  cancel()
  const s = get()
  const made = new Map<Document, Document>()
  const fix = (doc: Document): Document => {
    let done = made.get(doc)
    if (!done) {
      const ops = opsFor(doc)
      made.set(doc, (done = ops.length > 0 ? applyOps(doc, ops) : doc))
    }
    return done
  }
  const doc = fix(s.doc)
  const again = (steps: Step[]) => (steps.some((step) => fix(step.doc) !== step.doc) ? steps.map((step) => ({ ...step, doc: fix(step.doc) })) : steps)
  const [saved, past, future] = [fix(s.saved), again(s.past), again(s.future)]
  if (doc === s.doc && saved === s.saved && past === s.past && future === s.future) return
  set({ ...settle(s, doc), saved, past, future })
}

/**
 * The tools that place an object as the place tool does, from a button of their own in a list of
 * tools (Column, beside Wall and Lintel): chosen, they hold what they place, and put one down at each
 * click. Openings and slots: what was set up last for the tool (`keepToolPlacing`), in a wall at first, its widest mode (#131).
 */
export const PLACING_TOOLS: Partial<Record<Tool, Placing>> = { column: { type: 'parametric', kind: 'arch.column' }, breakthrough: { type: 'parametric', kind: 'arch.wallopening', props: {} }, slot: { type: 'parametric', kind: 'arch.wallslot', props: {} }, roofopening: { type: 'parametric', kind: 'arch.roofopening', props: {} } }

/** Sets what the tool in use places (the type of an opening or a slot, its sizes), and keeps it for the next time the tool is chosen. */
export function keepToolPlacing(placing: Placing): void {
  const { tool } = get()
  if (tool in PLACING_TOOLS) PLACING_TOOLS[tool] = placing
  set({ placing })
}

/** Whether the tool in use puts down what `placing` holds: the place tool, or one of `PLACING_TOOLS`. */
export const placesObject = (tool: Tool): boolean => tool === 'place' || tool in PLACING_TOOLS

export function setTool(tool: Tool, placing: Placing | null = PLACING_TOOLS[tool] ?? null): void {
  const recentTools = [tool, ...get().recentTools.filter((one) => one !== tool)]
  const lastTool = repeatable(tool, placing) ? { tool, placing: placing && { ...placing, carried: false } } : get().lastTool
  set({ tool, placing, lastTool, recentTools, eyedropMaterial: false, brush: null, corner: null, placingRotation: 0, placingKept: false, calibration: null, measuring: null, drawLocks: {}, axisLock: null, drawLive: null, drawStep: 0, status: '' })
}

/**
 * Whether going back to a tool is worth remembering: not to Select or the hand, nor to what is set
 * up from where it was asked for (the scale of an imported plan, the views of a wall or a room).
 */
function repeatable(tool: Tool, placing: Placing | null): boolean {
  if (tool === 'select' || tool === 'hand' || tool === 'calibrate') return false
  return placing?.type !== 'elevation' && placing?.type !== 'views'
}

/** Goes back to the last tool chosen (`lastTool`), placing again what it placed if that is still in the drawing. */
export function repeatTool(): void {
  const last = get().lastTool
  if (!last) return
  if (last.placing?.type === 'instance' && !get().doc.nodes[last.placing.component]) return set({ lastTool: null })
  setTool(last.tool, last.placing)
}

/**
 * The selection as the plan's grips, sizes, temporary dimensions and hints take it: inside a view
 * gone into, only what the view holds. What it shows of the plan, picked there, is shown where the
 * view draws it (its outline, the grips of its sides), never by what the plan draws round it, whose
 * coordinates are not the view's.
 */
export function selectionHere(s: { doc: Document; scope: string; selection: string[] }): string[] {
  return s.doc.nodes[s.scope]?.type === 'elevation' ? s.selection.filter((id) => s.doc.nodes[id]?.parent === s.scope) : s.selection
}

export function select(ids: string[]): void {
  set({ selection: withoutHeldPieces(get().doc, ids), corner: null, measuring: null, viewPart: null })
}

/**
 * The view the selection was picked in, where an elevation draws it, with what was picked: a copy
 * of it pasted goes there (`elevationPasteOps`). Nothing to draw, so not part of the state; it
 * holds only while the selection is still what was picked.
 */
let picked: { view: string; ids: string[] } | null = null

/** Selects objects picked where the elevation `view` draws them. */
export function selectInView(ids: string[], view: string): void {
  select(ids)
  picked = { view, ids }
}

/** The view the selection was picked in, while it is still that selection; else null. */
export function pickedInView(): string | null {
  const selection = get().selection
  if (!picked || picked.ids.length !== selection.length || picked.ids.some((id, i) => id !== selection[i])) return null
  return get().doc.nodes[picked.view]?.type === 'elevation' ? picked.view : null
}

/** The parts of a view, a viewpoint or an elevation: its line or eye on the plan, and its picture. */
export type ViewPart = 'line' | 'view'

/** Selects a view by one of its parts, which Properties then opens on. */
export function selectViewPart(id: string, part: ViewPart): void {
  set({ selection: [id], corner: null, measuring: null, viewPart: part })
}

/** Selects the wall corner at a point, in place of any objects. */
export function selectCorner(at: Vec2 | null): void {
  set({ selection: [], corner: at })
}

/**
 * The layer of what is drawn or placed where the user is: the active one, but none inside a
 * component, whose content is drawn on the layer of each placement. Spread into the new node.
 */
export function layerHere(s: Pick<State, 'doc' | 'scope' | 'activeLayer'> = get()): { layer?: string } {
  const layer = layerIn(s.doc, s.scope, s.activeLayer)
  return layer === undefined ? {} : { layer }
}

export const isDirty = (s: Pick<Session, 'base' | 'doc' | 'saved'> = get()) => (s.base ?? s.doc) !== s.saved

/**
 * The drawing as it goes into its file: with the layer in use, so that it opens on it, unless that
 * is the first, on which it opens anyway. This is a copy made for writing and never the document:
 * choosing a layer is not an edit, and neither takes a step of undo nor counts as a change to save.
 */
export function forFile(doc: Document, s: Pick<Session, 'activeLayer' | 'eyes' | 'looks'> = get()): Document {
  const { meta, ...rest } = doc
  const { activeLayer: _, ...others } = meta ?? {}
  const kept = Object.hasOwn(doc.layers, s.activeLayer) && s.activeLayer !== layersOf(doc)[0].id ? { activeLayer: s.activeLayer } : {}
  const written = { ...others, ...kept }
  const out = withLooks(withEyes(rest, s.eyes), s.looks)
  return Object.keys(written).length > 0 ? { ...out, meta: written } : out
}

/**
 * `doc` with how each page's levels are shown (`looks`) written on its page, only what differs from
 * what is shown when nothing is said (`lookOf`): its 3D's in `view3d`, the levels drawn faint in `faint`.
 */
function withLooks<D extends Pick<Document, 'nodes'>>(doc: D, looks: State['looks']): D {
  let nodes: Document['nodes'] | null = null
  for (const [id, look] of Object.entries(looks)) {
    const page = doc.nodes[id]
    if (page?.type !== 'page') continue
    const view3d: Record<string, unknown> = { ...page.view3d }
    const faint: Record<string, unknown> = { ...page.faint }
    const put = (into: Record<string, unknown>, key: string, value: unknown, byDefault: unknown) => {
      if (value === undefined) return
      if (JSON.stringify(value) === JSON.stringify(byDefault)) delete into[key]
      else into[key] = value
    }
    put(view3d, 'closed', look.closed, false)
    put(view3d, 'below', look.below3d, LOOK.below3d)
    put(view3d, 'above', look.above3d, LOOK.above3d)
    put(view3d, 'spread', look.spread, 0)
    put(view3d, 'plans', look.plans, false)
    put(faint, 'below', look.below, LOOK.below)
    put(faint, 'above', look.above, LOOK.above)
    put(faint, 'shows', look.faintShows, LOOK.faintShows)
    put(view3d, 'shows', look.shows3d, LOOK.shows3d)
    // The other levels, only where they are set otherwise than the level shown: left out, they are as it is.
    if (look.others3d !== undefined) {
      const others: Record<string, unknown> = {}
      const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
      if (!same(look.others3d.shows, look.shows3d)) others.shows = look.others3d.shows
      if (look.others3d.closed !== (look.closed ?? false)) others.closed = look.others3d.closed
      if (look.others3d.plans !== (look.plans ?? false)) others.plans = look.others3d.plans
      if (Object.keys(others).length > 0) view3d.others = others
      else delete view3d.others
    }
    const { view3d: _, faint: __, ...rest } = page
    nodes ??= { ...doc.nodes }
    nodes[id] = { ...rest, ...(Object.keys(view3d).length > 0 ? { view3d } : {}), ...(Object.keys(faint).length > 0 ? { faint } : {}) } as typeof page
  }
  return nodes ? { ...doc, nodes } : doc
}

/** `doc` with where the eye of each page's 3D is (`eyes`) written on its page, rounded as a viewpoint's is. */
function withEyes<D extends Pick<Document, 'nodes'>>(doc: D, eyes: State['eyes']): D {
  let nodes: Document['nodes'] | null = null
  for (const [id, eye] of Object.entries(eyes)) {
    const page = doc.nodes[id]
    if (page?.type !== 'page') continue
    const round = (p: Vec2) => ({ x: Math.round(p.x), y: Math.round(p.y) })
    const pitch = eye.pitch === undefined ? undefined : Math.round(eye.pitch * 10) / 10
    const view3d = { ...page.view3d, a: round(eye.a), b: round(eye.b), eyeHeight: Math.round(eye.eyeHeight), ...(pitch ? { pitch } : { pitch: undefined }), ...(eye.fov !== undefined ? { fov: Math.round(eye.fov * 10) / 10 } : {}) }
    if (view3d.pitch === undefined) delete view3d.pitch
    nodes ??= { ...doc.nodes }
    nodes[id] = { ...page, view3d }
  }
  return nodes ? { ...doc, nodes } : doc
}
