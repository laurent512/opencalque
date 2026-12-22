import type { ModifierKind } from './modifiers'
import type { Op } from './ops'
import type { Primitive } from './primitives'
import type { Document, DrawingSettings } from './schema'
import type { Vec2 } from './geometry'

/** One row of a list parameter (`ParamDef` of type 'list'): its fields by key. */
export type ParamRow = Record<string, number | boolean | string>
/** What a parameter holds: a number, a boolean, a text, or for a list its rows. */
export type ParamValue = number | boolean | string | ParamRow[]

/** The most rows a list parameter is read with when its kind says no fewer (`ParamDef.most`): what drives a loop is capped. */
export const MOST_ROWS = 12

export interface ParamDef extends LinkedDef {
  key: string
  label: string
  /**
   * 'list' is a list of rows, each with the fields `items` gives (numbers, booleans, texts): a tall
   * unit's sections from the floor up. Stored as an array of objects in `props`, read with each
   * row's fields filled in and invalid rows left out, at most `most` of them.
   */
  type: 'number' | 'boolean' | 'string' | 'list'
  default: ParamValue
  /** For a list: the fields of each of its rows, none of them a list. */
  items?: ParamDef[]
  /** For a list: the most rows it is read with, `MOST_ROWS` when it does not say; those past it are left out. */
  most?: number
  /**
   * For a list: the rows an empty one stands for, given every value of the object (a tall unit with
   * no sections of its own has those its Contents says). Editors show them, and an edit starts from them.
   */
  emptyAs?: (props: Record<string, any>) => ParamRow[]
  /** For a list: what the button that adds a row says ("Add on top"), in English, translated as the kind's other texts are. */
  adding?: string
  /**
   * For a list whose rows stand one over the other from the first up (a tall unit's sections):
   * editors show them as they stand, the last at the top, as a picture of the stack whose blocks are
   * picked to be edited, and add a row on top.
   */
  upward?: boolean
  /**
   * For a field of the rows of a list: the rows whose value of it the kind works out rather than
   * takes (a filler's height, what the other sections leave). Editors show it, as the list's `laid`
   * gives it, and let it not be typed.
   */
  auto?: (row: ParamRow) => boolean
  /**
   * For a field of the rows of a list: editors offer to give the value of the row being edited to
   * every row that shows the field (`shown`), all at once (a door's hinge, its handle's height, to
   * every door of a tall unit).
   */
  spreads?: boolean
  /** For a choice among the fields of a row: what the row's other fields become when it is chosen (a fridge its usual height). */
  sets?: (value: string) => ParamRow
  /**
   * For a choice that stands for the rows of a list until the list has its own (a base unit's Fronts,
   * which gives its sections): the list's key. Editors show the choice as Custom while the list has
   * rows of its own, and choosing a value takes them out, so that what is chosen is drawn again.
   */
  presets?: string
  /** For a list: its rows with the values the kind works out filled in (`auto`), as many and in the same order, given every value of the object. */
  laid?: (props: Record<string, any>) => ParamRow[]
  /** For a string parameter: the allowed values, shown as a dropdown. */
  options?: string[]
  /**
   * For a choice: those of its `options` editors offer, given every value of the object (defaults
   * filled in), for a field of a list's rows those of the object, not of the row: what may go under a
   * sink. A value already chosen stays shown and drawn; `options` alone says what is valid.
   */
  offered?: (props: Record<string, any>) => string[]
  /**
   * Set on a number that is a length in mm, so editors can show and take it in the user's unit; an
   * angle, in degrees, so they can say so; or a percentage, from 0 to 100, which editors keep
   * within those bounds (a slider). What draws it must still take a value outside them, from a file.
   */
  unit?: 'length' | 'angle' | 'percent'
  /**
   * Whether editors show the parameter, given every value of the object (defaults filled in): a
   * door's open angle means nothing once it slides. Hidden, it keeps its value. Only kinds written
   * in code have it; with none, it is always shown.
   */
  shown?: (props: Record<string, any>) => boolean
  /**
   * The heading editors show it under, in English, translated as the kind's other texts are, given
   * every value of the object: a base unit's Worktop, its Sink or its Hob, its Fronts. Those that say
   * none are under the kind's name.
   */
  group?: string | ((props: Record<string, any>) => string)
  /**
   * For a choice: the key of a yes-or-no whose false editors offer as its first value, None (a base
   * unit with no worktop, before a plain worktop, a sink and a hob): chosen, it sets that false; any
   * other value sets it back to true. The two are kept apart in the object as they always were.
   */
  none?: string
  /** For a choice among a few short words: shown as buttons side by side rather than a list to open (Left, Centre, Right). */
  segmented?: boolean
  /**
   * For a choice: each value shown as a picture of the object with it, seen from above ('plan': a
   * base unit's sink or hob, its draining board) or from in front ('front'), rather than by its word.
   * A choice that stands for a list's rows (`presets`) is pictured from in front by itself.
   */
  pictures?: 'plan' | 'front'
  /**
   * The key of the parameter it says more about, a sub-property: one it means something only with
   * some values of (a base unit's sink width, under what is on its worktop; a roof's pitch, under its
   * shape; a door's hinge, under its type). Editors show it set in right under that one,
   * wherever it is listed. Every parameter whose `shown` hangs on another says so
   * (`warehouse/test/subproperties.test.ts`).
   */
  under?: string
  /** What a model is told more of it (`drawingGuide`), in English, where its key and its default do not say what it counts. */
  said?: string
}

