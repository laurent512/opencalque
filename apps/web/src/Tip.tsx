import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/*
 * A tooltip of the app's own, in place of the browser's (asked for by the owner): a card that says
 * more than a line, and may hold what to do about it (a button that goes where the value comes
 * from). It comes up a moment after the pointer rests on what it is about, or as that is reached
 * with the keyboard, and stays while the pointer is on either, so that what it holds can be
 * clicked; it goes a moment after the pointer leaves both, on Escape, or once what it holds is used.
 * Placed under what it is about, or over it where there is no room under, inside the window; or
 * beside the panel that holds it (`beside`), for a large one about the fields there.
 */

/** How long the pointer rests before it comes up, and how long after it leaves it goes, in ms. */
const SHOW_AFTER = 350
const HIDE_AFTER = 150
/** How far from what it is about, and from the edges of the window, in pixels. */
const GAP = 6

/**
 * `typed`: about a field typed in, so it comes up only for the pointer, and goes once the field is
 * pressed. `beside`: as wide as what it holds, next to the panel rather than over it, where there is
 * room, so that the fields it is about are read with it.
 */
export function Tip({ tip, children, className, typed, beside }: { tip: (close: () => void) => ReactNode; children: ReactNode; className?: string; typed?: boolean; beside?: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const timer = useRef(0)
  const later = (next: boolean, wait: number) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen(next), wait)
  }
  const show = () => later(true, SHOW_AFTER)
  const hide = () => later(false, HIDE_AFTER)
  const close = () => {
    window.clearTimeout(timer.current)
    setOpen(false)
  }
  // The field it is about pressed or typed in, not the card (whose events come here through React).
  const pressed = (e: { target: EventTarget }) => !card.current?.contains(e.target as Node) && close()
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    if (!open) return setAt(null)
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', close, true)
    }
  }, [open])
  // Placed once its size is known: under what it is about, else over it, inside the window.
  useLayoutEffect(() => {
    if (!open || !anchor.current || !card.current) return
    const box = anchor.current.getBoundingClientRect()
    const { width, height } = card.current.getBoundingClientRect()
    const panel = beside ? anchor.current.closest('[data-panel]')?.getBoundingClientRect() : undefined
    if (panel) {
      const next = [panel.left - GAP - width, panel.right + GAP].find((x) => x >= GAP && x + width <= window.innerWidth - GAP)
      if (next !== undefined) return setAt({ left: next, top: Math.max(GAP, Math.min(window.innerHeight - height - GAP, box.top)) })
    }
    const left = Math.max(GAP, Math.min(window.innerWidth - width - GAP, box.right - width))
    const under = box.bottom + GAP
    const top = under + height <= window.innerHeight - GAP ? under : Math.max(GAP, box.top - GAP - height)
    setAt({ left, top })
  }, [open])
  return (
    <span ref={anchor} className={`tip-anchor${className ? ` ${className}` : ''}`} onPointerEnter={show} onPointerLeave={hide} onFocus={typed ? undefined : show} onBlur={hide} onPointerDown={typed ? pressed : undefined} onKeyDown={typed ? pressed : undefined}>
      {children}
      {open &&
        createPortal(
          <div ref={card} className={`tip-card${beside ? ' tip-wide' : ''}`} role="tooltip" style={at ? { left: at.left, top: at.top } : { left: -9999, top: -9999 }} onPointerEnter={() => window.clearTimeout(timer.current)} onPointerLeave={hide}>
            {tip(close)}
          </div>,
          document.body,
        )}
    </span>
  )
}

/*
 * Every `title` in the app comes up in the same card, in place of the browser's tooltip (the
 * owner's choice: one look for every tooltip). Nothing is written differently for it: a title
 * resting under the pointer is taken off the element, so that the browser shows nothing, kept in
 * `data-tip`, and shown in a card a moment later; it is put back once the pointer leaves or
 * presses, so that the element keeps its title the rest of the time. An element with no text of
 * its own (an icon) keeps its name meanwhile, as its `aria-label`. Large things (the drawing) have
 * the card by the pointer, an item of a list beside the list, the rest under them. A title inside a `Tip` is taken off too, but its
 * card is the Tip's.
 */

/** How long the pointer rests before a title comes up, in ms (the browser waits about as long). */
const TITLE_AFTER = 500
/** Past this size, in pixels, the card follows the pointer rather than the element. */
const LARGE = { width: 400, height: 120 }

