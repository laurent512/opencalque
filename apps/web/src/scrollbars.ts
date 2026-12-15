/**
 * The app's scrollbars. The system's take a strip of whatever scrolls, and appear and disappear
 * with its content, moving everything beside them; they are switched off everywhere
 * (`scrollbar-width: none` on every element, styles.css). In their place, one thin thumb is laid
 * over the edge of whatever scrolls under the pointer, or has just scrolled: shown while the
 * pointer is over it and for a moment after it scrolls, dragged to scroll. One per direction for
 * the whole app, so any area that scrolls has it, a window, a menu, a list or a panel alike,
 * without anything to add to it.
 */

/** The shortest a thumb gets, in pixels, however long what it scrolls. */
const SHORTEST = 24
/** How long a thumb stays after the last scroll when the pointer is not over the area, in ms. */
const LINGER = 900
/** The strip along the edge a thumb takes, in pixels: wider than the bar it shows, to be easy to grab. */
const STRIP = 12

type Axis = 'y' | 'x'

const scrolls = (el: HTMLElement, axis: Axis) => {
  const style = getComputedStyle(el)
  const overflow = axis === 'y' ? style.overflowY : style.overflowX
  if (overflow !== 'auto' && overflow !== 'scroll') return false
  return axis === 'y' ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1
}

/** The innermost area holding `node` that scrolls either way. */
function scrollerOf(node: EventTarget | null): HTMLElement | null {
  for (let el = node instanceof Element ? node : null; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el instanceof HTMLElement && (scrolls(el, 'y') || scrolls(el, 'x'))) return el
  }
  return null
}

