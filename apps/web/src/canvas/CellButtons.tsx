import { useMemo } from 'react'
import { Minus, Plus } from 'lucide-react'
import { CELL_SIDES, cellStepOps, isLocked, pieceCell, type CellSide, type Op } from '@opencalque/core'
import { msg, t } from '../i18n'
import { apply, useStore } from '../store'

/*
 * The buttons on the sides of the one picture or view of a mosaic selected: + makes its cell a
 * column or a row larger on that side, − smaller, each shown only where the grid allows it
 * (`cellStepOps`). Over the canvas, in pixels.
 */

/** What each button says it does, by side, larger then smaller. */
const TITLES: Record<CellSide, [string, string]> = {
  left: [msg('Wider, to the left'), msg('Narrower, from the left')],
  right: [msg('Wider, to the right'), msg('Narrower, from the right')],
  top: [msg('Taller, upwards'), msg('Shorter, from the top')],
  bottom: [msg('Taller, downwards'), msg('Shorter, from the bottom')],
}

/** How far a button's middle is from the side it is on, in pixels: + out of the cell, − in it. */
const OFF = 14
/** Smaller on screen than this, in pixels, a cell shows no buttons: they would cover it. */
const LEAST = 56

export function CellButtons() {
  const doc = useStore((s) => s.doc)
  const selection = useStore((s) => s.selection)
  const view = useStore((s) => s.view)
  const shown = useStore((s) => s.tool === 'select' && s.base === null)
  const id = selection.length === 1 ? selection[0] : null
  const steps = useMemo(() => {
    const node = id ? doc.nodes[id] : undefined
    const cell = id && node && !isLocked(doc, node) ? pieceCell(doc, id) : null
    if (!id || !cell) return null
    return { cell, ops: CELL_SIDES.map((side) => ({ side, grow: cellStepOps(doc, id, side, true), shrink: cellStepOps(doc, id, side, false) })) }
  }, [doc, id])
  if (!shown || !steps) return null
  const { cell } = steps
  const box = { left: cell.x * view.zoom + view.x, top: cell.y * view.zoom + view.y, width: cell.width * view.zoom, height: cell.height * view.zoom }
  if (box.width < LEAST || box.height < LEAST) return null
  /** Where the middle of a button on `side` is: out of the cell for +, in it for −. */
  const at = (side: CellSide, out: boolean) => {
    const d = out ? OFF : -OFF
    if (side === 'left') return { left: box.left - d, top: box.top + box.height / 2 }
    if (side === 'right') return { left: box.left + box.width + d, top: box.top + box.height / 2 }
    if (side === 'top') return { left: box.left + box.width / 2, top: box.top - d }
    return { left: box.left + box.width / 2, top: box.top + box.height + d }
  }
  const button = (side: CellSide, grow: boolean, ops: Op[]) => {
    const Icon = grow ? Plus : Minus
    return (
      <button
        key={`${side}-${grow}`}
        className="cell-button"
        style={at(side, grow)}
        title={t(TITLES[side][grow ? 0 : 1])}
        aria-label={t(TITLES[side][grow ? 0 : 1])}
        // Not a press on the canvas under it.
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => apply(ops)}
      >
        <Icon size={12} className="icon-bold" />
      </button>
    )
  }
  return (
    <>
      {steps.ops.flatMap(({ side, grow, shrink }) => [...(grow ? [button(side, true, grow)] : []), ...(shrink ? [button(side, false, shrink)] : [])])}
    </>
  )
}