/**
 * How a field goes with the others of its object, so that editors show it (the owner's choice: the
 * numbers of a stair are tied by two calculations, which a flat list did not say).
 */
export interface LinkedDef {
  /** What editors call it under its heading, which says the rest ("Number", under Steps), in English, translated as the kind's other texts are. */
  short?: string
  /** The keys of the fields that change when it is typed, and that said in a sentence, with what stays, in English, translated as the kind's other texts are. */
  moves?: string[]
  moved?: string
}

/** A sentence said of an object, in English, translated as its kind's other texts are, with its `{names}` filled in: lengths, in mm, written in the user's unit, and counts. */
export interface Remark {
  text: string
  lengths?: Record<string, number>
  counts?: Record<string, number>
}

/**
 * A number a kind works out from its parameters rather than keeps (a stair's step height, its height
 * over its rises), which editors show among them; typed, it sets those that make it so. Never stored.
 */
export interface WorkedDef extends LinkedDef {
  key: string
  /** In English, translated as the kind's other texts are, and so is `note`, said when the pointer rests on it. */
  label: string
  note?: string
  /** A length, in mm, or a percentage, typed as a number. */
  unit?: 'length' | 'percent'
  /** For a number that goes from 0: the most it can be, which editors keep it to. Without it, 0 is not taken. */
  max?: number
  /** The key of the parameter it is shown after. */
  after: string
  /**
   * Whether it is shown in place of that parameter, which editors then never show: what people count
   * is not what is kept (a stair's steps, the floor it comes up to among them; kept, its treads).
   */
  instead?: boolean
  /** For a number with no row of its own, said beside its heading: how, its `{value}` filled in ("{value} high"), translated as the kind's other texts are. */
  aside?: string
  /** What is wrong with it as it is, and what would be better, given every value of the object: editors mark it, and say so when the pointer rests there. None when it is right. */
  warn?: (props: Record<string, any>) => Remark[]
  /** The heading it goes under, when not that of the parameter it is shown after. */
  group?: string
  /** Its value, and the parameters that bring it as near `value` as they can, given every value of the object as it is drawn where it stands (`propsInPlace`). Without `set`, it is shown and never typed. */
  get(props: Record<string, any>): number
  set?(props: Record<string, any>, value: number): Record<string, unknown>
}

/**
 * How an object goes against a wall's face (`ParametricKind.mount`): fixed on it at a height
 * ('wall': a socket, a switch), or standing on the floor with its back against it ('floor': a hob,
 * a sink, a fridge, a washbasin).
 */
/**
 * Where the line of a view crosses an object, in the object's own coordinates (the `cut` of its
 * `front`, `side` and `back`): a point p of it is in front of the line, between the line and whoever
 * looks, where `toward.x * p.x + toward.y * p.y > at`, on the line where they are equal, and beyond
 * it, seen, where less. `toward` points at the viewer: the further along it, the nearer.
 */
