import { dist, hitTest, type Vec2 } from '@opencalque/core'
import { deleteSelection } from '../actions'
import { select, useStore } from '../store'
import { toWorld } from '../view'
import { get, local, reset, type Canvas } from './runtime'

/*
 * A touch screen and a stylus, before the canvas's own handling of the pointer: two fingers pinch
 * and move the view, a finger held still opens the menu of a right click, the hand that holds a
 * stylus is left out of the drawing, and the eraser at the stylus's other end takes away what it
 * is put on. A finger alone, and the stylus's tip, go on to the canvas as a mouse does.
 */

/** How long a finger is held still, in ms, for the menu of a right click. */
const HOLD = 550
/** How far a finger may stray, in screen pixels, and still be held still. */
const STILL = 10
/** How long after a stylus was last seen, in ms, a finger is taken for the hand that holds it. */
const PEN_GRACE = 800

interface Pinch {
  /** The two fingers' distance apart and their middle when the pinch began, and the view then. */
  distance: number
  middle: Vec2
  view: { x: number; y: number; zoom: number }
}

/** What the canvas does with a pointer event it is given first: true when it took it, and the canvas should do nothing more with it. */
export interface TouchHandling {
  down(e: PointerEvent | React.PointerEvent): boolean
  move(e: PointerEvent | React.PointerEvent): boolean
  up(e: PointerEvent | React.PointerEvent): boolean
}

/**
 * The touch and stylus handling of a canvas. `rightClick` opens the menu for what is at a point of
 * the screen, as the right button does.
 */
export function touchHandling(c: Canvas, rightClick: (at: { clientX: number; clientY: number }) => void): TouchHandling {
  const fingers = new Map<number, Vec2>()
  let pinch: Pinch | null = null
  /** Set once two fingers have been down: the rest of the fingers' movements are theirs, until all are lifted. */
  let spent = false
  let hold: { timer: number; at: Vec2; done: boolean } | null = null
  let penSeen = -Infinity

  const middle = (): Vec2 => {
    const [a, b] = [...fingers.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }
  const apart = (): number => {
    const [a, b] = [...fingers.values()]
    return dist(a, b)
  }
  const stopHold = () => {
    if (hold) clearTimeout(hold.timer)
    hold = null
  }
  const startPinch = () => {
    const rect = c.element().getBoundingClientRect()
    const m = middle()
    pinch = { distance: Math.max(1, apart()), middle: { x: m.x - rect.left, y: m.y - rect.top }, view: get().view }
  }

  return {
    down(e) {
      if (e.pointerType === 'pen') {
        penSeen = performance.now()
        // The eraser at its other end (the fifth button): what it is put on goes.
        if (e.button === 5 || (e.buttons & 32) !== 0) {
          const s = get()
          const under = hitTest(c.scene, toWorld(local(c, e), s.view), 6 / s.view.zoom)
          if (under) {
            select([under.id])
            deleteSelection()
          }
          return true
        }
        return false
      }
      if (e.pointerType !== 'touch') return false
      // The side of the hand that holds the stylus, before its tip lands and a moment after.
      if (performance.now() - penSeen < PEN_GRACE) return true
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (fingers.size === 2) {
        // A second finger: what the first had begun is let go, and the two move the view.
        stopHold()
        reset(c)
        c.pan = null
        spent = true
        startPinch()
        return true
      }
      if (fingers.size > 2 || spent) return true
      const at = { x: e.clientX, y: e.clientY }
      hold = {
        at,
        done: false,
        timer: window.setTimeout(() => {
          if (!hold || fingers.size !== 1) return
          hold.done = true
          reset(c)
          rightClick({ clientX: at.x, clientY: at.y })
        }, HOLD),
      }
      return false
    },
    move(e) {
      if (e.pointerType === 'pen') penSeen = performance.now()
      if (e.pointerType !== 'touch' || !fingers.has(e.pointerId)) return e.pointerType === 'touch' && performance.now() - penSeen < PEN_GRACE
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (hold && !hold.done && dist(hold.at, { x: e.clientX, y: e.clientY }) > STILL) stopHold()
      if (hold?.done) return true
      if (pinch && fingers.size >= 2) {
        const rect = c.element().getBoundingClientRect()
        const m = middle()
        const now = { x: m.x - rect.left, y: m.y - rect.top }
        const zoom = Math.min(20, Math.max(0.002, (pinch.view.zoom * apart()) / pinch.distance))
        // What was under the fingers' middle when the pinch began stays under it, wherever it goes.
        const world = toWorld(pinch.middle, pinch.view)
        useStore.setState({ view: { zoom, x: now.x - world.x * zoom, y: now.y - world.y * zoom } })
        return true
      }
      return spent
    },
    up(e) {
      if (e.pointerType === 'pen') {
        penSeen = performance.now()
        return false
      }
      if (e.pointerType !== 'touch') return false
      const known = fingers.delete(e.pointerId)
      const held = hold?.done ?? false
      if (fingers.size === 0) stopHold()
      if (fingers.size < 2) pinch = null
      const taken = !known || spent || held
      if (fingers.size === 0) spent = false
      // Two fingers down, then one lifted: the other goes on moving the view.
      if (fingers.size >= 2) startPinch()
      return taken
    },
  }
}