/** Starts the app's tooltips for titles; returns what stops them. */
export function startTips(): () => void {
  const card = document.createElement('div')
  card.className = 'tip-card tip-plain'
  card.setAttribute('role', 'tooltip')
  card.hidden = true
  document.body.append(card)
  let current: HTMLElement | SVGElement | null = null
  /** The element last pressed: its title does not come up again until the pointer leaves it. */
  let pressed: Element | null = null
  let timer = 0
  let pointer = { x: 0, y: 0 }
  const watch = new MutationObserver(() => {
    if (!current?.hasAttribute('title')) return
    take(current)
    if (!card.hidden) card.textContent = current.dataset.tip ?? ''
  })

  /** Takes an element's title off it, so the browser shows none. */
  const take = (element: HTMLElement | SVGElement) => {
    const title = element.getAttribute('title')
    if (title === null) return
    element.dataset.tip = title
    element.removeAttribute('title')
    // A field is named by its label: a name of its title in its place would hide that.
    if (!element.hasAttribute('aria-label') && !element.hasAttribute('aria-labelledby') && !element.textContent?.trim() && !element.matches('input, textarea, select')) {
      element.setAttribute('aria-label', title)
      element.dataset.tipLabel = ''
    }
  }
  /** Gives it back, unless the element was given a new one meanwhile. */
  const giveBack = (element: HTMLElement | SVGElement) => {
    const title = element.dataset.tip
    delete element.dataset.tip
    if (element.dataset.tipLabel !== undefined) {
      element.removeAttribute('aria-label')
      delete element.dataset.tipLabel
    }
    if (title !== undefined && !element.hasAttribute('title')) element.setAttribute('title', title)
  }
  const hideCard = () => {
    window.clearTimeout(timer)
    card.hidden = true
  }
  const leave = () => {
    hideCard()
    watch.disconnect()
    if (current) giveBack(current)
    current = null
  }
  const showCard = () => {
    const element = current
    const text = element?.dataset.tip
    if (!element || !element.isConnected || !text) return
    card.textContent = text
    card.hidden = false
    const box = element.getBoundingClientRect()
    const { width, height } = card.getBoundingClientRect()
    // An item of a list has its card beside the list, its right else its left: under it, the card hid the items after it.
    const list = element.matches('[role="menuitem"]') ? element.closest('[role="menu"]')?.getBoundingClientRect() : undefined
    if (list) {
      const right = list.right + GAP
      card.style.left = `${right + width <= window.innerWidth - GAP ? right : Math.max(GAP, list.left - GAP - width)}px`
      card.style.top = `${Math.max(GAP, Math.min(window.innerHeight - height - GAP, box.top))}px`
      return
    }
    const large = box.width > LARGE.width || box.height > LARGE.height
    const anchor = large ? { left: pointer.x, right: pointer.x, top: pointer.y, bottom: pointer.y + 16 } : box
    const middle = (anchor.left + anchor.right) / 2
    const left = Math.max(GAP, Math.min(window.innerWidth - width - GAP, large ? pointer.x + 12 : middle - width / 2))
    const under = anchor.bottom + GAP
    const top = under + height <= window.innerHeight - GAP ? under : Math.max(GAP, anchor.top - GAP - height)
    card.style.left = `${left}px`
    card.style.top = `${top}px`
  }

  const move = (event: PointerEvent) => {
    pointer = { x: event.clientX, y: event.clientY }
    // Nothing comes up while a button is held (a drag), as with the browser's own.
    if (event.buttons !== 0) {
      if (current) leave()
      return
    }
    const target = event.target instanceof Element ? event.target : null
    const element = target?.closest<HTMLElement | SVGElement>('[title], [data-tip]') ?? null
    if (!element || element.closest('.tip-card')) {
      if (current) leave()
      if (pressed && !pressed.contains(target)) pressed = null
      return
    }
    if (pressed && !pressed.contains(element)) pressed = null
    if (element === current) {
      take(element)
      return
    }
    leave()
    current = element
    take(element)
    watch.observe(element, { attributes: true, attributeFilter: ['title'] })
    // Inside a `Tip`, its card says it: one card at a time.
    if (pressed === element || element.closest('.tip-anchor')) return
    timer = window.setTimeout(showCard, TITLE_AFTER)
  }
  const press = (event: PointerEvent) => {
    pressed = current && event.target instanceof Node && current.contains(event.target) ? current : null
    leave()
  }
  const out = (event: PointerEvent) => {
    if (event.relatedTarget === null) leave()
  }
  const events = [
    ['pointermove', move],
    ['pointerover', move],
    ['pointerdown', press],
    ['pointerout', out],
    ['wheel', hideCard],
    ['keydown', hideCard],
    ['scroll', hideCard],
  ] as const
  for (const [name, handler] of events) window.addEventListener(name, handler as EventListener, { capture: true, passive: true })
  return () => {
    leave()
    for (const [name, handler] of events) window.removeEventListener(name, handler as EventListener, { capture: true })
    card.remove()
  }
}
