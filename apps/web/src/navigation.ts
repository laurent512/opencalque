import { applyTransform, buildScene, elevationItemAt, hitTest, isLocked, pageOf, planLookedAt, planViewTransform, rootOf, sceneBounds, viewInside, viewPlacement, type Document, type NodeOf, type Transform, type Vec2 } from '@opencalque/core'
import { registry } from './extensions'
import { ahead, scopePath, type ScopePath, type ScopeStep } from './scopePath'
import { selectInView, useStore, type View } from './store'
import { planFor, showable } from './plans'
import { zoomToFit } from './actions/view'

/*
 * Where in the drawing the user is: the page shown, the group or component gone into (`scope`), the
 * placements it was reached through (`through`) and the places left on the way out (`trail`), which
 * the breadcrumb shows. Code that sets `scope` goes through these functions so that those rules hold.
 */

type Place = Pick<ReturnType<typeof useStore.getState>, 'doc' | 'page' | 'scope' | 'through' | 'trail'>

const get = useStore.getState
const set = useStore.setState

/**
 * Shows a page or a level of one (a page with levels, the level last shown on it); showing the page
 * already shown, from inside something, is leaving it for the page. Another page comes back where it
 * was looked at when it was left (`views`), or, never seen yet, with all it holds in view; the levels
 * of one page share where they are looked at, being drawn over one another. With `keepView`, the
 * screen stays on the same place of the drawing: for what was just sent or copied there at the same place.
 */
export function showPage(to: string, { keepView = false }: { keepView?: boolean } = {}): void {
  const { doc, scope, page, through, trail, openPlan, view, views } = get()
  // A page that has levels is a folder of them: its lowest is shown.
  const id = planFor(doc, to)
  const left = id === page && scope !== page ? (trailFrom(doc, page, scope, through, trail) ?? { scope, through }) : null
  set({ page: id, scope: id, through: [], trail: left, selection: [], openView: null, openPlan: null })
  const from = pageOf(doc, page)?.id ?? page
  const into = pageOf(doc, id)?.id ?? id
  if (from === into) return
  // Where the page left was looked at, in its own coordinates: not from inside a component reached
  // through a placement, an elevation, or a plan view gone into, whose coordinates are their own,
  // unless leaving a component opened from a list has just brought back the view of the page.
  const restored = get().view !== view
  const inPlan = rootOf(doc, scope)?.id === page && doc.nodes[scope]?.type !== 'elevation' && !openPlan
  const kept = inPlan || restored ? { ...views, [from]: get().view } : views
  const back = keepView ? null : views[into]
  set(back ? { views: kept, view: back } : { views: kept })
  if (!back && !keepView) zoomToFit()
}

/** The way to the scope, and the places ahead of it on the trail (`ahead`): none when that way does not lead into it. */
export function trailAhead(s: Place = get()): { path: ScopePath; trail: ScopePath | null; steps: ScopeStep[] } {
  const path = scopePath(s.doc, s.page, s.scope, s.through)
  if (!s.trail) return { path, trail: null, steps: [] }
  const trail = scopePath(s.doc, s.page, s.trail.scope, s.trail.through)
  return { path, trail, steps: ahead(path, trail) }
}

/** `trail`, while the way to `scope` leads into it. */
function trailFrom(doc: Document, page: string, scope: string, through: string[] | null, trail: Place['trail']): Place['trail'] {
  return trail && trailAhead({ doc, page, scope, through, trail }).steps.length > 0 ? trail : null
}

/**
 * Goes inside a component or group to edit what it contains, or with null comes back out one step
 * (`scopePath`): from a group to whatever holds it, from a component to where its placement is,
 * leaving what was gone into selected; a component opened from the library goes back to the page.
 * Given the instance it was reached by, a component stays where and as large as that instance drew
 * it, and comes back out the same way: only the rest of the drawing goes away. Going into anything
 * that is not on the trail forgets it.
 */
