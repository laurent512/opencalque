/**
 * A way for controls outside the canvas to act on the shape being drawn. The canvas sets these
 * while it is mounted; the quick bar calls `commit` when Enter is pressed in one of its fields.
 */
export const drawing: { commit: (() => void) | null; refresh: (() => void) | null; pointer: (() => { x: number; y: number } | null) | null } = {
  commit: null,
  /** Redraws the shape in progress, after a size was typed without the pointer moving. */
  refresh: null,
  /** Where the pointer is in the drawing while it is over the canvas, else null: a paste with a key goes there in a view. */
  pointer: null,
}
