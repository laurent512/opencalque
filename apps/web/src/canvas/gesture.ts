import type { StretchEdge, Alignable, Bounds, Clearance, ElevationItem, ElevationSide, ElevationWall, ElevationWallEdge, Filleted, Node, NodeOf, Op, ResizeFrame, Vec2 } from '@opencalque/core'

/** What something dragged in an elevation lines up with (`elevationEdges`). */
export type ElevationEdges = { xs: number[]; ys: number[]; middles: number[] }
import type { Tool } from '../tools'

/** The interaction in progress on the canvas. Each kind is handled by its gesture module (`gestures/`). */
/** A chain of dimensions being drawn: its first dimension, and once there is a second, the group that holds them. */
export type DimensionChain = { first: string; group?: string }

export type Gesture =
  | { kind: 'idle' }
  /** Button down on an object: becomes a move once the pointer travels far enough. */
  /**
   * With `beside`, the press was on no object but inside the box around the selection: released
   * without moving, it lets the selection go. With `picks`, it was on an object not selected inside
   * that box: dragged, the selection moves; released without moving, that object is selected. With
   * `enters`, it was in the picture of the view selected alone: released without moving, it goes into it.
   */
  | { kind: 'press'; at: Vec2; start: Vec2; nodes: Node[]; beside?: boolean; picks?: string; drops?: string; enters?: NodeOf<'elevation'> | NodeOf<'planview'> }
  /** The connect tool has taken a switch (or a light): the next clicks link it to what it controls (or what controls it). */
  | { kind: 'connect'; from: string }
  /** The tag tool has taken the door or window `of`: its tag follows the pointer until a click puts it down. */
  | { kind: 'tag'; of: string }
  /** A section line being drawn: where it starts, its end to click. */
  | { kind: 'section'; from: Vec2 }
  /** An object of the plan dragged where an elevation shows it: across the view along its wall, up and down for its height. */
  /** `box` is where the view drew it when it was taken, `levels` the level lines drawn across it, and `edges` what it lines up with there (`elevationEdges`). */
  | { kind: 'elevated'; view: NodeOf<'elevation'>; node: NodeOf<'parametric'> | NodeOf<'instance'>; start: Vec2; role: 'opening' | 'fixed' | 'standing'; raises: boolean; box: Bounds; levels: number[]; edges: ElevationEdges }
  /** A side of the box an elevation draws an object of the plan in, dragged: the side across stays where it is (`elevationSideOps`). */
  | { kind: 'grip'; view: NodeOf<'elevation'>; item: ElevationItem; side: ElevationSide; start: Vec2; edges: ElevationEdges }
  /** A line across an object an elevation draws, dragged up and down (`elevationSplitOps`): the `index`-th, which was at `y` in the drawing. */
  | { kind: 'split'; view: NodeOf<'elevation'>; item: ElevationItem; index: number; y: number; start: Vec2; edges: ElevationEdges }
  /** `moving` and `others` are what is moved and what it can line up with, as they stood when the move began, or on the page it was carried to (`carriedTo`, `pageCarry.ts`). */
  | { kind: 'move'; start: Vec2; nodes: Node[]; moving: Alignable | null; others: Alignable[]; carriedTo?: string | null }
  /** With `grab`, the handle was taken that far from its point (the arrow at an end of a view, anywhere along it), which it keeps as it is dragged. */
  | { kind: 'handle'; node: Node; index: number; grab?: Vec2 }
  /** A wall corner being dragged: every wall end at `from` follows, or with `only` just that wall's. */
  | { kind: 'corner'; from: Vec2; only?: string }
  /** A corner of a crop being dragged; `fixed` is the opposite corner, which stays where it is. */
  | { kind: 'crop'; node: Node; index: number; fixed: Vec2 }
  /** A picture of a mosaic framed in its cell: made larger from a corner of the whole of it, the corner across (`fixed`) staying; or moved in it, `fixed` null. */
  | { kind: 'framing'; node: NodeOf<'image'>; fixed: Vec2 | null; start: Vec2 }
  /** A corner of the box around the selection being dragged: everything scales about the opposite corner. */
  | { kind: 'scale'; nodes: Node[]; pivot: Vec2; corner: Vec2 }
  /** A box-shaped node (a rectangle, an ellipse) resized by grip `grip` of its frame (see resize.ts). */
  | { kind: 'resize'; node: Node; grip: number }
  /** The knob of that box being dragged: everything turns about the middle of the box. `from` is the angle the drag started at. */
  /** `box`: the box of a selection with no turn of its own (a group, several things), turned with the pointer while it is dragged. */
  /** `start`: the angle the box stands at when the drag starts, which Shift's steps of 15° count from 0 of. */
  | { kind: 'rotate'; nodes: Node[]; pivot: Vec2; from: number; start: number; box?: ResizeFrame }
  /** The knob of a selected view's line being dragged: the line turns about its middle (`pivot`), from the way it ran (`start`, in degrees) as the pointer goes round from the angle it started at (`from`, in radians). */
  | { kind: 'viewTurn'; node: NodeOf<'elevation'>; pivot: Vec2; from: number; start: number }
  /**
   * The length of a temporary dimension dragged with Alt, as a number field's is (`scrub`): the
   * object measured (`node`, as it was) moves so that it is that far, a millimetre a pixel, ten with
   * Shift. `index` is its place in their whole list, `measured` it as it was, `from` where the press was across the screen.
   */
  | { kind: 'clearance'; node: Node; measured: Clearance; index: number; from: number }
  /** `slab`: the slab the press was inside, with nothing else there, which a click (no drag) selects. */
  | { kind: 'marquee'; start: Vec2; keep: string[]; slab?: string }
  /**
   * A two-point shape whose first point is set. `press` is where and when the button went down,
   * until it is released. `origin`, `segments` and `since` describe the run of chained shapes this
   * one continues: where it began, how many are drawn, and when the last one was finished; `run`,
   * the points of a run of walls placed so far, `origin` to `start`, which the next lines up with.
   */
  | { kind: 'draw'; id: string; start: Vec2; press: (Vec2 & { time: number }) | null; origin: Vec2; segments: number; since: number; chain?: DimensionChain; run?: Vec2[] }
  /** A dimension whose two points are set; the pointer now chooses how far its line stands off. `segments`: the dimensions of its chain placed before it. */
  | { kind: 'offset'; id: string; a: Vec2; b: Vec2; segments: number; chain?: DimensionChain }
  /**
   * A chain of dimensions on one line (In line, in the tool's bar), going on from the last one
   * placed: each click adds the next, from `last` (the point it ended on) to the point clicked,
   * along `dir`, its line where the first one's is: `line` is that line's distance from `from`, a
   * point of the first one, across `dir`.
   */
  | { kind: 'chain'; id: string; last: Vec2; from: Vec2; dir: Vec2; line: number; chain: DimensionChain }
  /** An arc whose two ends are set; the pointer now chooses a point it goes through. */
  | { kind: 'arc'; id: string; a: Vec2; b: Vec2 }
  /** The fillet tool has taken its first line or wall, clicked at `at` (the side of it kept); the pointer now chooses the second. */
  /**
   * Fillet has taken its first line or wall by its end `end`, the one it joins. `shown`: the corner
   * previewed, what it changes and makes (`ids`) and the two ends that meet, kept while the pointer stays on it.
   * `refused`: the ends last crossed out and why, kept while the pointer is on one of them.
   */
  | { kind: 'fillet'; first: Filleted; end: 'a' | 'b'; shown?: { ops: Op[]; ids: string[]; ends: Vec2[] }; refused?: { blocked: Vec2[]; why: string } }
  /** The offset tool has taken `node`; the pointer now chooses how far from it the copy goes. `copy` is the copy being shown. */
  | { kind: 'parallel'; node: Node; copy?: string }
  /** A live reading from `start`. Nothing is added to the drawing. */
  | { kind: 'measure'; start: Vec2 }
  | { kind: 'angle'; vertex: Vec2; a?: Vec2 }
  /** A polyline with the points clicked so far; `since` is when the last one was added. */
  | { kind: 'poly'; id: string; points: Vec2[]; since: number; press?: Vec2 & { time: number }; slab?: boolean }
  // The rotate tool: its pivot, then a point of the line the turn starts from.
  | { kind: 'turn'; nodes: Node[]; pivot: Vec2; from?: Vec2 }
  /**
   * The move tool: what it moves, what a copy takes (a paper takes what is on it), and the point
   * they are moved by, which goes where the pointer says.
   */
  | { kind: 'displace'; ids: string[]; copies: string[]; from: Vec2 }
  /** The mirror tool: what it mirrors, what a copy takes (a paper takes what is on it), and the first point of the axis, the pointer giving the second. */
  | { kind: 'mirror'; ids: string[]; copies: string[]; from: Vec2 }
  /**
   * A long face of the selected wall being dragged: the wall gets thicker or thinner from that
   * side, the other face staying where it is. `moving` is what moves with it, which the face does
   * not snap to.
   */
  | { kind: 'face'; wall: NodeOf<'wall'>; side: 'left' | 'right'; moving: string[] }
  | { kind: 'end'; wall: NodeOf<'wall'>; end: 'a' | 'b'; joined: { id: string; end: 'a' | 'b' }[] }
  /** An edge of the selected parametric object dragged as a wall's are (a lintel's): an end along it, a long side across (`stretchEdges`). */
  | { kind: 'stretch'; node: NodeOf<'parametric'>; edge: StretchEdge }
  /** The grip in the middle of an edge of a polyline, the one from point `index`, taken at `start`: the edge moves as it is (`gestures/edge.ts`). */
  | { kind: 'edge'; node: NodeOf<'polyline'>; index: number; start: Vec2 }
  /** The extension line at an end of the selected dimension, dragged: the end goes along what is measured (`dimensionEndAt`). */
  | { kind: 'dimensionEnd'; node: NodeOf<'dimension'>; end: 'a' | 'b' }
  /** The top or a side of a wall's face in a view, dragged: the wall's height, or its end there (`elevationWallSideOps`). */
  | { kind: 'wallEdge'; view: NodeOf<'elevation'>; seen: ElevationWall; edge: ElevationWallEdge; start: Vec2 }
  /** A radius dimension whose arrow is on its arc at `at`: the pointer now says where its words go (`gestures/arcdims.ts`). */
  | { kind: 'radial'; id: string; centre: Vec2; at: Vec2 }
  /** An angle dimension: its first line taken, then its second and where they meet; the pointer then says where its arc goes. */
  | { kind: 'angular'; id: string; first: [Vec2, Vec2]; second?: [Vec2, Vec2]; centre?: Vec2 }