export function editComponent(id: string | null, instance?: NodeOf<'instance'>): void {
  const { doc, scope, page, view, through, trail } = get()
  if (id !== null) {
    const enter = (to: { scope: string; through: string[] | null; view?: View }) => set({ ...to, selection: [], openView: null, openPlan: null, trail: trailFrom(doc, page, to.scope, to.through, trail) })
    // A view (an elevation, a section) is gone into in its own coordinates, where it is drawn and as large.
    const target = doc.nodes[id]
    if (target?.type === 'elevation') return enter({ scope: id, through, view: intoView(view, viewPlacement(target), 1) })
    if (target?.type !== 'component') return enter({ scope: id, through })
    const chain = rootOf(doc, scope)?.type !== 'component' ? [] : through
    if (!instance || !chain) return enter({ scope: id, through: null })
    return enter({ scope: id, through: [...chain, instance.id], view: carried(view, doc, id, [instance], 1) })
  }
  const { steps } = scopePath(doc, page, scope, through)
  if (steps.length > 1) return leaveTo(steps[steps.length - 2].id)
  set({ scope: page, through: [], trail: null, selection: [], openView: null, openPlan: null })
}

/**
 * Comes back out to a place on the way to what is being edited (`scopePath`), with what leads on
 * from there selected: the group gone into, or the placement of the component. Coming out of
 * components goes back through their placements, so the drawing stays where it was on screen.
 * Where it came out of becomes the trail, unless it was already on the way into a deeper one.
 */
export function leaveTo(id: string): void {
  const { doc, scope, page, view, through, trail } = get()
  const path = scopePath(doc, page, scope, through)
  const at = path.steps.findIndex((step) => step.id === id)
  if (at < 0 || at === path.steps.length - 1) return
  const { depth } = path.steps[at]
  const next = path.steps[at + 1]
  const left = (path.through ?? []).slice(depth).map((ref) => doc.nodes[ref] as NodeOf<'instance'>)
  // Out of a view, back from its coordinates, the drawing where it was on screen.
  const outOf = path.steps.slice(at + 1).flatMap((step) => (doc.nodes[step.id]?.type === 'elevation' ? [doc.nodes[step.id] as NodeOf<'elevation'>] : []))
  const back = outOf.reduceRight((v, node) => intoView(v, viewPlacement(node), -1), view)
  set({
    scope: id,
    openView: null, openPlan: null,
    through: path.through && path.through.slice(0, depth),
    trail: trailFrom(doc, page, scope, through, trail) ?? { scope, through },
    selection: [next.depth === depth ? next.id : left[0].id],
    ...(left.length > 0 ? { view: carried(back, doc, rootOf(doc, scope)!.id, left, -1) } : outOf.length > 0 ? { view: back } : {}),
  })
}

/**
 * Goes back into a place on the trail, ahead of the scope, by the placements it was left through,
 * so the drawing is where it was on screen; what leads on from there is selected, as when leaving.
 */
export function returnTo(id: string): void {
  const { doc, view } = get()
  const { path, trail, steps } = trailAhead()
  const at = steps.findIndex((step) => step.id === id)
  if (!trail || at < 0) return
  const { depth } = steps[at]
  const next = steps[at + 1]
  const into = (trail.through ?? []).slice(path.steps[path.steps.length - 1].depth, depth).map((ref) => doc.nodes[ref] as NodeOf<'instance'>)
  // Back into a view, into its coordinates.
  const views = steps.slice(0, at + 1).flatMap((step) => (doc.nodes[step.id]?.type === 'elevation' ? [doc.nodes[step.id] as NodeOf<'elevation'>] : []))
  const there = views.reduce((v, node) => intoView(v, viewPlacement(node), 1), view)
  set({
    scope: id,
    openView: null, openPlan: null,
    through: trail.through && trail.through.slice(0, depth),
    selection: next ? [next.depth === depth ? next.id : trail.through![depth]] : [],
    ...(into.length > 0 ? { view: carried(there, doc, rootOf(doc, id)!.id, into, 1) } : views.length > 0 ? { view: there } : {}),
  })
}

/**
 * Goes into a view, to work in it (ARCHITECTURE §10, "Views: one way to work in them"): an
 * elevation or a section as into a group, in its own coordinates (`editComponent`), with `picked`
 * selected there; a 3D view in its place on the plan (`openView`), its viewpoint selected, where a
 * click then picks what it shows and a drag looks around. Outside, a view is only selected, moved
 * and sized.
 */
export function goIntoView(id: string, picked?: string): void {
  const node = get().doc.nodes[id]
  if (node?.type === 'elevation') {
    editComponent(id)
    if (picked) selectInView([picked], id)
  } else if (node?.type === 'camera') set({ openView: id, selection: [picked ?? id], corner: null, viewPart: null })
  else if (node?.type === 'planview') {
    // Into the plan it looks at, where and as large as the view draws it on screen: the plan itself
    // is edited there, framed on its area.
    const { doc, page, scope, through, view } = get()
    const looked = planLookedAt(doc, node)
    if (!looked) return
    const plan = looked
    set({ page: plan, scope: plan, through: [], trail: null, selection: picked ? [picked] : [], openView: null, corner: null, viewPart: null, view: intoView(view, planViewTransform(node), 1), openPlan: { id, back: { page, scope, through } } })
  }
}

