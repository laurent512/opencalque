import { useState, type DragEvent } from 'react'

/*
 * Rows of a list put in another order by dragging them, with the browser's drag and drop: the pages,
 * the objects of Structure, the rows of a list in Properties (a kitchen unit's sections). A row is
 * dropped above or below another, or into one that holds others (a group), a line saying where.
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

/** Where over a row the pointer is: in its top or bottom half; or, on a row that can hold others, in its middle half, which is into it. */
const where = (e: DragEvent, holds: boolean): Drop => {
  const box = e.currentTarget.getBoundingClientRect()
  const at = (e.clientY - box.top) / box.height
  return holds && at > 0.25 && at < 0.75 ? 'into' : at < 0.5 ? 'above' : 'below'
}

/**
 * Makes the row `id` of the list `list` draggable (while `draggable`: a row of fields only while
 * its grip is held, else a press in a box could not select its text), taking `take()` along (the
 * rows selected with it), and lets rows of the same list be dropped above or below it, or into it
 * when it `holds` others; `place` is told which. A row being dragged, or inside one (`within`), is
 * not a place to drop; nor is one where the rows would stay where they are (`still`: below the row
 * just over the one dragged), which shows no line. `lifted`, while this row is the one dragged.
 */
export function useRowDrag({
  list,
  id,
  take,
  place,
  draggable = true,
  holds = false,
  within = () => false,
  still = () => false,
}: {
  list: string
  id: string
  take: () => string[]
  place: (ids: string[], where: Drop) => void
  draggable?: boolean
  holds?: boolean
  within?: (ids: string[]) => boolean
  still?: (ids: string[], where: Drop) => boolean
}) {
  const [drop, setDrop] = useState<Drop | null>(null)
  const [lifted, setLifted] = useState(false)
  // Only a drag that carries rows: a row dragged out of sight in a long list is no longer drawn, so
  // its dragend never comes and `dragged` may be left over from it.
  const accepts = (e: DragEvent) => e.dataTransfer.types.includes(ROW_DRAG) && dragged?.list === list && !dragged.ids.includes(id) && !within(dragged.ids)
  return {
    drop,
    lifted,
    handlers: {
      draggable,
      onDragStart: (e: DragEvent) => {
        dragged = { list, ids: take() }
        e.dataTransfer.setData(ROW_DRAG, dragged.ids.join(' '))
        e.dataTransfer.effectAllowed = 'move'
        setLifted(true)
      },
      onDragEnd: () => {
        dragged = null
        setLifted(false)
      },
      // Over the row dragged too, so that the pointer does not say, as it leaves, that it cannot be dropped.
      onDragEnter: (e: DragEvent) => {
        if (accepts(e) || dragged?.ids.includes(id)) e.preventDefault()
      },
      onDragOver: (e: DragEvent) => {
        if (dragged?.ids.includes(id)) e.preventDefault()
        if (!accepts(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const at = where(e, holds)
        setDrop(still(dragged!.ids, at) ? null : at)
      },
      // Going over the name or a button of the row is not leaving it.
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Element | null)) setDrop(null)
      },
      onDrop: (e: DragEvent) => {
        setDrop(null)
        if (!accepts(e)) return
        e.preventDefault()
        const at = where(e, holds)
        if (!still(dragged!.ids, at)) place(dragged!.ids, at)
        dragged = null
      },
    },
  }
}
