import { span } from './perf'
import { applyOps, type Op } from './ops'
import type { Registry } from './registry'
import type { Document } from './schema'
import { dimensionFollowOps } from './dimensionfollow'
import { elevationFollowOps } from './elevation'
import { mountFollowOps, openingFollowOps } from './walls/follow'
import { tagFollowOps } from './tags'
import { childrenOf } from './document'
import { dist, norm, sub } from './geometry'
import { moveOps } from './kinds'
import { mosaicFollowOps } from './mosaic-layout'
import { dot } from './walls/course'
import { asBaseUnit, isFormerKind, withCurrentKind } from './former-kinds'

/**
 * `ops` applied to `doc`, with what follows from them: the doors and windows of the walls they
 * changed, what is fixed on their faces and the elevations of those faces, put back on them
 * (`openingFollowOps`, `mountFollowOps`, `elevationFollowOps`), and the ends of the dimensions on
 * the points that moved (`dimensionFollowOps`), and the tags of the objects that moved
 * (`tagFollowOps`), so that no edit of a wall has to see to them; and the pictures and views of
 * each mosaic it changed laid out again in their cells (`mosaicFollowOps`).
 * Whatever edits a drawing for someone (the editor, the assistant, the CLI, an outside agent) comes
 * through here, so that one list of operations makes one drawing wherever it is applied. `applyOps`
 * alone does what the operations say and nothing more. An operation that adds a kind folded into
 * another (a sink, a hob, a dishwasher: `former-kinds.ts`), or makes an object one, adds or makes
 * what it is now, so that what a script written before does means the same.
 */
export function applyEdit(doc: Document, ops: Op[], registry: Registry): { doc: Document; ops: Op[] } {
  return span('edit', () => editOf(doc, withCurrentKinds(doc, ops), registry))
}

/** `ops`, those that add an object of a former kind, or make one of it, adding or making the base unit that draws it. Themselves when none does. */
function withCurrentKinds(doc: Document, ops: Op[]): Op[] {
  if (!ops.some((op) => (op.op === 'add_node' && isFormerKind((op.node as { kind?: unknown }).kind)) || (op.op === 'update_node' && isFormerKind(op.patch.kind)))) return ops
  return ops.map((op): Op => {
    if (op.op === 'add_node') return { ...op, node: withCurrentKind(op.node) }
    if (op.op !== 'update_node' || !isFormerKind(op.patch.kind)) return op
    const was = doc.nodes[op.id]
    const props = 'props' in op.patch ? op.patch.props : was?.type === 'parametric' ? was.props : {}
    return { ...op, patch: { ...op.patch, ...asBaseUnit(op.patch.kind, props) } }
  })
}

function editOf(doc: Document, given: Op[], registry: Registry): { doc: Document; ops: Op[] } {
  const done = span('edit: apply operations', () => applyOps(doc, given))
  // Each mosaic changed, or whose pieces changed, laid out again first: what follows a picture or a view moved follows it where its cell puts it.
  const laid = mosaicFollowOps(doc, done, given, registry)
  const next = laid.length > 0 ? applyOps(done, laid) : done
  const ops = laid.length > 0 ? [...given, ...laid] : given
  const changed = ops.flatMap((op) => (op.op === 'update_node' ? [op.id] : []))
  const follow =
    changed.length > 0
      ? [
          ...span('edit: doors and windows follow', () => openingFollowOps(doc, next, changed, registry)),
          ...span('edit: fixtures follow', () => mountFollowOps(doc, next, changed, registry)),
          ...span('edit: views follow', () => elevationFollowOps(doc, next, changed)),
        ]
      : []
  const followed = follow.length > 0 ? applyOps(next, follow) : next
  // What views hold, kept over what it measures once their lines are where they go.
  const moved = [...changed, ...follow.flatMap((op) => (op.op === 'update_node' ? [op.id] : []))]
  const held = moved.length > 0 ? viewContentFollowOps(doc, followed, moved) : []
  const kept = held.length > 0 ? applyOps(followed, held) : followed
  // The dimensions on points of what moved, last, once everything that follows has.
  const measured = span('edit: dimensions follow', () => dimensionFollowOps(doc, kept, [...moved, ...held.flatMap((op) => (op.op === 'update_node' ? [op.id] : []))], registry))
  const dimensioned = measured.length > 0 ? applyOps(kept, measured) : kept
  // The tags of the objects that moved, as far as they did: a door's goes with it along its wall.
  const tagged = moved.length > 0 ? span('edit: tags follow', () => tagFollowOps(doc, dimensioned, moved, registry)) : []
  const all = [...follow, ...held, ...measured, ...tagged]
  return all.length > 0 ? { doc: tagged.length > 0 ? applyOps(dimensioned, tagged) : dimensioned, ops: [...ops, ...all] } : { doc: next, ops }
}

/**
 * What a view holds (its dimensions, its notes) is measured along its line from its start: when
 * that start moves along the line, alone (its end dragged, the face it looks at grown or shortened
 * at that end), what it holds goes back as far, so that it stays over what it was over; a line moved
 * whole, both ends alike, moves nothing in it. What the edit changed itself is left as it set it.
 */
export function viewContentFollowOps(before: Document, after: Document, changed: Iterable<string>): Op[] {
  const ids = new Set(changed)
  const ops: Op[] = []
  for (const id of ids) {
    const [was, now] = [before.nodes[id], after.nodes[id]]
    if (was?.type !== 'elevation' || now?.type !== 'elevation') continue
    const da = sub(now.a, was.a)
    const db = sub(now.b, was.b)
    if (Math.hypot(da.x, da.y) < 1e-9 || Math.hypot(da.x - db.x, da.y - db.y) < 1e-9 || dist(was.a, was.b) < 1e-6) continue
    const shift = dot(da, norm(sub(was.b, was.a)))
    if (Math.abs(shift) < 1e-9) continue
    for (const child of childrenOf(before, id)) {
      if (ids.has(child.id) || after.nodes[child.id] !== child) continue
      ops.push(...moveOps(before, child, { x: -shift, y: 0 }))
    }
  }
  return ops
}
