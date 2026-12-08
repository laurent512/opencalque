import { dist, sub, type AlignCandidate, type Alignable, type Refused, type Vec2 } from '@opencalque/core'

const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y
const cross = (a: Vec2, b: Vec2) => a.x * b.y - a.y * b.x

/*
 * How a drag reads the pointer (the owner's choice).
 *
 * Moving, what is dragged is pulled only by what is ahead of it along each axis: a line it has
 * gone past lets go at once (not a neighbour it is set against: past that is inside it), and it follows the pointer to the next one ahead, rather than
 * staying stuck until the pointer is out of reach (`heading`, the way the pointer went over the
 * last `HEADING` ms, less than `still` being no way). Stopped for `SETTLE` ms, it settles on what is
 * near either way: gone a little past a line and stopped, it goes back onto it.
 *
 * What a drag has been pulled away from. Going on after a snap may be three
 * things: passing over it on the way somewhere, moving the other way while keeping it, or fighting
 * it to put what is dragged beside it. Only the last refuses it.
 *
 * A place that held what is dragged for `HELD` ms is left when the pointer pulls it off along the
 * place's own axis (across a line lined up with, out of a wall). Then:
 * - the pointer stays near where it left it, within `near` for `LINGER` ms: it is wanted beside
 *   it, and the place is refused at once;
 * - the pointer goes on past `near`: it was passed, nothing is counted;
 * - it is caught again before either: once more back and forth, and refused the `REFUSALS`th time.
 *   Stopped within reach of it, what is dragged settles back on it, which counts so too: stopping
 *   just past a line puts it on the line, and fighting it twice refuses it.
 * Left by moving the other way (a snap along the wall, the pointer drawn out of the wall), nothing
 * is counted. Refused, a place is offered no more until the drop, and the next best is taken
 * instead (the line of the units under a hood, then the face of the wall, then nothing). The next
 * drag starts afresh.
 *
 * A wall holds what is dragged against it only until it is pulled out of it by `leave` more than it
 * has been while there (`holds`): it is caught from as far as `MOUNT_REACH`, so as to be put on a
 * wall from beside it, but let go from no further than lining up does.
 *
 * Each place is named by a key: a wall to go against, a line out of its face in line with the
 * units over or under, or a way of lining up with something (`candidateKey`).
 */

/** How long a place must have held what is dragged, in ms, for leaving it to count. */
export const HELD = 250
/** How long the pointer stays near a place it pulled off, in ms, for it to be refused at once. */
export const LINGER = 300
/** How many times back and forth refuse a place. */
export const REFUSALS = 2
/** How far back the way the pointer is heading is read, in ms. */
export const HEADING = 100
/** How long after the pointer stops what is dragged settles on what is near it either way, in ms: longer than `HEADING`. */
export const SETTLE = 120
/** How far the pointer may move over `HEADING`, in screen pixels, and still be standing: a hand is never quite still. */
export const STILL = 3

/** The way the pointer heads along each axis: 1, -1, or 0 when it hardly moved lately. */
export interface Heading {
  x: -1 | 0 | 1
  y: -1 | 0 | 1
}

export const wallKey = (wall: string) => `wall:${wall}`
export const lineKey = (wall: string, off: number) => `line:${wall}:${Math.round(off)}`

/** A place that holds what is dragged, and the way the pointer pulls it off: across a line lined up with, out of a wall. */
export interface Held {
  key: string
  axis: Vec2
}

export const AXES = { x: { x: 1, y: 0 }, y: { x: 0, y: 1 } } as const

/**
 * The key of a way of lining up, given what it lines up with and where the low side of what is
 * moved now is along its axis (`lo`): equal gaps are named by where they put it.
 */
export function candidateKey(c: AlignCandidate, other: Alignable | undefined, lo: number): string {
  if (c.rule === 'space') return `${c.axis}:space:${Math.round(lo + c.change)}`
  return `${c.axis}:${c.rule}:${other?.id ?? c.other}:${c.own}:${c.target}`
}

export class Refusals {
  /** What holds it now: since when, and the way it is pulled off. */
  private readonly holding = new Map<string, { from: number; axis: Vec2 }>()
  /** What it was pulled off, not yet known to be refused or passed: where the pointer was then, and when. */
  private readonly pending = new Map<string, { at: Vec2; from: number }>()
  private readonly times = new Map<string, number>()
  /** Where the pointer was at the last step. */
  private last: Vec2 | null = null
  /** Where the pointer was lately, and when. */
  private readonly trail: { at: Vec2; t: number }[] = []
  /** The way it heads now. */
  private way: Heading = { x: 0, y: 0 }
  /** The step that settles what is dragged once the pointer stops. */
  settling: ReturnType<typeof setTimeout> | null = null
  /** The place against a wall it is held at, and the least it has been pulled out of it there. */
  private hold: { place: string; wall: string; least: number; off: boolean } | null = null
  readonly refused = new Set<string>()

