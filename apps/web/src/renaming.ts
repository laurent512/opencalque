import { create } from 'zustand'

/*
 * A name to type as soon as its row shows it: a page or a level just added opens its name in the Pages panel,
 * selected, so that it is named straight away. Taken by the row that shows it (`EditableText`'s
 * `start`); left untaken (the panel closed), it is forgotten, so that a row shown later does not
 * open of itself.
 */

/** How long a name waits for its row, in ms. */
const WAIT = 1000

export const useRenaming = create<{ id: string | null }>(() => ({ id: null }))

/** Opens the name of `id` for typing, in the row that shows it. */
export function renameNext(id: string): void {
  useRenaming.setState({ id })
  setTimeout(() => {
    if (useRenaming.getState().id === id) useRenaming.setState({ id: null })
  }, WAIT)
}

/** The row of `id` has opened its name. */
export function renamed(id: string): void {
  if (useRenaming.getState().id === id) useRenaming.setState({ id: null })
}