/** Starts the app's scrollbars; returns what stops them. */
export function startScrollbars(): () => void {
  const thumbs = { y: document.createElement('div'), x: document.createElement('div') }
  for (const axis of ['y', 'x'] as const) {
    thumbs[axis].className = `scroll-thumb ${axis === 'y' ? 'vertical' : 'horizontal'}`
    thumbs[axis].setAttribute('aria-hidden', 'true')
    document.body.append(thumbs[axis])
  }

  /** The area the thumbs are on. */
  let target: HTMLElement | null = null
  /** The area under the pointer, if one scrolls. */
  let hovered: HTMLElement | null = null
  let dragging: Axis | null = null
  /**
   * Whether the browser took the pointer away, as it does when something starts being dragged (a
   * row, a modifier, a file): the pointer then "leaves" the page without leaving the window, which
   * is not a reason to show the thumbs, of the area last scrolled, perhaps another panel (the
   * owner's report: Structure's came up as a modifier was dragged in Properties).
   */
  let taken = false
  let awake = false
  let frame = 0
  let sleep: ReturnType<typeof setTimeout> | null = null

  /**
   * Whether something laid over the area (a menu, a window, the backdrop of either) covers the
   * thumb's bar: the thumbs are above everything, so they would show through it. Tried at both ends
   * of the bar and its middle.
   */
  const covered = (area: HTMLElement, points: [number, number][]) =>
    points.some(([x, y]) => {
      const top = document.elementsFromPoint(x, y).find((el) => el !== thumbs.y && el !== thumbs.x)
      return top !== undefined && !area.contains(top)
    })

  const place = (axis: Axis) => {
    const thumb = thumbs[axis]
    if (!target || !target.isConnected || !scrolls(target, axis)) return void (thumb.style.display = 'none')
    const box = target.getBoundingClientRect()
    const left = box.left + target.clientLeft
    const top = box.top + target.clientTop
    // The middle of the bar across the strip (it is 6 pixels thick, 2 from the edge: styles.css).
    const across = STRIP - 5
    let rect: { left: number; top: number; width: number; height: number }
    let ends: [number, number][]
    if (axis === 'y') {
      const seen = target.clientHeight
      const length = Math.max(SHORTEST, (seen * seen) / target.scrollHeight)
      const at = (target.scrollTop / (target.scrollHeight - seen)) * (seen - length)
      rect = { left: left + target.clientWidth - STRIP, top: top + at, width: STRIP, height: length }
      ends = [1, length / 2, length - 1].map((d) => [rect.left + across, rect.top + d])
    } else {
      const seen = target.clientWidth
      const length = Math.max(SHORTEST, (seen * seen) / target.scrollWidth)
      const at = (Math.abs(target.scrollLeft) / (target.scrollWidth - seen)) * (seen - length)
      rect = { left: left + at, top: top + target.clientHeight - STRIP, width: length, height: STRIP }
      ends = [1, length / 2, length - 1].map((d) => [rect.left + d, rect.top + across])
    }
    if (covered(target, ends)) return void (thumb.style.display = 'none')
    thumb.style.display = ''
    Object.assign(thumb.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` })
  }

  // While awake, the thumbs follow the area every frame: it scrolls, grows as rows come, moves with its window.
  const follow = () => {
    place('y')
    place('x')
    frame = awake ? requestAnimationFrame(follow) : 0
  }

  const setAwake = (on: boolean) => {
    awake = on
    for (const thumb of Object.values(thumbs)) thumb.classList.toggle('awake', on)
    if (on && !frame) frame = requestAnimationFrame(follow)
  }

  /** Shows the thumbs, and lets them go after a moment unless the pointer is on the area or one is held. */
  const wake = () => {
    setAwake(true)
    if (sleep) clearTimeout(sleep)
    sleep = setTimeout(() => {
      if (!dragging && hovered !== target) setAwake(false)
    }, LINGER)
  }

  const over = (event: PointerEvent) => {
    // The pointer is back over the page.
    taken = false
    if (dragging || event.target === thumbs.y || event.target === thumbs.x) return
    const found = scrollerOf(event.target)
    if (found === hovered) return
    hovered = found
    if (found) target = found
    wake()
  }

  const out = (event: PointerEvent) => {
    // The pointer taken by a drag beginning: it has not left the window.
    if (taken) return
    // The pointer left the window.
    if (event.relatedTarget === null && !dragging) {
      hovered = null
      wake()
    }
  }

  const scrolled = (event: Event) => {
    const el = event.target
    if (!(el instanceof HTMLElement) || dragging) return
    if (el !== target && !(scrolls(el, 'y') || scrolls(el, 'x'))) return
    target = el
    wake()
  }

  // Caught on the window before anything else (`startScrollbars` runs before the app does), so that
  // grabbing the thumb of an open menu's list does not count as a click outside it, which closes it.
  const press = (event: PointerEvent) => {
    const axis = event.target === thumbs.y ? 'y' : event.target === thumbs.x ? 'x' : null
    const area = target
    if (!axis || !area || event.button !== 0) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const thumb = thumbs[axis]
    thumb.setPointerCapture(event.pointerId)
    dragging = axis
    thumb.classList.add('dragging')
    const start = axis === 'y' ? event.clientY : event.clientX
    const from = axis === 'y' ? area.scrollTop : area.scrollLeft
    const seen = axis === 'y' ? area.clientHeight : area.clientWidth
    const whole = axis === 'y' ? area.scrollHeight : area.scrollWidth
    const length = axis === 'y' ? thumb.offsetHeight : thumb.offsetWidth
    const ratio = (whole - seen) / Math.max(1, seen - length)
    const move = (e: PointerEvent) => {
      const to = from + ((axis === 'y' ? e.clientY : e.clientX) - start) * ratio
      if (axis === 'y') area.scrollTop = to
      else area.scrollLeft = to
    }
    const end = () => {
      dragging = null
      thumb.classList.remove('dragging')
      thumb.removeEventListener('pointermove', move)
      thumb.removeEventListener('pointerup', end)
      thumb.removeEventListener('pointercancel', end)
      hovered = scrollerOf(document.elementFromPoint(lastX, lastY))
      wake()
    }
    thumb.addEventListener('pointermove', move)
    thumb.addEventListener('pointerup', end)
    thumb.addEventListener('pointercancel', end)
  }
  let lastX = 0
  let lastY = 0
  const moved = (event: PointerEvent) => {
    lastX = event.clientX
    lastY = event.clientY
  }

  // A drag: no thumb while something is carried, but for an area it scrolls (`scrolled`); until the pointer comes back.
  const lost = () => {
    taken = true
  }
  const carried = () => {
    taken = true
    hovered = null
    if (sleep) clearTimeout(sleep)
    setAwake(false)
  }
  const back = () => {
    taken = false
  }

  window.addEventListener('pointerdown', press, true)
  document.addEventListener('pointercancel', lost, true)
  document.addEventListener('dragstart', carried, true)
  document.addEventListener('dragend', back, true)
  document.addEventListener('pointerdown', back, true)
  document.addEventListener('pointerover', over, true)
  document.addEventListener('pointerout', out, true)
  document.addEventListener('pointermove', moved, { capture: true, passive: true })
  document.addEventListener('scroll', scrolled, { capture: true, passive: true })

  return () => {
    window.removeEventListener('pointerdown', press, true)
    document.removeEventListener('pointercancel', lost, true)
    document.removeEventListener('dragstart', carried, true)
    document.removeEventListener('dragend', back, true)
    document.removeEventListener('pointerdown', back, true)
    document.removeEventListener('pointerover', over, true)
    document.removeEventListener('pointerout', out, true)
    document.removeEventListener('pointermove', moved, true)
    document.removeEventListener('scroll', scrolled, true)
    if (sleep) clearTimeout(sleep)
    if (frame) cancelAnimationFrame(frame)
    thumbs.y.remove()
    thumbs.x.remove()
  }
}