export type GestureOf<K extends Gesture['kind']> = Extract<Gesture, { kind: K }>

/** The parts of a pointer event the canvas uses. */
export interface PointerAt {
  clientX: number
  clientY: number
  altKey: boolean
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
}

/** The keys that change where a point goes: Alt leaves out snapping, Shift holds a direction. */
export interface Keys {
  altKey: boolean
  shiftKey: boolean
}

export const TWO_POINT: Tool[] = ['construction', 'lintel', 'line', 'curve', 'arc', 'wall', 'divider', 'railing', 'camera', 'dimension', 'annotation', 'gridline', 'rect', 'ellipse', 'circle', 'paper']
/** The tools that measure what is drawn: their points snap to it, never to the grid. A dimension's line is still placed by grid steps. */
export const MEASURING: Tool[] = ['dimension', 'measure', 'angle']
/** Tools whose two typed sizes are a width and a height. */
export const BOXES: Tool[] = ['rect', 'ellipse', 'paper', 'mosaic', 'planview', 'breakthrough', 'slot', 'roofopening']
/** How close, in screen pixels, the pointer must come to a standard format's corner for a paper to take that format. */
export const FORMAT_REACH = 14
export const CHAINED: Tool[] = ['wall', 'divider', 'railing']
/** The tools whose next point Ortho (F8) holds level or upright once they have their first (`heldAxis`), for the hint bar to say so. */
export const HELD_BY_ORTHO: Tool[] = [...CHAINED, 'construction', 'lintel', 'dimension', 'gridline', 'line', 'curve', 'move', 'copy']
/** Things with a turn of their own that are not resized by a frame: the box around one of them turns with it. */
export const TURNING: Node['type'][] = ['text', 'image', 'parametric', 'instance']
/** How close, in screen pixels, the pointer must come to something for a point to snap to it, and for a moved object to line up with another. */
export const SNAP_REACH = 10
export const ALIGN_REACH = 6
/** How close, in screen pixels, a side of a moved object must come to the facing side of a neighbour in its row to go against it: before any lining up. */
export const TOUCH_REACH = 12
/** How near a wall, in screen pixels, the pointer puts what is fixed on walls on its face: further than a door's, since it is put beside the wall rather than on it. */
export const MOUNT_REACH = 40
/**
 * A press only counts as dragging out a shape when the pointer travelled this far (px) and the
 * button was held this long (ms). Anything less is a click whose hand slipped, and must not leave
 * a stub behind.
 */
export const DRAG_DISTANCE = 12
/** How close to the point just placed, in screen pixels, a click is taken as that point. */
export const SAME_POINT = 8
export const DRAG_TIME = 200
/** How thin a wall may be on screen, in pixels, and still have faces to drag: thinner, its faces and its middle are one. */
export const FACE_MIN = 8
/** How near the point at a wall's free end, in pixels, a press moves that end anywhere, as a corner; further along its line across, only along the wall. */
export const END_POINT = 5
