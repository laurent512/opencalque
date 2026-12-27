import type { Tool } from '../../tools'
import { usePrefs } from '../../prefs'
import type { Gesture } from '../gesture'
import type { Move, Press, Release } from '../runtime'
import { arcMove, chainMove, drawDown, drawMove, drawUp, lineDown, offsetMove, polyMove, polyUp, textDown } from './drawTools'
import { angleDown, angleMove, measureDown, measureMove } from './measure'
import { offsetDown, parallelMove } from './offset'
import { extendDown, filletDown, filletMove } from './fit'
import { byCorners, elevationDown, eyedropperDown, placeDown, sectionMove, splitDown, sunDown, toolHover, trimDown } from './place'
import { wallEdgeMove } from './select'
import { clearanceMove, clearanceUp, cornerMove, cropMove, framingMove, dimensionEndMove, dragUp, elevatedMove, gripMove, splitMove, endMove, faceMove, stretchMove, handleMove, hover, marqueeMove, marqueeUp, moveMove, pressMove, pressUp, resizeMove, rotateMove, scaleMove, selectDown, viewTurnMove } from './select'
import { displaceMove, moveToolDown } from './move'
import { connectDown, connectMove } from './connect'
import { tagDown, tagMove } from './tag'
import { fillDown } from './fill'
import { edgeMove } from './edge'
import { angularDown, angularMove, radialDown, radialMove } from './arcdims'
import { rotateDown, turnMove } from './turn'
import { mirrorDown, mirrorMove } from './mirror'

/*
 * What the canvas does, by tool and by gesture: `CanvasView` only dispatches. A new tool adds its
 * press here (the two-point drawing tools share `drawDown`), and a new kind of gesture its movement
 * and, if it has one, its release.
 */

/** What a press of the main button does with each tool. */
export const PRESSES: Partial<Record<Tool, Press>> = {
  select: selectDown,
  eyedropper: eyedropperDown,
  text: textDown,
  place: placeDown,
  column: placeDown,
  // An opening or a slot in a ceiling or a floor is drawn by two corners; one in a wall or on its face is placed as a door or a socket is.
  breakthrough: (c, e, at, world) => (byCorners() || c.gesture.kind !== 'idle' ? drawDown : placeDown)(c, e, at, world),
  slot: (c, e, at, world) => (byCorners() || c.gesture.kind !== 'idle' ? drawDown : placeDown)(c, e, at, world),
  // A roof opening is drawn by two corners too.
  roofopening: drawDown,
  room: placeDown,
  sun: sunDown,
  elevation: elevationDown,
  connect: connectDown,
  tag: tagDown,
  fill: fillDown,
  radial: radialDown,
  angular: angularDown,
  split: splitDown,
  trim: trimDown,
  extend: extendDown,
  fillet: filletDown,
  offset: offsetDown,
  angle: angleDown,
  rotate: rotateDown,
  move: moveToolDown,
  copy: moveToolDown,
  mirror: mirrorDown,
  measure: measureDown,
  calibrate: measureDown,
  line: lineDown,
  // A slab's outline is drawn as a polygon is; a double-click in a room gives the slab under it.
  slab: lineDown,
  // So is a floor opening's; a double-click in a room gives its floor.
  hole: lineDown,
  curve: lineDown,
  // Straight, dividers chain as walls do; curved, one goes through every point clicked, as a curve does.
  divider: (c, e, at, world) => (usePrefs.getState().dividerShape === 'curved' ? lineDown : drawDown)(c, e, at, world),
}
/** The tools that draw by two points (and a dimension's third), and any not listed above. */
export const DRAW_PRESS: Press = drawDown

/** What a movement of the pointer does during each gesture. With none, it shows what a press would do. */
export const MOVES: { [K in Gesture['kind']]: Move<K> } = {
  idle: (c, g, e, at, world, out) => {
    hover(c, g, e, at, world, out)
    toolHover(c, g, e, at, world, out)
  },
  press: pressMove,
  elevated: elevatedMove,
  grip: gripMove,
  split: splitMove,
  section: sectionMove,
  connect: connectMove,
  tag: tagMove,
  move: moveMove,
  handle: handleMove,
  corner: cornerMove,
  crop: cropMove,
  framing: framingMove,
  scale: scaleMove,
  resize: resizeMove,
  rotate: rotateMove,
  viewTurn: viewTurnMove,
  marquee: marqueeMove,
  clearance: clearanceMove,
  draw: drawMove,
  offset: offsetMove,
  chain: chainMove,
  arc: arcMove,
  parallel: parallelMove,
  fillet: filletMove,
  measure: measureMove,
  angle: angleMove,
  poly: polyMove,
  turn: turnMove,
  displace: displaceMove,
  mirror: mirrorMove,
  face: faceMove,
  end: endMove,
  stretch: stretchMove,
  dimensionEnd: dimensionEndMove,
  edge: edgeMove,
  wallEdge: wallEdgeMove,
  radial: radialMove,
  angular: angularMove,
}

/** What letting go of the button does during each gesture that cares. */
export const RELEASES: { [K in Gesture['kind']]?: Release<K> } = {
  press: pressUp,
  elevated: dragUp,
  grip: dragUp,
  split: dragUp,
  move: dragUp,
  handle: dragUp,
  corner: dragUp,
  crop: dragUp,
  framing: dragUp,
  scale: dragUp,
  resize: dragUp,
  rotate: dragUp,
  viewTurn: dragUp,
  face: dragUp,
  end: dragUp,
  stretch: dragUp,
  dimensionEnd: dragUp,
  edge: dragUp,
  wallEdge: dragUp,
  clearance: clearanceUp,
  marquee: marqueeUp,
  poly: polyUp,
  draw: drawUp,
}
