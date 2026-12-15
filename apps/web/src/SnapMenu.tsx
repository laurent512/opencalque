import { Fragment, type ComponentType } from 'react'
import { Check, Crosshair, Files, type LucideIcon } from 'lucide-react'
import { SNAP_KINDS, type SnapKind } from '@opencalque/core'
import { allCommands, execute } from './commands'
import { t } from './i18n'
import { Ortho, SnapAligned, SnapCentre, SnapCrossing, SnapEdge, SnapExtension, SnapGrid, SnapMiddle, SnapParallel, SnapPerpendicular, SnapPoint, SnapQuadrant, SnapTangent } from './icons'
import { LevelMark } from './PageIcon'
import { usePrefs } from './prefs'
import { snapCommand } from './snaps'

/*
 * Snapping, in one place: Snapping in the display options beside the 2D / 3D switch (`ViewMenus.tsx`), and View › Snapping in the
 * menu bar, both open the same list. The grid is one thing the pointer holds to, objects another, and under
 * objects each kind of object snap, each with the sign the canvas shows for it, whether a move
 * lines up with what is on other sheets, and whether the other levels drawn faint are held to; last, Ortho (F8),
 * which holds what is drawn or dragged level or upright.
 */

const SNAP_ICONS: Record<SnapKind, LucideIcon> = {
  point: SnapPoint,
  middle: SnapMiddle,
  centre: SnapCentre,
  quadrant: SnapQuadrant,
  crossing: SnapCrossing,
  perpendicular: SnapPerpendicular,
  tangent: SnapTangent,
  edge: SnapEdge,
  extension: SnapExtension,
  parallel: SnapParallel,
  aligned: SnapAligned,
}

/** The lines of the list: the command each switches, its icon, whether it is a kind of object snap, and whether it comes after them, set apart. */
const ROWS: ({ command: string; icon: ComponentType<{ size?: number; className?: string }>; kind?: boolean; last?: boolean } | null)[] = [
  { command: 'view.toggleSnapGrid', icon: SnapGrid },
  null,
  { command: 'view.toggleSnapObjects', icon: Crosshair },
  ...SNAP_KINDS.map((kind) => ({ command: snapCommand(kind), icon: SNAP_ICONS[kind], kind: true })),
  // What a move lines up with: its own sheet only, unless this is ticked.
  { command: 'view.alignAcrossSheets', icon: Files, kind: true },
  // The levels drawn faint under the level shown, held to as what is on it unless this is unticked.
  { command: 'view.snapOtherLevels', icon: LevelMark, kind: true },
  // Not a snap, but it holds the pointer too: here it is seen where snapping is switched off, and stays on when it is.
  { command: 'view.toggleOrtho', icon: Ortho, last: true },
]

/** The same lines as commands, null where the list is set apart, for the menus of the system's menu bar (`nativeMenu.ts`). */
export const SNAP_COMMANDS: (string | null)[] = ROWS.flatMap((row) => (row === null ? [null] : row.last ? [null, row.command] : [row.command]))

/**
 * What the pointer holds to, each ticked while on; what is ticked leaves the list open, to tick
 * more. The kinds of object snap are faint while snapping to objects is off: ticking one turns it on.
 */
export function SnapList() {
  // All the settings read, so that the ticks follow them however they are changed.
  const { snapToObjects } = usePrefs()
  const commands = allCommands()
  return (
    <>
      {ROWS.map((row, i) => {
        if (!row) return <hr key={i} />
        const command = commands.find((c) => c.id === row.command)
        if (!command) return null
        const on = command.checked?.() ?? false
        const Icon = row.icon
        return (
          <Fragment key={row.command}>
            {row.last && <hr className="snap-last" />}
            <button role="menuitemcheckbox" aria-checked={on} className={`snap-row${row.kind ? ' snap-kind' : ''}${row.last ? ' snap-last' : ''}${row.kind && !snapToObjects ? ' faint' : ''}`} onClick={() => execute(command)}>
              <span className="menu-check">{on && <Check size={12} />}</span>
              <Icon size={16} className="menu-icon" />
              <span className="menu-title">{t(command.short ?? command.title)}</span>
            </button>
          </Fragment>
        )
      })}
    </>
  )
}
