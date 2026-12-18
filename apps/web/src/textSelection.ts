/*
 * Text selected on the page, outside any field: a reply of the assistant, a message in Feedback, a
 * line of a window. Copy copies it, as anywhere else, rather than what is selected in the drawing.
 */

/** Where the pointer was last pressed: a selection made before a click elsewhere (on the plan) is no longer the one meant. */
let pressed: Node | null = null
if (typeof window !== 'undefined') window.addEventListener('pointerdown', (e) => (pressed = e.target instanceof Node ? e.target : null), true)

/** Whether text is selected on the page, by the last press of the pointer (or by keys), for Copy to copy it. */
export function textSelected(): boolean {
  if (typeof document === 'undefined') return false
  const selection = document.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0 || selection.toString().trim() === '') return false
  if (!pressed) return true
  // What holds the selection: the element round it, a text node holding nothing pressed.
  const common = selection.getRangeAt(0).commonAncestorContainer
  const around = common.nodeType === 3 ? common.parentNode : common
  return !!around?.contains(pressed)
}