export interface ViewCut {
  toward: Vec2
  at: number
}

export interface Mount {
  on: 'wall' | 'floor'
  /** The Y of its own laid along the face. Defaults to 0. */
  back?: number
  /** Which way along its own Y it stands out of the wall: 'down' (+Y, the default) or 'up'. */
  out?: 'down' | 'up'
  /** For an object fixed on a wall: how high above the floor it usually is, in mm, to its centre (or its underside, by `measured`). */
  height?: number
  /**
   * What its height above the floor is measured to: its centre (a socket, a switch: the default),
   * or its underside (a wall cabinet, as a fitter measures it). Its `front` is drawn from that point.
   */
  measured?: 'centre' | 'bottom'
  /**
   * How far out of the face its back may stand and still be against the wall, in mm: a kitchen
   * unit set a few centimetres off for the pipes behind it, and a hood or a wall cabinet in line
   * with it. It then follows the wall and shows in its elevations as one on the face does. 0, the
   * default, for what is on the face itself (a socket).
   */
  standOff?: number
}

/**
 * A connection of an object, which links join (`link` nodes, `networks/`): a switch gives control
 * ('out'), a light takes it ('in'). What goes through it is an open word, `carries`: 'control' for
 * now; a cable, cold or hot water, a drain later, without a change of format.
 */
export interface Port {
  key: string
  label: string
  carries: string
  way: 'out' | 'in'
  /**
   * Whether the object is left unconnected while nothing is linked here: a light that no switch
   * controls. A socket's control is not: most sockets are on all the time.
   */
  required?: boolean
}

/** What a parametric object can know about its surroundings when it is drawn. */
export interface BuildEnv {
  /** Thickness of the wall the object sits in, when it is an opening placed on one. */
  wallThickness?: number
  /**
   * For what is set in a roof (`ParametricKind.roof`), over a slope of one: how steep the slope is
   * along the object's own Y, in degrees, and how thick the roof is there, measured upright.
   */
  pitch?: number
  roofThickness?: number
}

/**
 * What an object cuts out of the roofs of its plan over it (#94, #112): `cut`, its outline on the
 * plan in its own coordinates, told the slope it is in (`BuildEnv.pitch`, `roofThickness`), taken
 * out of every slope over it. `open`: the roof is not there at all, the walls and ceilings under it
 * as where no roof is (a storey above going up through a lower roof); else the ceiling under the
 * roof is cut too, and its solids are laid in the slope (a roof window): their heights over the
 * underside of the roof there, measured upright as the roof's thickness is.
 */
export interface RoofCut {
  cut(props: Record<string, any>, env: BuildEnv): Vec2[] | null
  open?: boolean
}

/** A ready configuration of a parametric kind (`ParametricKind.models`): its name, what it is, and the parameters it is placed with. */
export interface KindModel {
  id: string
  label: string
  description?: string
  /** Other words it is searched by, as its kind's `keywords`. */
  keywords?: string
  props: Record<string, ParamValue>
}

