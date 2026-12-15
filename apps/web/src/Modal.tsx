import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { FLOATING } from './floating'

/*
 * Every window laid over the editor (Preferences, Export, a question, Send to page…) is a `Modal`,
 * which holds the rules they all keep (the owner's choice, docs/ARCHITECTURE.md, "Windows"):
 *
 * - Escape closes it, wherever the focus is: in it, on the drawing behind, or nowhere. A list
 *   opened from it (a `Select`) is closed first, by the same key.
 * - A press beside it closes it.
 * - No key reaches the editor behind it: no shortcut acts on the drawing while it is open. Only
 *   the commands that work from a field (`global`: Save, the command list, the assistant…) do.
 * - It takes the focus as it opens, unless something in it already has.
 * - Opened over another, only the one on top hears Escape.
 *
 * Its title is an `h2` in its `header`, not bold, and its buttons (`.pill`) show where the pointer
 * is: both are in styles.css, for every window at once.
 */

/** The windows open, the last on top: only it closes on Escape. */
const open: object[] = []

/**
 * Whether a key runs a command that works from a field (`global`), which a window lets through.
 * Told by `commands.ts`, which this module does not import: the windows load before the commands.
 */
let passes: (e: KeyboardEvent) => boolean = () => false
export function letThrough(test: (e: KeyboardEvent) => boolean): void {
  passes = test
}

/** Stops a key on its way to the editor, unless it runs a command that works from a field. */
function holdBack(e: { stopPropagation: () => void }, native: KeyboardEvent): void {
  if (!passes(native)) e.stopPropagation()
}

export function Modal(props: {
  /** What the window is, said to screen readers. */
  label: string
  /** Called on Escape and on a press beside the window. */
  onClose: () => void
  /** Called on Escape instead of `onClose`, where Escape first goes back a step. */
  onEscape?: () => void
  /** Classes beside `dialog`, which says what it is (`question`, `prefs`, `export`…). */
  className?: string
  /** Classes beside `palette-backdrop`, for the veil behind the window. */
  backdropClassName?: string
  role?: 'dialog' | 'alertdialog'
  /** The id of what describes it. */
  describedBy?: string
  /** The window's own element, for a window that needs it. */
  boxRef?: RefObject<HTMLDivElement | null>
  children: ReactNode
}) {
  const own = useRef<HTMLDivElement>(null)
  const box = props.boxRef ?? own
  const backdrop = useRef<HTMLDivElement>(null)
  // Read when the key comes, so that it is what the window says now.
  const escape = useRef(props.onEscape ?? props.onClose)
  escape.current = props.onEscape ?? props.onClose

  useEffect(() => {
    const me = {}
    open.push(me)
    // Something in it may have taken the focus already (its own effects run first).
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true })
    // Keys from outside it: from the drawing, the body, a panel. Those from a list opened from it are the list's.
    const onKey = (e: KeyboardEvent) => {
      if (open[open.length - 1] !== me) return
      const target = e.target instanceof Element ? e.target : null
      if (target && (backdrop.current?.contains(target) || target.closest(`.${FLOATING}`))) return
      if (e.key !== 'Escape') return holdBack(e, e)
      e.stopPropagation()
      e.preventDefault()
      escape.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      open.splice(open.indexOf(me), 1)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  return (
    <div
      ref={backdrop}
      className={`palette-backdrop${props.backdropClassName ? ` ${props.backdropClassName}` : ''}`}
      onMouseDown={props.onClose}
      onKeyDown={(e) => {
        // Keys go no further than the window: not to the drawing behind it.
        if (e.key !== 'Escape') return holdBack(e, e.nativeEvent)
        e.stopPropagation()
        e.preventDefault()
        escape.current()
      }}
    >
      <div ref={box} className={`dialog${props.className ? ` ${props.className}` : ''}`} role={props.role ?? 'dialog'} aria-label={props.label} aria-describedby={props.describedBy} tabIndex={-1} onMouseDown={(e) => e.stopPropagation()}>
        {props.children}
      </div>
    </div>
  )
}
