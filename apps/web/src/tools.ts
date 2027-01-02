import { t } from './i18n'

/**
 * The editor's tools: which there are, which share a toolbar button, and what the hint bar says at
 * each step of using one (`hintsFor`). What a tool does on the drawing is in `canvas/gestures/`
 * (`PRESSES`, and the gestures it starts); its command and shortcut are in `commands.ts` (`tool(…)`).
 */
export type Tool = 'select' | 'hand' | 'lintel' | 'railing' | 'construction' | 'radial' | 'angular' | 'line' | 'curve' | 'arc' | 'rect' | 'ellipse' | 'circle' | 'fill' | 'wall' | 'dimension' | 'measure' | 'angle' | 'split' | 'trim' | 'extend' | 'fillet' | 'offset' | 'rotate' | 'move' | 'copy' | 'mirror' | 'calibrate' | 'eyedropper' | 'text' | 'annotation' | 'gridline' | 'tag' | 'paper' | 'mosaic' | 'room' | 'divider' | 'elevation' | 'planview' | 'camera' | 'sun' | 'connect' | 'column' | 'breakthrough' | 'slot' | 'roofopening' | 'slab' | 'hole' | 'place'

/** The plain shapes, which share one toolbar button. */
// A paper is drawn as a rectangle is, by its corners: it is offered with the shapes; so is a mosaic.
export const SHAPE_TOOLS: Tool[] = ['line', 'curve', 'arc', 'rect', 'ellipse', 'circle', 'fill', 'construction', 'paper', 'mosaic']
/** The tools for naming spaces, for the views of their walls, and for the sun that lights them, which share another. */
export const ROOM_TOOLS: Tool[] = ['room', 'divider', 'elevation', 'planview', 'camera', 'sun']
/** The tools for writing on the drawing, which share a third. */
export const TEXT_TOOLS: Tool[] = ['text', 'annotation', 'dimension', 'radial', 'angular', 'gridline', 'tag']
/** The tools that work on the lines of what is drawn: cutting them in two or a stretch away, carrying them on, making two meet, or copying them alongside. */
export const CUT_TOOLS: Tool[] = ['split', 'trim', 'extend', 'fillet', 'offset']
/** The tools that turn, move, copy or mirror the selection, which share the button with the flips. */
export const TRANSFORM_TOOLS: Tool[] = ['rotate', 'move', 'copy', 'mirror']
/** The tools that read something off the drawing without adding to it. */
export const MEASURE_TOOLS: Tool[] = ['measure', 'angle']

/** A key and what it does; an empty key is a plain instruction. */
export type Hint = [key: string, text: string]

/**
 * What to do next with the tool in use, and the keys that matter at this very step: nothing is
 * shown that cannot be used yet. Each hint is a key and what it does; an empty key is a plain
 * instruction, and the first one is always the next thing to do.
 */
