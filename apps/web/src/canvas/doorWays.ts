import type { ParametricKind } from '@opencalque/core'
import { registry } from '../extensions'
import { useStore } from '../store'
import { drawing } from './drawing'

/*
 * The ways a door about to be placed can open, to choose among before the click that
 * puts it on a wall. Left alone, it opens to the side of the wall the pointer is on. A way chosen
 * is kept whichever side of the wall is clicked and whichever way the wall was drawn.
 */

/** A way to open: the props that make it. */
export type DoorWay = { hinge?: string; flip: boolean }

/**
 * The turn a way chosen is kept to, in degrees: as its picture shows it on a level wall, a quarter
 * turn clockwise on an upright one. One degree off level, so that an upright wall drawn downwards
 * and one drawn upwards give the same.
 */
export const KEPT_TURN = 1

/** The ways an opening with `props` can be put on a wall; none when all of them would be drawn alike. */
export function doorWays(kind: ParametricKind, props: Record<string, unknown>): DoorWay[] {
  const resolved = registry.resolveProps(kind, props)
  const hinge = kind.params.find((p) => p.key === 'hinge')
  const hinges = hinge?.options && (hinge.shown?.(resolved) ?? true) ? hinge.options : [undefined]
  const sides = kind.params.some((p) => p.key === 'flip' && p.type === 'boolean') ? [false, true] : [false]
  const drawn = new Set<string>()
  const ways = sides.flatMap((flip) => hinges.map((one): DoorWay => ({ ...(one === undefined ? {} : { hinge: one }), flip }))).filter((way) => {
    const picture = JSON.stringify(kind.build({ ...resolved, ...way }, {}))
    return !drawn.has(picture) && drawn.add(picture)
  })
  return ways.length > 1 ? ways : []
}

/** Chooses the way the opening being placed opens; null leaves it to the side the pointer is on again. */
export function chooseWay(way: DoorWay | null): void {
  const { placing } = useStore.getState()
  if (placing?.type !== 'parametric') return
  useStore.setState({ placingKept: way !== null, placing: { ...placing, props: { ...placing.props, ...(way ?? { flip: false }) } } })
  drawing.refresh?.()
}
