import { useEffect, useState } from 'react'
import { checkDrawing, checkScale, rootOf, span, type DrawingProblem, type Op } from '@opencalque/core'
import { goTo, show3d, zoomToSelection } from './actions'
import { registry, useExtensions } from './extensions'
import { apply, select, useSettledDoc, useStore } from './store'

/*
 * What the drawing can tell is wrong with it (`checkDrawing`), for the person: the Problems panel
 * lists all of it, worked out while the panel is open; the menu bar says, whatever is open, when a
 * height looks typed in the wrong unit (`checkScale`), the one kind of problem a plan half drawn
 * never has, unlike a room whose walls do not close yet. Never a window or a toast: a note to
 * open when one wants (the owner's choice).
 */

/** How long after the drawing last changed it is checked again, in ms: once a gesture is over, not at each of its steps. */
const SETTLE = 400

/**
 * The problems of the drawing as it settles (`useSettledDoc`): all of them (`whole`), those the
 * person ignored included (`isAccepted` sorts them out), or only the heights out of scale that are
 * not ignored. Null until it was first checked.
 */
export function useProblems(whole: boolean): DrawingProblem[] | null {
  const doc = useSettledDoc()
  // The objects of extensions loaded since are checked as their kinds say.
  const extensions = useExtensions((s) => s.version)
  const [found, setFound] = useState<DrawingProblem[] | null>(null)
  const first = found === null
  useEffect(() => {
    const timer = window.setTimeout(
      () => setFound(whole ? span('problems: the drawing checked', () => checkDrawing(doc, registry, undefined, true)) : span('problems: heights checked', () => checkScale(doc))),
      first ? 0 : SETTLE,
    )
    return () => window.clearTimeout(timer)
  }, [doc, whole, whole ? extensions : 0])
  return found
}

/**
 * Shows where a problem is: the plan or the component it is on, what it speaks of selected, in the
 * middle of the view, in 2D. What the drawing no longer holds is left out.
 */
export function showProblem(problem: DrawingProblem): void {
  const { doc } = useStore.getState()
  const nodes = problem.nodes.filter((id) => doc.nodes[id])
  if (nodes.length === 0 || !goTo(nodes[0])) return
  show3d(false)
  // What lies on the same plan as the first: a wall and the socket beside it.
  const root = rootOf(doc, doc.nodes[nodes[0]].parent)?.id
  select(nodes.filter((id) => rootOf(doc, doc.nodes[id].parent)?.id === root))
  zoomToSelection()
}

/**
 * Says a problem is meant (`ignore`) or no longer (`!ignore`): its kind added to or taken from what
 * each node it names accepts (`accepted`), kept in the drawing, one step to undo. Taken back, it
 * stays on a node another problem still ignored names (`ignored`): the wall of two sockets beside
 * it, one of them heeded again.
 */
export function ignoreProblem(problem: DrawingProblem, ignore: boolean, ignored: readonly DrawingProblem[] = []): void {
  const { doc } = useStore.getState()
  const ops: Op[] = []
  const kept = new Set(ignored.filter((other) => other !== problem && other.kind === problem.kind).flatMap((other) => other.nodes))
  for (const id of problem.nodes) {
    const node = doc.nodes[id]
    if (!node || (!ignore && kept.has(id))) continue
    const had = node.accepted ?? []
    const next = ignore ? [...new Set([...had, problem.kind])] : had.filter((kind) => kind !== problem.kind)
    if (next.length !== had.length) ops.push({ op: 'update_node', id, patch: { accepted: next.length > 0 ? next : null } })
  }
  if (ops.length > 0) apply(ops)
}