/** An object type drawn from parameters. `build` returns primitives in local coordinates (origin = insertion point). */
export interface ParametricKind {
  kind: string
  label: string
  description?: string
  /**
   * Other words the object library finds it by, besides its name, separated by spaces, in English
   * ("tv telly screen" for a television). Translated as one text, as its label is, into the words
   * people search with in each language; both the English and the translation are searched.
   */
  keywords?: string
  /**
   * Where the component library lists it, among the components of the same kind: a room
   * ('living', 'dining', 'bedroom', 'office'), one of the libraries' ids ('bathroom', 'kitchen',
   * 'electrical'), 'architecture' or 'annotation'; any other is a section of its own. Left out, it
   * is listed with the other objects.
   */
  category?: string
  /**
   * The tool of the editor that draws it (a lintel, drawn by its two ends with the Lintel tool):
   * it is then not offered in the object library, the tool being where it is found.
   */
  drawnBy?: string
  params: ParamDef[]
  /**
   * Ready configurations of it, offered in the object library and as commands beside it, each under
   * its own name: a base unit with a sink on it, with a hob, a dishwasher behind its front. They are
   * the same kind, only placed with other parameters (`props`, over its defaults), and once placed
   * nothing tells them apart from one set so by hand. `id` names its command (`place.<id>`).
   */
  models?: KindModel[]
  /**
   * Makes the object a wall opening (door, window): the stretch of its local X axis that it cuts
   * out of a wall it is placed on. Such objects also snap to walls when placed or dragged.
   */
  opening?(props: Record<string, any>): { from: number; to: number }
  /**
   * For an opening that does not start at the floor: the key of the length parameter that is how
   * high above the floor it starts (a window's sill). An elevation then moves it up and down by it.
   */
  sill?: string
  /**
   * Makes the object one that goes against the face of a wall: fixed on it (`on: 'wall'`: a socket,
   * a switch, a wall light) or standing on the floor against it (`on: 'floor'`: a hob, a sink, a
   * fridge). Placed or dragged, it is laid against the face nearest the pointer, centred under the
   * pointer and kept within the face, and it follows that wall when the wall is changed. Its back is
   * the line of its own Y = `back` (0 when left out), laid along the face; it stands out of the wall
   * towards its own +Y, or -Y when `out` is 'up'. `height`, for one fixed on a wall, is how high
   * above the floor it usually is, in mm (to its centre), unless the object says otherwise (`z`).
   */
  mount?: Mount
  /**
   * Made of a material as a wall is (a column), the object's `material`: what its plan draws closed
   * and leaves unfilled is its mass, cut by the plan, painted with the walls of that material as one
   * shape and in its look, white while it is not specified. Editors offer a Material for it as they
   * do for a wall.
   */
  material?: boolean
  /**
   * How high above the floor it stands, in mm, when the object does not say (`z`): a roof, on top
   * of walls of the usual height. Left out, it stands on the floor (or, fixed on a wall, at its
   * `mount`'s height).
   */
  standsAt?: number
  /**
   * Hangs from the ceiling over it (a ceiling light, a pendant, a spot): in 3D the heights of its
   * solids are measured from the ceiling, 0 there and below it negative (a pendant's shade from
   * -900 to -700), unless the object is given a height above the floor (`z`), which its underside
   * is then at (a strip under a wall cabinet). Editors say "Ceiling" where its height is left out.
   */
  hangs?: boolean
  /**
   * The outline on its plan, in its own coordinates, of what it is over: a roof, the walls it
   * covers. A view whose line has both its ends inside it is taken under it, a view of a room's
   * wall, and does not draw it; one from outside, or a section across the whole, does.
   */
  overhead?(props: Record<string, any>): Vec2[]
  /**
   * The length parameter that is its size along its own X axis, from its insertion point: a door's
   * or a window's width. With it, the object is stretched on the canvas by the two ends of that
   * size, each moving alone, rather than scaled as a whole.
   */
  size?: {
    x: string
    /**
     * Its two ends move anywhere, as a wall's do, each alone, the object turning to lie between
     * them (a lintel), rather than only along its own X axis (a door, which keeps to its wall).
     */
    free?: boolean
    /**
     * The length parameter that is its size across its own X axis, centred on that axis, when it
     * has one, with how wide it is drawn (a lintel of wood, a boxing: its width; none for a steel
     * profile, whose width is its height's): its two long sides are then dragged across on the
     * canvas, as a wall's faces are, the side across staying where it is. The two ends of one whose
     * ends lie anywhere (`free`) are dragged along it too, its direction kept (`stretchEdges`).
     */
    across?: (props: Record<string, any>) => { key: string; width: number } | undefined
  }
  /**
   * The object as a box to resize on the canvas, as a rectangle is, its knob above turning it.
   * `bounds` is the box it fills in its own coordinates (the insertion point at 0, 0); `resize`
   * gives the parameters that make it fill a box of another width or height (only what changed is
   * given), rounded to what it can be. The object is then placed so that
   * the side or corner held still stays where it was.
   */
  box?: {
    bounds(props: Record<string, any>, env?: BuildEnv): { left: number; top: number; right: number; bottom: number }
    resize(props: Record<string, any>, size: { width?: number; height?: number }, env?: BuildEnv): Record<string, unknown>
  }
  build(props: Record<string, any>, env: BuildEnv): Primitive[]
  /**
   * How it looks in an elevation, seen from in front, in its own coordinates: X along its own X,
   * Y down from its insertion point at the floor (a door goes up from 0 to minus its height), or
   * from its centre at its height above the floor for an object fixed on a wall (`mount`). Left
   * out, an elevation draws a door or a window as the box its opening and its height make, and
   * what is fixed on a wall as a small square. `cut`, given when an elevation or a section draws it
   * standing in view, says where the view's line crosses it, for a kind that draws itself cut there.
   */
  front?(props: Record<string, any>, cut?: ViewCut): Primitive[]
  /**
   * How it looks in an elevation seen from its side (from either end of its own X, the elevation
   * mirroring it as it must): X along its own Y, from its back (0, against the wall) to its front,
   * Y as for `front`. An elevation that sees it more from the side than from in front (past 45°)
   * draws this; left out, the box its plan and its `height` make.
   */
  side?(props: Record<string, any>, cut?: ViewCut): Primitive[]
  /**
   * How it looks in an elevation seen from behind, in the same terms as `front` (X along its own X,
   * which an elevation from behind mirrors). For what stands free: a table, a chair, an island.
   * Left out, the box its plan and its `height` make.
   */
  back?(props: Record<string, any>, cut?: ViewCut): Primitive[]
  /**
   * How tall it stands on the floor, in mm: furniture, appliances. An elevation draws what stands
   * in front of the face it looks at as a box of its width and this height (or by its `front`).
   * Left out, it is not drawn there.
   */
  height?(props: Record<string, any>): number
  /**
   * How tall it is where it stands, when that is not its `height` parameter, given `room`: how high
   * the top of the wall it is against is over its underside (of its page's walls when it is against
   * none). A wall cabinet up to the ceiling is `room`; a tall unit of sections as high as they are,
   * or `room` with a filler. Null when its `height` stands. Worked out each time it is drawn
   * (`heightInPlace`, `propsInPlace`), never stored.
   */
  heightIn?(props: Record<string, any>, room: number): number | null
  /**
   * Which way it climbs from the floor it is on to another, for what goes from floor to floor (a
   * stair): given no `height` of its own, it is as high as from one floor to the other on a level,
   * the slab between them included (`storeyClimb`), and its `height` parameter's default elsewhere.
   * Where it comes up to a floor, its `solids` and its views are told how thick that floor's slab is,
   * in mm, as `arrivalSlab` among its parameters (never stored), to close its last rise up to it.
   */
  climbs?(props: Record<string, any>): 'up' | 'down'
  /** The numbers it works out from its parameters, shown among them and typed to set them (`WorkedDef`). */
  worked?: WorkedDef[]
  /**
   * The parameters that make it `height` tall where its height is worked out (`heightIn`, `climbs`), when a
   * height is typed or dragged: a wall cabinet that no longer goes up to the ceiling. For a kind
   * with no `height` parameter, the parameters that make its `height` that much when its top or
   * bottom is dragged in an elevation: a range hood's chimney. Left out, or null, its height cannot
   * be set there: it is shown, not typed.
   */
  heightSet?(props: Record<string, any>, height: number): Record<string, unknown> | null
  /**
   * Lines across its front that an elevation lets be dragged up and down, as heights above where it
   * stands: a tall unit's lines between its sections. Left out, it has none.
   */
  splits?(props: Record<string, any>): number[]
  /** The parameters that put the `i`-th of its `splits` at `at` above where it stands (only what changes), or null when it cannot be moved. */
  moveSplit?(props: Record<string, any>, i: number, at: number): Record<string, unknown> | null
  /**
   * What it is made of in 3D, for a viewpoint's view (`massing`): slabs standing from a bottom to a
   * top, each an outline in its own coordinates (as `build` draws), with holes. What identifies it
   * is given its shape there, as a hole or as what stands out: a sink's bowls sunk into its worktop
   * and its tap, a hob's glass. Left out, it is the outline its plan draws, raised to its `height`.
   * An opening (a door, a window) is told the thickness of its wall, as `build` is, and its heights
   * are above the floor; left out, it is the hole it cuts, with glass across it if it starts above
   * the floor.
   */
  solids?(props: Record<string, any>, env: BuildEnv): KindSolid[]
  /**
   * The opening it goes through to another floor, in 3D (`Stairwell`): a stair's. Left out, or
   * null, it opens nothing.
   */
  stairwell?(props: Record<string, any>): Stairwell | null
  /** What it cuts out of the roofs over it, and how (`RoofCut`): a roof window, a roof opening. Placed, it turns down the slope under it. */
  roof?: RoofCut
  /**
   * What it writes beside itself on the plan, upright however it is turned: an opening through a
   * ceiling its code, its number and its sizes ("DD 3", "30 × 40"). Objects of kinds that say it
   * are numbered as they are placed, in one count, their number being their name. Its place is
   * dragged by a grip of its own.
   */
  caption?: Caption
  /**
   * Its connections, which links join to those of other objects: a switch's control, given out, one
   * more for a double switch; a light's, taken in. Left out, it has none and nothing links to it.
   */
  ports?(props: Record<string, any>): Port[]
}

