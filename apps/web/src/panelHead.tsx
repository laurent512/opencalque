import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { IconButton } from './ui'
import { createPortal } from 'react-dom'
import { create } from 'zustand'

/**
 * Where the buttons of a panel go: the row at its top, beside its name, which stays in place while
 * the panel scrolls. That row is the panel's own (`PanelFrame` in Layout.tsx) when it shares a rail
 * with others, and its group's header (`GroupHead`) when it is alone in its group. Null outside a
 * panel's frame.
 */
export const PanelHeadSlot = createContext<HTMLElement | null>(null)

/** The place for its buttons in the header of the group a panel is alone in, by panel id. */
export const useHeadSlots = create<Record<string, HTMLElement | null>>(() => ({}))

/**
 * Puts its children in the row at the top of the panel it is in, beside the panel's name: what is
 * done to the panel as a whole (add a layer, change the view). A panel has one; outside a panel's
 * frame nothing is shown.
 */
export function PanelActions({ children }: { children: ReactNode }) {
  const slot = useContext(PanelHeadSlot)
  return slot ? createPortal(children, slot) : null
}

/**
 * A panel's search: a magnifier among its buttons (`SearchToggle`) that slides a field open under
 * the top of the panel (`PanelSearch`), and closes it again. Open, the field has the focus; Escape
 * empties it, then closes it; closed, nothing is searched for. The same in every panel that has one.
 */
export function SearchToggle({ open, onToggle, label }: { open: boolean; onToggle: (open: boolean) => void; label: string }) {
  return (
    <IconButton title={label} pressed={open} onClick={() => onToggle(!open)}>
      <Search size={14} />
    </IconButton>
  )
}

export function PanelSearch({ open, value, onChange, onClose, placeholder }: { open: boolean; value: string; onChange: (value: string) => void; onClose: () => void; placeholder: string }) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open) input.current?.focus()
  }, [open])
  return (
    <div className={`panel-search-wrap${open ? ' open' : ''}`} inert={!open}>
      <div>
        <input
          ref={input}
          className="panel-search"
          type="search"
          placeholder={placeholder}
          aria-label={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.stopPropagation()
            if (value) onChange('')
            else onClose()
          }}
        />
      </div>
    </div>
  )
}
