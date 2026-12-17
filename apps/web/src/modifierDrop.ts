import { useState, type DragEvent } from 'react'
import { canDropModifier, dropModifier, MODIFIER_DRAG } from './actions'

/** Whether a drag carries a modifier dragged by its name in Properties. */
export const carriesModifier = (e: DragEvent | globalThis.DragEvent): boolean => !!e.dataTransfer?.types.includes(MODIFIER_DRAG)

/**
 * Lets a modifier dragged by its name be dropped on a row of Structure, which is lit while it would
 * take it: given to that object, or to the whole selection when the row is selected (`ids`). Other
 * drags go on to `rest`, the row's own handlers.
 */
export function useModifierDrop(id: string, ids: () => string[], rest: { onDragOver: (e: DragEvent) => void; onDragLeave: (e: DragEvent) => void; onDrop: (e: DragEvent) => void }) {
  const [over, setOver] = useState(false)
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!carriesModifier(e)) return rest.onDragOver(e)
        if (!canDropModifier(id)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        if (!over) setOver(true)
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Element | null)) setOver(false)
        rest.onDragLeave(e)
      },
      onDrop: (e: DragEvent) => {
        if (!carriesModifier(e)) return rest.onDrop(e)
        e.preventDefault()
        setOver(false)
        dropModifier(ids())
      },
    },
  }
}
