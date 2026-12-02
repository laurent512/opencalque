import { applyEdit, buildScene, childrenOf, leavesOf, moveOps, movesMuch, openingSpan, pagesOf, roomsAfterEdit, setProfiling, takeMeasures, wallFollowOps, type Document, type Node, type Op, type Registry, type SceneItem } from '@opencalque/core'

/*
 * Gestures replayed as the editor makes them, step by step, measured: the time of a step, and the
 * work done in it, counted. Times differ from one computer to the next; counts do not, and are
 * what the tests hold to budgets (`budgets.test.ts`).
 */

/** What one gesture cost, by step. */
export interface Measured {
  /** The time of a step, the middle one of all the steps, in ms. */
  ms: number
  /** The items of the scene drawn again at each step, on average. */
  itemsDrawn: number
  /** The shades of suns worked out at each step, on average. */
  shades: number
  /** What took the time, by span, in ms a step, the longest first. */
  spans: [string, number][]
  /** The time of the release: the scene built again once the gesture is over, which draws what waited (a sun's shade). */
  release: number
  /** The shades worked out at the release. */
  releaseShades: number
}

/**
 * Drags `nodes` as the Select tool does (`moveMove` in the editor): at each step, from the drawing
 * as it was when the drag began, the operations that move them and stretch the walls joined to
 * them, applied with what follows (`applyEdit`), the rooms the edit would put in by themselves
 * looked for (not added: the editor would add them once, where the drag closed a space), and the
 * scene built from the one of the step before with the gesture under way (`settling`) and for the
 * screen (`live`: a sun's shade painted, not worked out), as the canvas does; then the release, the
 * scene of the last step built again without the gesture.
 */
export function drag(doc: Document, nodes: Node[], registry: Registry, steps = 10): Measured {
  const page = pageOf(doc, nodes)
  let previous: { doc: Document; scene: SceneItem[] } = { doc, scene: buildScene(doc, page, registry, undefined, { live: true }) }
  const times: number[] = []
  let itemsDrawn = 0
  let roomsAtRelease: { doc: Document; ops: Op[] } | null = null
  let shades = 0
  const spans = new Map<string, number>()
  setProfiling(true)
  try {
    for (let step = 1; step <= steps; step++) {
      takeMeasures()
      const start = performance.now()
      const d = { x: step * 50, y: step * 20 }
      const ops = [...nodes.flatMap((node) => moveOps(doc, node, d)), ...wallFollowOps(doc, nodes, d, registry)]
      const done = applyEdit(doc, ops, registry)
      // As the editor: rooms looked for at each step, or once at the release when much moves at once.
      if (!movesMuch(doc, done.ops)) roomsAfterEdit(doc, done.doc, page, done.ops)
      else roomsAtRelease = done
      previous = { doc: done.doc, scene: buildScene(done.doc, page, registry, previous, { settling: true, live: true }) }
      times.push(performance.now() - start)
      const measured = takeMeasures()
      for (const span of measured.spans) {
        if (span.name.startsWith('draw ')) itemsDrawn++
        spans.set(span.name, (spans.get(span.name) ?? 0) + span.ms)
      }
      shades += measured.counts.get('sun: shade worked out') ?? 0
    }
    takeMeasures()
  } finally {
    setProfiling(false)
  }
  setProfiling(true)
  const released = performance.now()
  if (roomsAtRelease) roomsAfterEdit(doc, roomsAtRelease.doc, page, roomsAtRelease.ops)
  buildScene(previous.doc, page, registry, previous, { live: true })
  const release = performance.now() - released
  const releaseShades = takeMeasures().counts.get('sun: shade worked out') ?? 0
  setProfiling(false)
  times.sort((a, b) => a - b)
  return {
    ms: times[times.length >> 1],
    itemsDrawn: itemsDrawn / steps,
    shades: shades / steps,
    spans: [...spans]
      .map(([name, ms]): [string, number] => [name, ms / steps])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12),
    release,
    releaseShades,
  }
}

/** The page the nodes are on, or the drawing's first page. */
function pageOf(doc: Document, nodes: Node[]): string {
  let id = nodes[0]?.parent ?? null
  for (let hops = 0; id && doc.nodes[id] && doc.nodes[id].type !== 'page' && hops < 100; hops++) id = doc.nodes[id].parent
  return id ?? pagesOf(doc)[0].id
}

/** A gesture to measure: what it is, and what it drags. */
export interface Scenario {
  name: string
  nodes: Node[]
}

/**
 * What to drag on any drawing, chosen on the page that holds the most: a dimension, an object that
 * is not a door or a window, a wall, the group that holds the most, and everything on the page at once.
 */
export function scenariosOf(doc: Document, registry: Registry): Scenario[] {
  const page = pagesOf(doc).sort((a, b) => childrenOf(doc, b.id).length - childrenOf(doc, a.id).length)[0]
  const top = childrenOf(doc, page.id).filter((node) => node.type !== 'paper' && !node.locked)
  const first = (test: (node: Node) => boolean, name: string): Scenario[] => {
    const node = top.find(test)
    return node ? [{ name, nodes: [node] }] : []
  }
  return [
    ...first((node) => node.type === 'dimension', 'drag a dimension'),
    ...first((node) => node.type === 'parametric' && openingSpan(node, registry) === null, 'drag an object'),
    ...first((node) => node.type === 'wall', 'drag a wall'),
    // The group holding the most: a floor of a plan, as a whole.
    ...[...top.filter((node) => node.type === 'group')].sort((a, b) => leavesOf(doc, b.id).length - leavesOf(doc, a.id).length).slice(0, 1).map((node) => ({ name: 'drag a group', nodes: [node] })),
    { name: 'drag everything', nodes: top },
  ]
}
