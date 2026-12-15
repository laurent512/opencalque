import { useLayoutEffect, useState, type DragEvent } from 'react'
import { create } from 'zustand'

/*
 * Rows of a list put in another order by dragging them, with the browser's drag and drop: the pages,
 * the objects of Structure, the rows of a list in Properties (a kitchen unit's sections). A row is
 * dropped above or below another, or into one that holds others (a group), a line saying where.
 *
 * A gap between two rows is one place, shown by one line: the pointer on the lower half of a row
 * means above the row under it (`target`), so that "below this one" and "above the next" are never
 * two lines for the same place. Only where a nested run ends (the last level of a building, the last
 * object of an open group) are there two places in one gap: at the end of the run, inside it (below
 * its last row, the line indented as that row), or outside it (above the next, as that one). Below
 * an open group is above its first row, inside it, where the line is drawn. A list gives each row
 * its `depth`; the rows are siblings in the page, in the order they are listed.
 */

const ROW_DRAG = 'application/x-opencalque-row'

/** The rows being dragged, and the list they come from: rows are dropped only among those of their own list. */
let dragged: { list: string; ids: string[] } | null = null

/**
 * For what holds the rows, between them: rows of `list` dragged over it may be let go there (doing
 * nothing), so that the pointer does not say, crossing a gap, that they cannot.
 */
export const betweenRows = (list: string) => (e: DragEvent) => {
  if (e.dataTransfer.types.includes(ROW_DRAG) && dragged?.list === list) e.preventDefault()
}

export type Drop = 'above' | 'below' | 'into'

/** What a row does with rows dropped at it, known to the others of its list (one row's lower half may mean above the next). */
type Row = {
  place: (ids: string[], where: Drop) => void
  within: (ids: string[]) => boolean
  still: (ids: string[], where: Drop) => boolean
}

const rows = new Map<string, Row>()
const keyOf = (list: string, id: string) => `${list}\n${id}`

/** Where the rows dragged would go, the one line shown; and the row the pointer is over, which said so. */
const useTarget = create<{ list: string; id: string; at: Drop; over: string } | null>(() => null)

/** Where over a row the pointer is: in its top or bottom half; or, on a row that can hold others, in its middle half, which is into it. */
const where = (e: DragEvent, holds: boolean): Drop => {
  const box = e.currentTarget.getBoundingClientRect()
  const at = (e.clientY - box.top) / box.height
  return holds && at > 0.25 && at < 0.75 ? 'into' : at < 0.5 ? 'above' : 'below'
}

/** The row of `list` just under `el` in the page, if the next thing there is one. */
const nextRow = (el: Element, list: string): { id: string; depth: number } | null => {
  const next = el.nextElementSibling as HTMLElement | null
  if (!next || next.dataset.rowList !== list || next.dataset.rowId === undefined) return null
  return { id: next.dataset.rowId, depth: Number(next.dataset.rowDepth ?? 0) }
}

/**
 * Where rows dropped at the pointer over the row `id` would go: on its lower half, above the row
 * under it when that one is as deep or deeper (the same gap); none where they cannot go or would stay.
 */
function targetAt(e: DragEvent, list: string, id: string, depth: number, holds: boolean): { id: string; at: Drop } | null {
  if (!dragged) return null
  let target: { id: string; at: Drop } = { id, at: where(e, holds) }
  if (target.at === 'below') {
    const next = nextRow(e.currentTarget, list)
    if (next && next.depth >= depth) target = { id: next.id, at: 'above' }
  }
  const row = rows.get(keyOf(list, target.id))
  if (!row || dragged.ids.includes(target.id) || row.within(dragged.ids) || row.still(dragged.ids, target.at)) return null
  return target
}

/**
 * Makes the row `id` of the list `list` draggable (while `draggable`: a row of fields only while
 * its grip is held, else a press in a box could not select its text), taking `take()` along (the
 * rows selected with it), and lets rows of the same list be dropped above or below it, or into it
 * when it `holds` others; `place` is told which. A row being dragged, or inside one (`within`), is
 * not a place to drop; nor is one where the rows would stay where they are (`still`: below the row
 * just over the one dragged), which shows no line. `depth`, how far in the row is nested, says
 * which gaps are one (see above). `lifted`, while this row is the one dragged.
 */
export function useRowDrag({
  list,
  id,
  take,
  place,
  draggable = true,
  holds = false,
  depth = 0,
  within = () => false,
  still = () => false,
}: {
  list: string
  id: string
  take: () => string[]
  place: (ids: string[], where: Drop) => void
  draggable?: boolean
  holds?: boolean
  depth?: number
  within?: (ids: string[]) => boolean
  still?: (ids: string[], where: Drop) => boolean
}) {
  const key = keyOf(list, id)
  // Known to its neighbours with what it was last drawn with; forgotten when it goes.
  const row: Row = { place, within, still }
  useLayoutEffect(() => {
    rows.set(key, row)
  })
  useLayoutEffect(
    () => () => {
      rows.delete(key)
    },
    [key],
  )
  const drop = useTarget((s) => (s && s.list === list && s.id === id ? s.at : null))
  const [lifted, setLifted] = useState(false)
  // Only a drag that carries rows: a row dragged out of sight in a long list is no longer drawn, so
  // its dragend never comes and `dragged` may be left over from it.
  const ours = (e: DragEvent) => e.dataTransfer.types.includes(ROW_DRAG) && dragged?.list === list
  const show = (e: DragEvent) => {
    const target = targetAt(e, list, id, depth, holds)
    const now = useTarget.getState()
    const same = target === null ? now === null : now !== null && now.list === list && now.id === target.id && now.at === target.at && now.over === id
    if (!same) useTarget.setState(target && { list, ...target, over: id }, true)
  }
  return {
    drop,
    lifted,
    handlers: {
      draggable,
      'data-row-list': list,
      'data-row-id': id,
      'data-row-depth': depth,
      onDragStart: (e: DragEvent) => {
        dragged = { list, ids: take() }
        e.dataTransfer.setData(ROW_DRAG, dragged.ids.join(' '))
        e.dataTransfer.effectAllowed = 'move'
        setLifted(true)
      },
      onDragEnd: () => {
        dragged = null
        setLifted(false)
        useTarget.setState(null, true)
      },
      // Anywhere over a row of its list, even where it would not go, so that the pointer does not
      // say, moving from row to row, that it cannot be dropped.
      onDragEnter: (e: DragEvent) => {
        if (ours(e)) e.preventDefault()
      },
      onDragOver: (e: DragEvent) => {
        if (!ours(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        show(e)
      },
      // Going over the name or a button of the row is not leaving it; leaving the list, the line goes.
      onDragLeave: (e: DragEvent) => {
        if (e.currentTarget.contains(e.relatedTarget as Element | null)) return
        if (useTarget.getState()?.over === id) useTarget.setState(null, true)
      },
      onDrop: (e: DragEvent) => {
        if (!ours(e)) return
        e.preventDefault()
        const target = targetAt(e, list, id, depth, holds)
        const ids = dragged!.ids
        dragged = null
        useTarget.setState(null, true)
        if (target) rows.get(keyOf(list, target.id))?.place(ids, target.at)
      },
    },
  }
}