/**
 * The opening a stair goes through, in 3D (`ParametricKind.stairwell`): an outline in its own
 * coordinates, cut out of the ceiling over it when it goes 'up' to the floor above, or out of the
 * floor, and of the ceilings under it, when it goes 'down' to the floor below, with walls round it `depth` deep and that floor at
 * their foot, so that what is seen through it is a stairwell (left out where the level under it is shown). 'floor' cuts it out of the floor into
 * the level under it, out of that level's ceilings, with no walls round it (an opening through a
 * floor); on the lowest level, where nothing is under it, it opens nothing.
 */
export interface Stairwell {
  outline: Vec2[]
  way: 'up' | 'down' | 'floor'
  /** How far below the floor the floor under it is, in mm: for one going down. */
  depth?: number
}

/** What an object writes beside itself on the plan (`ParametricKind.caption`). */
export interface Caption {
  /** Its lines, from the top, given the object's name (its number) and how the drawing writes lengths. */
  text(props: Record<string, any>, name: string, drawing: DrawingSettings): string[]
  /** Where the middle of its first line's foot is, in the object's own coordinates. */
  at(props: Record<string, any>): Vec2
  /** The parameters that put it at `p`, in the object's own coordinates, when its grip is dragged there. */
  move(props: Record<string, any>, p: Vec2): Record<string, unknown>
  /**
   * What a table of openings and slots says of it (`breakthroughs`): its code and the name of its
   * type, in English ("DD", "Ceiling opening"), and its sizes in mm: its width, its length on the
   * plan or its height in a wall, and how deep it goes when it does not go through.
   */
  listed(props: Record<string, any>): { code: string; type: string; width: number; height: number; depth?: number }
}

