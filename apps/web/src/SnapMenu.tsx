import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Crosshair, Files, Magnet, type LucideIcon } from 'lucide-react'
import { SNAP_KINDS, type SnapKind } from '@opencalque/core'
import { allCommands, execute } from './commands'
import { t } from './i18n'
import { Ortho, SnapAligned, SnapCentre, SnapCrossing, SnapEdge, SnapExtension, SnapGrid, SnapMiddle, SnapParallel, SnapPerpendicular, SnapPoint, SnapQuadrant, SnapTangent } from './icons'
import { usePrefs } from './prefs'
import { snapCommand } from './snaps'
import { IconButton } from './ui'

/*
 * Snapping, in one place: the magnet of the view bar, and View › Snapping in the menu bar, both
 * open the same list. The grid is one thing the pointer holds to, objects another, and under
 * objects each kind of object snap, each with the sign the canvas shows for it, and whether a move
 * lines up with what is on other sheets; last, Ortho (F8),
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
const ROWS: ({ command: string; icon: LucideIcon; kind?: boolean; last?: boolean } | null)[] = [
  { command: 'view.toggleSnapGrid', icon: SnapGrid },
  null,
  { command: 'view.toggleSnapObjects', icon: Crosshair },
  ...SNAP_KINDS.map((kind) => ({ command: snapCommand(kind), icon: SNAP_ICONS[kind], kind: true })),
  // What a move lines up with: its own sheet only, unless this is ticked.
  { command: 'view.alignAcrossSheets', icon: Files, kind: true },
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

/** How long, in ms, the list stays open once the pointer has left the magnet and it, to cross the gap between them. */
const LEAVE = 300

/**
 * The magnet of the view bar: lit while the pointer holds to anything, it opens the list beside the
 * bar under the pointer, as a menu does (or on a click, for a touch or a keyboard), the bar staying
 * open while it is. The list keeps to the height of the bar, its foot level with the bar's and
 * lifted over the tool bar when it would cover it: in one column while that fits, else in two.
 */
export function SnapMenu() {
  const [open, setOpen] = useState(false)
  const [wide, setWide] = useState(false)
  const [lift, setLift] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const leaving = useRef<number | undefined>(undefined)
  const snapping = usePrefs((p) => p.snapToGrid || p.snapToObjects || p.ortho)
  const show = () => {
    window.clearTimeout(leaving.current)
    setOpen(true)
  }
  const hide = () => {
    window.clearTimeout(leaving.current)
    leaving.current = window.setTimeout(() => setOpen(false), LEAVE)
  }
  useEffect(() => () => window.clearTimeout(leaving.current), [])
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onPointerDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && close()
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', close)
    }
  }, [open])
  // Measured once shown, before it is painted: first in one column, then, if that rises above the bar, in two.
  useLayoutEffect(() => {
    if (!open) {
      setWide(false)
      setLift(0)
      return
    }
    const bar = box.current?.closest('.view-bar')
    if (!bar || !list.current) return
    const rect = list.current.getBoundingClientRect()
    const within = bar.getBoundingClientRect()
    const tools = (bar.closest('.stage') ?? document).querySelector('.toolbar')?.getBoundingClientRect()
    const over = tools && rect.left < tools.right && rect.right > tools.left && within.bottom > tools.top ? within.bottom - tools.top + 8 : 0
    if (!wide && rect.height + over > within.height) setWide(true)
    else setLift(over)
  }, [open, wide])
  return (
    <div className="view-snaps" ref={box} onPointerEnter={show} onPointerLeave={hide}>
      <IconButton title={t('Snapping')} pressed={snapping} onClick={show}>
        <Magnet size={16} />
      </IconButton>
      {open && (
        <div ref={list} className={`menu-list view-snaps-list${wide ? ' wide' : ''}`} style={{ bottom: lift }} role="menu" aria-label={t('Snapping')}>
          <SnapList />
        </div>
      )}
    </div>
  )
}
