import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import type { MoreAction } from './MoreMenu'

/*
 * The menu a right-click on a panel's name or its icon in a rail opens, at the pointer: what is done
 * to the panel itself (closing it), which is not worth a button on every panel.
 */

interface PanelMenuState {
  at: { x: number; y: number } | null
  actions: MoreAction[]
}

const usePanelMenu = create<PanelMenuState>(() => ({ at: null, actions: [] }))

/** Opens the menu of a panel where the pointer was right-clicked. */
export function showPanelMenu(e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void }, actions: MoreAction[]): void {
  e.preventDefault()
  e.stopPropagation()
  usePanelMenu.setState({ at: { x: e.clientX, y: e.clientY }, actions })
}

const close = () => usePanelMenu.setState({ at: null, actions: [] })

export function PanelMenu() {
  const { at, actions } = usePanelMenu()
  const menu = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: 0, top: 0 })
  // At the pointer, kept on screen.
  useLayoutEffect(() => {
    if (!at || !menu.current) return
    const box = menu.current.getBoundingClientRect()
    setPosition({ left: Math.max(4, Math.min(at.x, window.innerWidth - box.width - 4)), top: Math.max(4, Math.min(at.y, window.innerHeight - box.height - 4)) })
  }, [at])
  useEffect(() => {
    if (!at) return
    const onPointerDown = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && close()
    const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', close)
    }
  }, [at])
  if (!at) return null
  return createPortal(
    <div ref={menu} className="menu-list context-menu more-menu" role="menu" style={position} onContextMenu={(e) => e.preventDefault()}>
      {actions.map((action) => (
        <button
          key={action.label}
          role="menuitem"
          disabled={action.disabled}
          onClick={() => {
            close()
            action.run()
          }}
        >
          <span className="menu-icon">{action.icon}</span>
          <span className="menu-title">{action.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  )
}