/** A slab of an object in 3D (`ParametricKind.solids`), in the object's own coordinates. */
export interface KindSolid {
  outline: Vec2[]
  holes?: Vec2[][]
  /** From and to, in mm above where the object stands: the floor, or its height above it. */
  bottom: number
  top: number
  /**
   * What it looks like: as the object (the default), dark (a hob's glass), metal (a sink, a tap),
   * light (what gives light: a lamp's shade, a spot's lens, a strip), or glass, seen through (a
   * window's panes). A slab of light glows in 3D views and lights what is round it.
   */
  finish?: Finish | 'glass'
  /**
   * For a slab of light: it shines down in a cone this many degrees across (a spot, 40). Left out,
   * all round (a bulb, a shade, a strip, from points along its length).
   */
  beam?: number
  /**
   * Its outline at its top, when it narrows or widens as it goes up (a hood's canopy): as many points
   * as `outline`, each where that one has gone. Ignored on a slab with holes.
   */
  upper?: Vec2[]
  /**
   * Where its underside or its top slopes (a roof's slope): how high it is over each point of its
   * outline, as many as `outline`, in a plane; `bottom` and `top` then the lowest and the highest
   * of them. Ignored on a slab with holes.
   */
  bottoms?: number[]
  tops?: number[]
  /** Stands up to the ceiling over it, whatever `top` says, when the ceiling is higher than its bottom: a hood's chimney, or its box. */
  toCeiling?: boolean
  /**
   * For a door or a window: seen only from that side of its wall, its own +Y (1) or -Y (-1). A leaf
   * opened out of a room is left out of a view from inside it, where through the doorway it would
   * seem to close it.
   */
  side?: 1 | -1
}