  /**
   * At the start of a step, the pointer at `pointer`: the way it is heading, along each axis that it
   * moved more than `still` along over the last `HEADING` ms; what was pulled off and stayed near is
   * refused, what was passed is forgotten.
   */
  tick(pointer: Vec2, now: number, near: number, still = 0): Heading {
    this.trail.push({ at: pointer, t: now })
    while (this.trail.length > 1 && now - this.trail[0].t > HEADING) this.trail.shift()
    const from = this.trail[0].at
    const sign = (v: number) => (Math.abs(v) <= still ? 0 : v > 0 ? 1 : -1)
    this.way = { x: sign(pointer.x - from.x), y: sign(pointer.y - from.y) }
    for (const [key, left] of this.pending) {
      if (dist(pointer, left.at) > near) this.pending.delete(key)
      else if (now - left.from >= LINGER) {
        this.pending.delete(key)
        this.refused.add(key)
      }
    }
    return this.way
  }

  /**
   * Whether lining up by `c` would pull what is dragged back, against the way the pointer is
   * heading. Not against a neighbour (`touch`): past it is inside it, not on the way elsewhere.
   */
  private behind(c: AlignCandidate): boolean {
    return c.rule !== 'touch' && c.change * this.way[c.axis] < -1e-9
  }

  /** At the end of a step, what holds what is dragged now. */
  caught(held: Held[], pointer: Vec2, now: number): void {
    const axes = new Map(held.map(({ key, axis }) => [key, axis]))
    const step = this.last ? sub(pointer, this.last) : { x: 0, y: 0 }
    for (const [key, was] of this.holding) {
      if (axes.has(key)) continue
      this.holding.delete(key)
      // Passed over, or left by moving the other way: nothing to count.
      if (now - was.from < HELD || Math.abs(dot(step, was.axis)) < Math.abs(cross(step, was.axis))) continue
      this.pending.set(key, { at: pointer, from: now })
    }
    for (const [key, axis] of axes) {
      if (this.holding.has(key)) continue
      if (this.pending.delete(key)) {
        const times = (this.times.get(key) ?? 0) + 1
        this.times.set(key, times)
        if (times >= REFUSALS) this.refused.add(key)
      }
      this.holding.set(key, { from: now, axis })
    }
    this.last = pointer
  }

  /**
   * Whether `place` against `wall` (its `wallKey` or `lineKey`) holds what is dragged, the pointer
   * having it `pull` mm out of where it would stand there: until it is pulled out `leave` more than
   * it has been since it went there. A new place takes it from wherever it is caught.
   */
  holds(place: string, wall: string, pull: number, leave: number): boolean {
    const out = Math.max(0, pull)
    if (this.hold?.place !== place) this.hold = { place, wall, least: out, off: false }
    this.hold.least = Math.min(this.hold.least, out)
    this.hold.off = out - this.hold.least > leave
    return !this.hold.off
  }

  /** No wall in reach: the next catches what is dragged from as far as it reaches. */
  free(): void {
    this.hold = null
  }

  /** The wall what is dragged has been pulled off and is still near, by id: it is not lined up with meanwhile. */
  get pulledOff(): string | null {
    return this.hold?.off ? this.hold.wall : null
  }

  /** What `moveAgainstWall` is to leave out: what is refused, and along the wall what is behind. `lo` as `candidateKey` takes it. */
  againstWall(lo: number): Refused {
    if (this.refused.size === 0 && !this.way.x && !this.way.y) return {}
    const walls = new Set([...this.refused].filter((key) => key.startsWith('wall:')).map((key) => key.slice(5)))
    return { walls, lines: (wall, off) => this.refused.has(lineKey(wall, off)), skip: (c, other) => this.behind(c) || this.refused.has(candidateKey(c, other, lo)) }
  }

  /**
   * Whether `alignMove` is to leave out a way of lining up: behind, refused, or with a wall refused
   * or just pulled off. `lo` gives where the low side of what is moved is along each axis.
   */
  skip(lo: { x: number; y: number }): ((c: AlignCandidate, other: Alignable | undefined) => boolean) | undefined {
    const off = this.pulledOff
    if (this.refused.size === 0 && !off && !this.way.x && !this.way.y) return undefined
    return (c, other) => this.behind(c) || this.refused.has(candidateKey(c, other, lo[c.axis])) || (!!other?.id && (other.id === off || this.refused.has(wallKey(other.id))))
  }
}

const ofDrags = new WeakMap<object, Refusals>()

/** The refusals of a drag, kept with its gesture: a new drag has none. */
export function refusalsOf(drag: object): Refusals {
  let found = ofDrags.get(drag)
  if (!found) ofDrags.set(drag, (found = new Refusals()))
  return found
}