export function hintsFor(tool: Tool, step: number, opening: boolean, selected = false, flips = false, mounted = false, view: 'elevation' | 'section' | 'views' | null = null, dimensionsInLine = false, curvedDivider = false, pulledCurve = false): Hint[] {
  const free: Hint = ['Alt', t('ignores the grid and snapping')]
  // What measures the drawing never takes a point from the grid (MEASURING in canvas/gesture.ts).
  const unsnapped: Hint = ['Alt', t('ignores snapping')]
  const onDrawing: Hint = ['', t('points go on what is drawn, not on the grid')]
  const heldStraight: Hint = ['Shift', t('keeps to 45° steps and stops on the lines it crosses')]
  const angles: Hint = ['Shift', t('keeps to 45° steps')]
  const typed: Hint = ['0-9', t('type an exact length')]
  const held: Hint = ['↑ ←', t('holds it upright or level')]
  const rested: Hint = ['', t('rest on a point to line up with it')]
  // Shift+Space flips (the command edit.flipSide): offered only where it does something.
  const flip = (what: string): Hint[] => (flips ? [['Shift+Space', what]] : [])
  switch (tool) {
    case 'wall':
      if (step === 0) return [['', t('Click where the wall starts')], rested, ...flip(t('puts it on the other side of the points'))]
      // A loop needs at least two walls drawn before a third can close it.
      return [['', t('Click the next corner')], typed, angles, held, ...flip(t('puts it on the other side of the points')), free, ...(step >= 3 ? [['', t('Double-click closes the loop')] as Hint] : []), ['Esc', t('finishes')]]
    case 'lintel':
      return step === 0 ? [['', t('Click where the lintel starts')], rested] : [['', t('Click where it ends')], typed, ['Shift', t('keeps to 15° steps')], held, free, ['Esc', t('cancels')]]
    case 'railing':
      if (step === 0) return [['', t('Click where the railing starts')], rested, ...flip(t('puts it on the other side of the points'))]
      return [['', t('Click the next corner')], typed, angles, held, ...flip(t('puts it on the other side of the points')), free, ...(step >= 3 ? [['', t('Double-click closes the loop')] as Hint] : []), ['Esc', t('finishes')]]
    case 'room':
      return [['', t('Click inside a closed region of walls')]]
    case 'elevation':
      return step === 0
        ? [['', t('Click beside a wall for an elevation of its face on that side')], ['', t('inside a room, of each of its walls')], ['Shift', t('beside an outer wall, of the four sides of the building')], ['', t('click elsewhere to start a section line')]]
        : [['', t('Click where the section line ends')], ['Esc', t('cancels')]]
    case 'planview':
      return step === 0 ? [['', t('Click a corner of the part of the plan to show')]] : [['', t('Click the opposite corner')], ['0-9', t('type an exact size')], free]
    case 'camera':
      return step === 0 ? [['', t('Click where you stand')], rested] : [['', t('Click the way you look')], angles, free, ['Esc', t('cancels')]]
    case 'sun':
      return [['', t('Click where the circle of the sky goes, beside the plan')], ['', t('its shade falls on the whole page')]]
    case 'connect':
      return step === 0
        ? [['', t('Click a switch, a dimmer or a push button')], ['', t('then each light or socket it controls')]]
        : [['', t('Click a light or a socket it controls')], ['', t('click one it controls already to unlink it')], ['', t('click another switch to go on from it')], ['Esc', t('finishes')]]
    case 'divider':
      if (step === 0) return [['', t('Click where the divider starts, on a wall')]]
      // A curved one flows through the points clicked, and ends at the last, on the wall opposite.
      if (curvedDivider) return [['', t('Click the next point it curves through')], ['', t('click the last point again, on the wall opposite, to end it')], free, ['Esc', t('finishes')]]
      return [['', t('Click where it ends, on the wall opposite')], angles, held, free, ['Esc', t('finishes')]]
    case 'line':
    case 'curve': {
      // One segment is a line, several a polyline; closed, a shape that can be filled. A curve pulled by its points is a spline.
      const pulled = tool === 'curve' && pulledCurve
      if (step === 0) return [['', pulled ? t('Click where the spline starts') : tool === 'curve' ? t('Click where the curve starts') : t('Click where the line starts')], rested]
      return [['', step === 1 && tool === 'line' ? t('Click where it ends') : pulled ? t('Click the next point that pulls the curve') : t('Click the next point')], typed, angles, held, free, ...(step >= 3 ? [['', t('Double-click, or click the first point, to close the shape')] as Hint] : []), ['Esc', t('finishes')]]
    }
    case 'arc':
      if (step === 0) return [['', t('Click where the arc starts')], rested]
      if (step === 1) return [['', t('Click where the arc ends')], typed, angles, free, ['Esc', t('cancels')]]
      return [['', t('Click a point the arc goes through')], ['0-9', t('type a radius')], ['Shift', t('makes a half circle')], free, ['Esc', t('cancels')]]
    case 'rect':
    case 'ellipse':
      return step === 0 ? [['', t('Click a corner, or type a width and a height first and click to place it')]] : [['', t('Click the opposite corner')], ['0-9', t('type an exact size')], free]
    case 'circle':
      return step === 0 ? [['', t('Click the centre, or type a radius first and click to place it')], rested] : [['', t('Click a point the circle goes through')], ['0-9', t('type a radius')], free, ['Esc', t('cancels')]]
    case 'fill':
      return [['', t('Click inside an area that lines, shapes or walls close, to fill it')], ['', t('what stands inside it is left out')], ['', t('its fill is chosen in the bar above the tools')]]
    case 'mosaic':
      return step === 0 ? [['', t('Click a corner of the mosaic')]] : [['', t('Click the opposite corner')], ['0-9', t('type an exact size')], free]
    case 'paper':
      return step === 0 ? [['', t('Click a corner of the sheet')]] : [['', t('Pull towards a format to take it, or click anywhere for a size of your own')], ['Alt', t('any size')]]
    case 'dimension':
      if (step === 0) return [['', t('Click the first point to measure from')], onDrawing]
      if (step === 1) return [['', t('Click the second point')], onDrawing, heldStraight, unsnapped]
      if (step === 2) return [['', t('Click where the dimension line should sit')], free]
      // In a chain (the tool's bar), the next dimension starts where the last one ended: In line, on the first one's line.
      if (dimensionsInLine) return [['', t('Click the next point: it is measured along the line of the first dimension')], onDrawing, unsnapped, ['', t('click the last point again to end the chain')], ['Esc', t('finishes')]]
      return [['', t('Click where the next dimension ends: it starts where the last one ended')], onDrawing, heldStraight, unsnapped, ['', t('click the last point again to end the chain')], ['Esc', t('finishes')]]
    case 'construction':
      return step === 0 ? [['', t('Click a point the guide goes through')], rested] : [['', t('Click a second point: the guide runs on through both, both ways')], heldStraight, free, ['Esc', t('cancels')]]
    case 'radial':
      return step === 0 ? [['', t('Click an arc, a circle or a curved wall, where the arrow goes')]] : [['', t('Click where its words go')], ['Esc', t('cancels')]]
    case 'angular':
      if (step === 0) return [['', t('Click the first line, or a straight wall')]]
      if (step === 1) return [['', t('Click the second line')], ['Esc', t('cancels')]]
      return [['', t('Click where the arc goes: on the side of the angle to measure')], ['Esc', t('cancels')]]
    case 'rotate':
      if (!selected) return [['', t('Select what to turn first: click it')]]
      if (step === 0) return [['', t('Click the point to turn it about')]]
      if (step === 1) return [['', t('Click where the turn starts from: the line from the pivot to there')], angles, free, ['Esc', t('cancels')]]
      return [['', t('Click where that line goes: the selection turns with it')], ['0-9', t('type an exact angle')], ['Shift', t('keeps to 15° steps')], ['Alt', t('turns freely')], ['Esc', t('cancels')]]
    case 'move':
      if (!selected) return [['', t('Select what to move first: click it')]]
      if (step === 0) return [['', t('Click the point to move it by: a corner, a middle, a centre')], rested]
      return [['', t('Click where that point goes')], typed, angles, held, ['Ctrl', t('leaves a copy there, for more copies')], ['Alt', t('ignores snapping, and leaves joined walls where they are')], ['Esc', t('cancels')]]
    case 'copy':
      if (!selected) return [['', t('Select what to copy first: click it')]]
      if (step === 0) return [['', t('Click the point to copy it by: a corner, a middle, a centre')], rested]
      return [['', t('Click where that point goes: each click leaves a copy there')], typed, angles, held, ['Alt', t('ignores snapping')], ['Esc', t('finishes')]]
    case 'mirror':
      if (!selected) return [['', t('Select what to mirror first: click it')]]
      if (step === 0) return [['', t('Click a first point of the axis to mirror across')], rested]
      return [['', t('Click a second point of the axis: a mirrored copy goes on the other side')], ['Shift', t('keeps to 45° steps')], ['Alt', t('mirrors it with no copy')], ['Esc', t('cancels')]]
    case 'split':
      return [['', t('Click a wall, a line or a polyline where it should be cut')], ['', t('the lengths either side are shown')], ['Alt', t('ignores the grid')]]
    case 'trim':
      return [['', t('Click the stretch of a wall or a line to take away, up to what crosses it')], ['', t('a rectangle or a polygon nothing crosses loses the side clicked')], ['', t('walls are cut against the line of the wall crossing them')]]
    case 'extend':
      return [['', t('Click a line or a wall near the end to carry on, to the next thing in its way')], ['', t('click again to go on to the one after')]]
    case 'fillet':
      if (step === 0) return [['', t('Click a line or a wall near the end to join')], ['0-9', t('type a radius to round the corner')]]
      return [['', t('Click the second line or wall near the end to join to it')], ['0-9', t('type a radius to round the corner')], ['Esc', t('cancels')]]
    case 'offset':
      if (step === 0) return [['', t('Click a wall, a line or a shape to offset')], ['0-9', t('type the distance first')]]
      return [['', t('Click where the copy goes')], ['0-9', t('type an exact distance')], free, ['Esc', t('cancels')]]
    case 'measure':
      return step === 0 ? [['', t('Click the first point')], onDrawing] : [['', t('Click the second point')], onDrawing, heldStraight, unsnapped]
    case 'angle':
      return step === 0 ? [['', t('Click the corner of the angle')], onDrawing] : step === 1 ? [['', t('Click a point along its first side')], unsnapped] : [['', t('Click a point along its second side')], unsnapped]
    case 'text':
      return [['', t('Click where the text starts, then type')]]
    case 'tag':
      return step === 0 ? [['', t('Click a door or a window to tag it')]] : [['', t('Click where its tag goes')], ['Esc', t('cancels')]]
    case 'annotation':
      return step === 0 ? [['', t('Click what the note is about')]] : [['', t('Click where the note goes, then type it')], free]
    case 'gridline':
      return step === 0 ? [['', t('Click where the grid line starts, at its bubble')], rested] : [['', t('Click where it ends')], typed, angles, free, ['', t('the next one takes the next letter or number')]]
    case 'place':
      if (view === 'section') return [['', t('Click where the view goes, on the side the section is seen from')], ['Esc', t('cancels')]]
      if (view === 'views') return [['', t('Click where the views go')], ['Esc', t('cancels')]]
      if (view) return [['', t('Click where the view goes')], ['Esc', t('cancels')]]
      if (opening) return [['', t('Click a wall to place it')], ['R', t('rotates')], ...flip(t('hinges it on its other side')), ['Alt', t('places it freely, off walls and grid')]]
      // What is fixed on walls goes on a face, turned to stand out of it: R would be undone at once.
      if (mounted) return [['', t('Click beside a wall to fix it on that face')], ['', t('far from walls, it is placed as it is')], ['Alt', t('places it freely, off walls and grid')]]
      return [['', t('Click to place it')], ['R', t('rotates')], free]
    // Its outline point by point, as a polygon is drawn; or at once, the floor of the room double-clicked.
    case 'slab':
      if (step === 0) return [['', t('Click a corner of the slab')], ['', t('Double-click inside a room for a slab under it, out to its walls')], rested]
      return [['', t('Click the next corner')], typed, angles, held, free, ...(step >= 3 ? ([['', t('Click the first corner to close it')], ['Enter', t('closes it')]] as Hint[]) : []), ['Esc', t('cancels')]]
    // A floor opening is drawn as a slab is; double-clicked in a room, it is the room's floor.
    case 'hole':
      if (step === 0) return [['', t('Click a corner of the opening in the floor')], ['', t('Double-click inside a room to open all its floor')], rested]
      return [['', t('Click the next corner')], typed, angles, held, free, ...(step >= 3 ? ([['', t('Click the first corner to close it')], ['Enter', t('closes it')]] as Hint[]) : []), ['Esc', t('cancels')]]
    case 'column':
      return [['', t('Click where the column goes')], ['R', t('rotates')], free, ['Esc', t('finishes')]]
    // An opening or a slot: in a wall where a door goes, on a face where a socket goes, or in a ceiling or a floor drawn by two corners.
    case 'breakthrough':
    case 'slot':
      if (opening) return [['', t('Click a wall to place it')], ['Alt', t('places it freely, off walls and grid')], ['Esc', t('finishes')]]
      if (mounted) return [['', t('Click beside a wall to fix it on that face')], ['Alt', t('places it freely, off walls and grid')], ['Esc', t('finishes')]]
      return step === 0 ? [['', t('Click a corner of the opening')], rested, ['Esc', t('finishes')]] : [['', t('Click the opposite corner')], free, ['Esc', t('cancels')]]
    // Where a storey above goes up through a lower roof: drawn by two corners on the plan of that roof.
    case 'roofopening':
      return step === 0 ? [['', t('Click a corner of the opening')], rested, ['Esc', t('finishes')]] : [['', t('Click the opposite corner')], free, ['Esc', t('cancels')]]
    default:
      return []
  }
}