/** What a slab looks like in a view: as the object, dark, metal, or giving light. */
export type Finish = 'plain' | 'dark' | 'metal' | 'light'

/** What a command can see and do. Documents are immutable: changes go through `apply`. */
export interface CommandHost {
  doc: Document
  /** The page or component currently being edited. */
  scope: string
  selection: string[]
  /** The layer new objects go on; none inside a component, whose content takes the layer of each placement. */
  activeLayer?: string
  apply(ops: Op[]): void
}

export interface Command {
  id: string
  title: string
  run(host: CommandHost): void
}

export interface ExtensionApi {
  registerParametric(kind: ParametricKind): void
  registerCommand(command: Command): void
  registerModifier(kind: ModifierKind): void
}

export interface Extension {
  id: string
  name: string
  version: string
  /**
   * Translations of the texts this extension shows (labels, descriptions, option names, command
   * titles), by language code and then by the English text. Option values stored in documents
   * stay in English; only what is displayed is translated.
   */
  translations?: Record<string, Record<string, string>>
  activate(api: ExtensionApi): void
}

export class Registry {
  readonly extensions: Extension[] = []
  readonly parametric = new Map<string, ParametricKind>()
  readonly commands = new Map<string, Command>()
  /** Modifier kinds contributed by extensions. The built-in ones are not in here; see `modifierKind`. */
  readonly modifiers = new Map<string, ModifierKind>()
  /** The translations of every extension in use, merged, by language code. */
  readonly translations: Record<string, Record<string, string>> = {}
  /** Goes up whenever the set of extensions changes, so that what was worked out with the old set is not reused. */
  version = 0

  use(extension: Extension): this {
    this.version++
    extension.activate({
      registerParametric: (kind) => this.parametric.set(kind.kind, kind),
      registerCommand: (command) => this.commands.set(command.id, command),
      registerModifier: (kind) => this.modifiers.set(kind.type, kind),
    })
    for (const [language, texts] of Object.entries(extension.translations ?? {})) {
      this.translations[language] = { ...this.translations[language], ...texts }
    }
    this.extensions.push(extension)
    return this
  }

  /** Forgets every extension, so a different set can be put in use. The registry object stays the same. */
  clear(): this {
    this.version++
    this.extensions.length = 0
    this.parametric.clear()
    this.commands.clear()
    this.modifiers.clear()
    for (const language of Object.keys(this.translations)) delete this.translations[language]
    return this
  }

  /** Props of a parametric node completed with the kind's defaults. */
  resolveProps(kind: ParametricKind, props: Record<string, unknown>): Record<string, any> {
    return resolveParams(kind.params, props)
  }
}

/**
 * Values completed with the defaults of `params`: each that is not of its parameter's type, or not
 * one of its options, is its default. A list keeps its rows that are objects, each completed with the
 * fields of its rows the same way, at most as many as it says (`most`); one that is not an array is its default.
 */
export function resolveParams(params: ParamDef[], props: Record<string, unknown>): Record<string, any> {
  const out: Record<string, unknown> = {}
  for (const p of params) {
    const value = props[p.key]
    if (p.type === 'list') {
      const rows = Array.isArray(value) ? value.slice(0, Math.max(0, p.most ?? MOST_ROWS)).filter((row): row is Record<string, unknown> => !!row && typeof row === 'object' && !Array.isArray(row)) : null
      out[p.key] = rows ? rows.map((row) => resolveParams(p.items ?? [], row)) : p.default
      continue
    }
    const valid = typeof value === typeof p.default && (!p.options || p.options.includes(value as string))
    out[p.key] = valid ? value : p.default
  }
  return out
}

/** The rows of a list parameter as an object has them, the defaults filled in: its own, or when it has none those its kind says an empty list stands for (`emptyAs`). */
export function rowsOf(param: ParamDef, props: Record<string, any>): ParamRow[] {
  const own = Array.isArray(props[param.key]) ? (props[param.key] as ParamRow[]) : []
  if (own.length > 0 || !param.emptyAs) return own
  try {
    return param.emptyAs(props).slice(0, Math.max(0, param.most ?? MOST_ROWS)).map((row) => resolveParams(param.items ?? [], row) as ParamRow)
  } catch {
    return []
  }
}
