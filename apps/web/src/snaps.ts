import { SNAP_KINDS, type SnapKind } from '@opencalque/core'
import { msg } from './i18n'
import { setPrefs, usePrefs } from './prefs'

/*
 * The kinds of object snap, each switched on and off on its own (View › Snapping, Snapping in the
 * display options beside the 2D / 3D switch, the command list), as CAD programs let one choose what the pointer holds to. Snap
 * to objects stays the switch for all of them at once; the lists of them are `SnapMenu.tsx`.
 */

/** What each kind is called: its command, and its line in the lists of them, where "Snap to" goes without saying. */
export const SNAP_CHOICES: Record<SnapKind, { title: string; short: string }> = {
  point: { title: msg('Snap to points of objects'), short: msg('Points of objects') },
  middle: { title: msg('Snap to middles of lines'), short: msg('Middles of lines') },
  centre: { title: msg('Snap to centres'), short: msg('Centres') },
  quadrant: { title: msg('Snap to quadrant points of circles'), short: msg('Quadrant points') },
  crossing: { title: msg('Snap to crossings'), short: msg('Crossings') },
  perpendicular: { title: msg('Snap to perpendiculars'), short: msg('Perpendiculars') },
  tangent: { title: msg('Snap to tangents'), short: msg('Tangents') },
  edge: { title: msg('Snap onto lines'), short: msg('Nearest place on a line') },
  extension: { title: msg('Snap to lines carried on past their ends'), short: msg('Past the ends of lines') },
  parallel: { title: msg('Draw parallel to lines rested on'), short: msg('Parallel to lines') },
  aligned: { title: msg('Line up with points rested on'), short: msg('Lined up with points') },
}

/** The command that switches a kind of snap on and off. */
export const snapCommand = (kind: SnapKind) => `view.snap.${kind}`

/** Whether a kind of snap is offered (while snapping to objects is on). */
export const snapOn = (kind: SnapKind) => !usePrefs.getState().snapsOff.includes(kind)

/** Switches a kind of snap on or off. Switched on, it also turns snapping to objects on, without which it would do nothing. */
export function toggleSnap(kind: SnapKind): void {
  const off = usePrefs.getState().snapsOff
  if (off.includes(kind)) setPrefs({ snapsOff: off.filter((k) => k !== kind), snapToObjects: true })
  else setPrefs({ snapsOff: SNAP_KINDS.filter((k) => k === kind || off.includes(k)) })
}