/**
 * Goes into the elevation, section or plan view `view` drawn on the plan, what it shows at `p` (on
 * the plan, where the view draws it) selected there: by a double-click on it, or a click once it is
 * selected alone. A locked view is gone into with nothing picked.
 */
export function goIntoViewAt(view: NodeOf<'elevation'> | NodeOf<'planview'>, p: Vec2): void {
  const { doc, view: screen } = get()
  if (view.type === 'elevation') {
    const { x, y, scale } = viewPlacement(view)
    const inner = { x: (p.x - x) / scale, y: (p.y - y) / scale }
    const picked = isLocked(doc, view) ? null : elevationItemAt(viewInside(view), doc, registry, inner, 3 / (screen.zoom * scale))
    goIntoView(view.id, picked && !isLocked(doc, picked.node) ? picked.node.id : undefined)
    return
  }
  // Onto the plan it shows, framed on its area.
  const plan = planLookedAt(doc, view)
  const { x, y, scale } = planViewTransform(view)
  const inner = { x: (p.x - x) / scale, y: (p.y - y) / scale }
  const picked = plan && !isLocked(doc, view) ? hitTest(buildScene(doc, plan, registry), inner, 5 / (screen.zoom * scale)) : null
  goIntoView(view.id, picked && picked.node.type !== 'planview' ? picked.id : undefined)
}

/**
 * Comes out of the view gone into: a 3D view, leaving its viewpoint selected, as coming out of a
 * group leaves it selected; a plan view, back to where it was gone into from, the view drawn where
 * its area was on screen.
 */
export function comeOutOfView(select = true): void {
  const { openView, openPlan, doc, view } = get()
  if (openPlan) {
    const node = doc.nodes[openPlan.id]
    const back = node?.type === 'planview' ? intoView(view, planViewTransform(node), -1) : view
    const there = showable(doc, openPlan.back.page) && doc.nodes[openPlan.back.scope] ? openPlan.back : { page: get().page, scope: get().page, through: [] }
    set({ ...there, view: back, trail: null, openView: null, openPlan: null, selection: node && select ? [openPlan.id] : [], corner: null, viewPart: null })
    return
  }
  if (openView === null) return
  set(select && get().doc.nodes[openView] ? { openView: null, openPlan: null, selection: [openView], corner: null, viewPart: null } : { openView: null, openPlan: null })
}

/** Lets go of the places left: the breadcrumb no longer offers to go back into them. */
export function forgetTrail(): void {
  set({ trail: null })
}

/**
 * The view that shows a component's contents where `instances` (outermost first) draw them, going
 * in (1), or the other way, coming out (-1). The middle of the contents is what stays put, which
 * for an instance that is not turned is every point of it.
 */
/**
 * The view that shows a view's contents (an elevation's dimensions and notes, in its own coordinates)
 * where it draws them, going in (1), or the other way, coming out (-1): its placement is a move and
 * a size, with no turn, so every point stays put on screen.
 */
export function intoView(view: View, placing: { x: number; y: number; scale: number }, way: 1 | -1): View {
  if (way === 1) return { zoom: view.zoom * placing.scale, x: view.x + placing.x * view.zoom, y: view.y + placing.y * view.zoom }
  const zoom = view.zoom / placing.scale
  return { zoom, x: view.x - placing.x * zoom, y: view.y - placing.y * zoom }
}

function carried(view: View, doc: Document, component: string, instances: Transform[], way: 1 | -1): View {
  const box = sceneBounds(buildScene(doc, component, registry))
  const inner = box ? { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 } : { x: 0, y: 0 }
  const outer = instances.reduceRight((p, t) => applyTransform(p, t), inner)
  const scale = instances.reduce((k, t) => k * (t.scale ?? 1), 1)
  const [from, to, zoom] = way === 1 ? [outer, inner, view.zoom * scale] : [inner, outer, view.zoom / scale]
  const at = { x: from.x * view.zoom + view.x, y: from.y * view.zoom + view.y }
  return { zoom, x: at.x - to.x * zoom, y: at.y - to.y * zoom }
}
