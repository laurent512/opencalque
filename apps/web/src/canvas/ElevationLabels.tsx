import { useLayoutEffect, useMemo, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Lock } from 'lucide-react'
import { boundsOf, childrenOf, coveredInScene, span, dist, isLocked, isVisible, keptViewPatch, leavesOf, moveOps, moveViewEnd, movePlanViewHandle, nodePrimitives, planViewHandles, planViewScale, rootOf, viewPlacement, viewScale, type Bounds, type Document, type NodeOf, type Op, type Vec2 } from '@opencalque/core'
import { registry } from '../extensions'
import { t } from '../i18n'
import { commit, preview, select, useStore } from '../store'
import { labelOf } from '../ui'
import { sceneOf } from '../scenes'
import { comeOutOfView, editComponent, goIntoView, intoView } from '../navigation'
import { draggedOps, dragDistance, dropOnMosaics, holderSelected, letDropGo, mosaicOf, mosaicOpen, worldAtClient } from '../actions/mosaic'
import { carried, carriedBase, carryOver, dropOnRow, endCarry, overRow, startCarry } from '../pageCarry'

/*
 * The elevations and sections of the page, each with a label as a 3D view has (ARCHITECTURE §10,
 * "Views: one way to work in them"): its name above it, which selects it (locked too), moves it when
 * dragged and opens its menu; and, while it is selected, a grip at each corner, which draws it larger
 * or smaller (`scale`), the corner across staying where it is. Outside, a view is selected, moved and
 * sized, as a picture is. Gone into (a double-click), it is worked in: what it shows of the plan is
 * picked and dragged there, and a grip in the middle of its left and right sides shows more or less
 * of what it looks at, its line made longer or shorter at that end, on the plan too (`viewEndOps`),
 * what it still shows staying where it is drawn.
 */

/** A view drawn on its page with a name over it: an elevation, a section, a plan view. */
type Labelled = NodeOf<'elevation'> | NodeOf<'planview'>

/** The box of what each view of a page draws (not its line, nor a plan view's area), kept with each state of the drawing. */
const drawnBoxes = new WeakMap<Document['nodes'], Map<string, { node: Labelled; box: Bounds }[]>>()
export function viewBoxes(doc: Document, pageId: string): { node: Labelled; box: Bounds }[] {
  let byPage = drawnBoxes.get(doc.nodes)
  if (!byPage) drawnBoxes.set(doc.nodes, (byPage = new Map()))
  let boxes = byPage.get(pageId)
  if (!boxes) {
    const ctx = { doc, registry, depth: 0 }
    boxes = leavesOf(doc, pageId).flatMap((node): { node: Labelled; box: Bounds }[] => {
      if (node.type === 'planview') {
        if (!isVisible(doc, node)) return []
        // Its frame, though what it shows may not fill it.
        const s = planViewScale(node)
        return [{ node, box: { minX: node.x, minY: node.y, maxX: node.x + node.area.width * s, maxY: node.y + node.area.height * s } }]
      }
      if (node.type !== 'elevation' || !isVisible(doc, node)) return []
      const box = boundsOf(nodePrimitives(node, ctx).filter((p) => !p.screen && !p.aside))
      return box ? [{ node, box }] : []
    })
    byPage.set(pageId, boxes)
  }
  return boxes
}

/** The view a dimension from `a` to `b` is drawn on, both its ends within what the view draws: it belongs to it. */
export function viewUnder(doc: Document, pageId: string, a: Vec2, b: Vec2): NodeOf<'elevation'> | null {
  const inside = (box: Bounds, p: Vec2) => p.x >= box.minX - 1 && p.x <= box.maxX + 1 && p.y >= box.minY - 1 && p.y <= box.maxY + 1
  const found = viewBoxes(doc, pageId).find(({ node, box }) => node.type === 'elevation' && inside(box, a) && inside(box, b))?.node
  return found?.type === 'elevation' ? found : null
}

type Corner = 'nw' | 'ne' | 'se' | 'sw'
const CORNERS: Corner[] = ['nw', 'ne', 'se', 'sw']
/** The least and most a view is drawn, as a share of the plan. */
const [SMALLEST, LARGEST] = [0.05, 20]

export function ElevationLabels() {
  const doc = useStore((s) => s.doc)
  const scope = useStore((s) => s.scope)
  const view = useStore((s) => s.view)
  const viewport = useStore((s) => s.viewport)
  const selection = useStore((s) => s.selection)
  const drawing = useStore((s) => s.tool !== 'select')
  // A 3D view or a plan view gone into: the rest, these labels among it, faded around it.
  const faded = useStore((s) => s.openView !== null || s.openPlan !== null)
  const openPlan = useStore((s) => s.openPlan)
  // Each view of the page and the box of what it draws (not of its line on the plan), worked out once for each state of the drawing.
  const views = useMemo(() => {
    const page = rootOf(doc, scope)
    // Inside a view, what is shown is in its coordinates, not the page's.
    return page && page.type !== 'component' && doc.nodes[scope]?.type !== 'elevation' ? span('view labels: boxes', () => viewBoxes(doc, page.id)) : []
  }, [doc, scope])
  // What is stacked over a view where its name is hides its name, as it hides its drawing.
  const scene = useMemo(() => (views.length > 0 ? sceneOf(doc, rootOf(doc, scope)!.id) : []), [doc, scope, views])
  const covered = useMemo(() => new Set(views.filter(({ node, box }) => coveredInScene(scene, node.id, nameBox(box, view.zoom))).map(({ node }) => node.id)), [scene, views, view.zoom])
  const inside = doc.nodes[scope]
  if (inside?.type === 'elevation') return <Inside node={inside} />
  const through = openPlan ? doc.nodes[openPlan.id] : undefined
  return (
    <>
      {through?.type === 'planview' && <PlanInside node={through} />}
      {views.map(({ node, box }) => {
        const at = { left: box.minX * view.zoom + view.x, top: box.minY * view.zoom + view.y, width: (box.maxX - box.minX) * view.zoom, height: (box.maxY - box.minY) * view.zoom }
        if (at.left > viewport.width || at.top > viewport.height || at.left + at.width < 0 || at.top + at.height < 0) return null
        const taken = takenWith(doc, scope, node.id, selection)
        return <Label key={node.id} node={node} taken={taken} box={box} at={at} active={selection.includes(taken)} covered={covered.has(node.id)} passive={drawing} faded={faded} />
      })}
    </>
  )
}

/**
 * What a press on a view's name takes, as a click on the drawing does: the group it is in (the
 * views of a room, the four sides), its outermost below what is being edited; the view itself when
 * it is in none.
 */
function takenWith(doc: Document, scope: string, id: string, selection: string[]): string {
  let taken = id
  for (let parent = doc.nodes[id]?.parent; parent && parent !== scope && (doc.nodes[parent]?.type === 'group' || doc.nodes[parent]?.type === 'mosaic'); parent = doc.nodes[parent]?.parent) {
    // A mosaic open (it, or something of it, selected) gives the view itself (`pressTakes`).
    if (doc.nodes[parent]?.type === 'mosaic' && mosaicOpen(doc, selection, parent)) break
    taken = parent
  }
  return taken
}

/** How high and how wide, at most, a view's name is, in pixels, at the top left corner of what it draws. */
const NAME_ROOM = { width: 160, height: 24 }

/** Where a view's name is on the drawing, at `zoom`, for a view drawn in `box`: what covers it there hides it. */
export function nameBox(box: Bounds, zoom: number): Bounds {
  return { minX: box.minX, maxX: Math.min(box.maxX, box.minX + NAME_ROOM.width / zoom), minY: box.minY - NAME_ROOM.height / zoom, maxY: box.minY + NAME_ROOM.height / zoom }
}

function Label(props: { node: Labelled; taken: string; box: Bounds; at: { left: number; top: number; width: number; height: number }; active: boolean; covered: boolean; passive: boolean; faded: boolean }) {
  const { node, taken, box, at, active } = props
  const locked = useStore((s) => isLocked(s.doc, s.doc.nodes[node.id] ?? node))
  // In a mosaic, its cell sets how large it is drawn: no corners to size it.
  const laidOut = useStore((s) => mosaicOf(s.doc, node.id) !== null)

  /** Follows a drag from a press, in millimetres of the drawing, as one step of undo. */
  const drag = (e: ReactPointerEvent<HTMLElement>, patch: (dx: number, dy: number, shift: boolean) => Record<string, unknown>) =>
    dragOps(e, (dx, dy, shift) => [{ op: 'update_node', id: node.id, patch: patch(dx, dy, shift) }])
  /**
   * The same, with where the pointer is on the drawing (`at`), and what a click does that moves
   * nothing (`clicked`). With `carrying`, what is moved can be taken to another page over its row
   * in the Pages panel (`pageCarry.ts`): `ops` then works from `carriedBase`. Heard on the window,
   * since the name may be drawn anew on the page it is carried to.
   */
  const dragOps = (e: ReactPointerEvent<HTMLElement>, ops: (dx: number, dy: number, shift: boolean, at: Vec2) => Op[], clicked?: () => void, carrying?: string[]) => {
    const start = { x: e.clientX, y: e.clientY }
    const gone = dragDistance(e.clientX, e.clientY)
    e.currentTarget.setPointerCapture(e.pointerId)
    let moved: PointerEvent | null = null
    const move = (event: PointerEvent) => {
      if (!moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 3) return
      if (!moved && carrying) startCarry(carrying, () => moved && move(moved))
      moved = event
      carryOver(event.clientX, event.clientY)
      if (overRow()) return
      const d = gone(event.clientX, event.clientY)
      preview(carried(ops(d.x, d.y, event.shiftKey, worldAtClient(event.clientX, event.clientY))))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      // Let go on a page's row, it goes to that page; over a mosaic or off one, it goes in it or leaves it only now (`dropOnMosaics`).
      if (carrying && dropOnRow(preview)) letDropGo()
      else dropOnMosaics()
      commit()
      endCarry()
      if (!moved) clicked?.()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  // Its name: a press selects it; dragged, it moves where it is drawn (its line stays on the plan).
  // Selected with other things, it takes them all along, as a drag of anything selected does.
  const pressName = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    // A press on another view lets go of the 3D view gone into, as a press on the plan does.
    if (useStore.getState().openView) useStore.setState({ openView: null })
    // Its mosaic selected, a press drags the mosaic, and a click picks the view in it, as on the drawing.
    const inHolder = holderSelected(node.id)
    if (!active && !inHolder) select([taken])
    if (locked) return
    const { doc, selection } = useStore.getState()
    // Its group, its mosaic, or several things selected with it: they move together, as on the drawing.
    const moving = inHolder ? selection : active ? selection : [taken]
    const nodes = moving.flatMap((id) => (doc.nodes[id] && !isLocked(doc, doc.nodes[id]) ? [doc.nodes[id]] : []))
    // Over a mosaic, it goes in it; out of the one it is in, it leaves it (`draggedOps`).
    dragOps(
      e,
      (dx, dy, _shift, at) => draggedOps(carriedBase(doc), nodes, at, { x: Math.round(dx), y: Math.round(dy) }),
      inHolder ? () => select([node.id]) : undefined,
      nodes.map((n) => n.id),
    )
  }

  // Double-clicked, as on the drawing: into the group it is in (the views of a room), the view
  // selected there; a view in no group, into the view, to work in it.
  const enter = () => {
    if (taken !== node.id && node.parent) {
      editComponent(node.parent)
      select([node.id])
    } else goIntoView(node.id)
  }

  // A corner: drawn larger or smaller, the corner across staying where it is.
  const pressCorner = (corner: Corner) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const s = viewScale(node)
    const anchor = { x: corner.includes('w') ? box.maxX : box.minX, y: corner.includes('n') ? box.maxY : box.minY }
    const [width, height] = [box.maxX - box.minX, box.maxY - box.minY]
    drag(e, (dx, dy) => {
      const grown = Math.max((width + (corner.includes('e') ? dx : -dx)) / width, (height + (corner.includes('s') ? dy : -dy)) / height)
      const next = Math.round(Math.min(LARGEST, Math.max(SMALLEST, s * grown)) * 100) / 100
      const k = next / s
      return { scale: Math.abs(next - 1) < 1e-9 ? null : next, x: Math.round(anchor.x + (node.x - anchor.x) * k), y: Math.round(anchor.y + (node.y - anchor.y) * k) }
    })
  }

  // A right-click on its name opens its menu, as on what it draws.
  const openMenu = (e: ReactMouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!active) select([taken])
    useStore.setState({ contextMenu: { x: e.clientX, y: e.clientY }, menuPoint: null })
  }

  return (
    <div className={`view-label${active ? ' active' : ''}${props.covered && !active ? ' covered' : ''}${locked ? ' locked' : ''}${props.passive ? ' passive' : ''}${props.faded ? ' faded' : ''}`} style={at}>
      <div className="view-frame-name" title={locked ? t('Locked: click to select the view; unlock it in Properties to move it') : t('Click to select the view, drag to move it on the plan')} onPointerDown={pressName} onDoubleClick={enter} onContextMenu={openMenu}>
        {locked && <Lock size={10} aria-hidden />}
        {labelOf(useStore.getState().doc, node)}
      </div>
      {active &&
        !locked &&
        !laidOut &&
        CORNERS.map((corner) => <div key={corner} className={`view-frame-grip ${corner}`} title={t('Drag to make it larger or smaller')} onPointerDown={pressCorner(corner)} />)}
    </div>
  )
}

/**
 * The operations that move an end of a view's line to `p` (`moveViewEnd`), the view showing more or
 * less of what it looks at there: what it still shows stays where it is drawn (`keptViewPatch`), and
 * so does what it holds (its dimensions, its notes), which is placed from the start of its line and
 * would otherwise slide along as that start moves.
 */
export function viewEndOps(doc: Document, view: NodeOf<'elevation'>, end: 'a' | 'b', p: Vec2): Op[] {
  const patch = moveViewEnd(view, end, p)
  if (!patch.a && !patch.b) return []
  const ops: Op[] = [{ op: 'update_node', id: view.id, patch: keptViewPatch(view, patch) }]
  const a = patch.a as Vec2 | undefined
  const length = dist(view.a, view.b)
  if (!a || length < 1e-6) return ops
  const shift = ((a.x - view.a.x) * (view.b.x - view.a.x) + (a.y - view.a.y) * (view.b.y - view.a.y)) / length
  if (Math.abs(shift) < 1e-9) return ops
  return [...ops, ...childrenOf(doc, view.id).flatMap((child) => moveOps(doc, child, { x: -shift, y: 0 }))]
}

/**
 * Inside a view gone into: a grip in the middle of its left side and one of its right, which show
 * more or less of what it looks at (`viewEndOps`), and the drawing kept where it is on screen while
 * where the view is drawn on its page changes (its start moved, its wall followed, an undo): the
 * canvas is in the view's coordinates, which start at its line's start.
 */
function Inside(props: { node: NodeOf<'elevation'> }) {
  const { node } = props
  const doc = useStore((s) => s.doc)
  const view = useStore((s) => s.view)
  const selecting = useStore((s) => s.tool === 'select')
  const locked = isLocked(doc, node)
  const placed = useRef<{ id: string; x: number; y: number; scale: number } | null>(null)
  useLayoutEffect(() => {
    const now = viewPlacement(node)
    const was = placed.current
    placed.current = { id: node.id, ...now }
    if (!was || was.id !== node.id || (was.x === now.x && was.y === now.y && was.scale === now.scale)) return
    useStore.setState({ view: intoView(intoView(useStore.getState().view, was, -1), now, 1) })
  }, [node])
  // Its box in its own coordinates: from the start of its line to its end, as high as what it draws.
  const box = useMemo(() => {
    const page = rootOf(doc, node.parent)
    const drawn = page ? viewBoxes(doc, page.id).find((one) => one.node.id === node.id)?.box : undefined
    if (!drawn) return null
    const { x, y, scale } = viewPlacement(node)
    return { minX: 0, maxX: dist(node.a, node.b), minY: (drawn.minY - y) / scale, maxY: (drawn.maxY - y) / scale }
  }, [doc, node])
  if (!box) return null
  const at = { left: box.minX * view.zoom + view.x, top: box.minY * view.zoom + view.y, width: (box.maxX - box.minX) * view.zoom, height: (box.maxY - box.minY) * view.zoom }

  // Its left or right side: it shows more or less, its line longer or shorter at that end.
  const pressSide = (side: 'w' | 'e') => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const before = useStore.getState().doc
    const start = before.nodes[node.id]
    const length = start?.type === 'elevation' ? dist(start.a, start.b) : 0
    if (start?.type !== 'elevation' || length < 1e-6) return
    const d = { x: (start.b.x - start.a.x) / length, y: (start.b.y - start.a.y) / length }
    const end = side === 'e' ? start.b : start.a
    const gone = dragDistance(e.clientX, e.clientY)
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const move = (event: PointerEvent) => {
      // In the view's coordinates a pixel is as many millimetres of the plan at any scale of the view.
      const along = gone(event.clientX, event.clientY).x
      preview(viewEndOps(before, start, side === 'e' ? 'b' : 'a', { x: end.x + d.x * along, y: end.y + d.y * along }))
    }
    const up = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', up)
      commit()
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
  }

  return (
    <div className="view-inside" style={at}>
      <div className="view-frame-name">{labelOf(doc, node)}</div>
      {!locked && selecting && (['w', 'e'] as const).map((side) => <div key={side} className={`view-frame-grip ${side}`} title={t('Drag to show more or less of what it looks at, its line longer or shorter')} onPointerDown={pressSide(side)} />)}
    </div>
  )
}

/**
 * Inside a plan view gone into (ARCHITECTURE §10, "Views: one way to work in them"): the plan it
 * looks at is shown and edited, the rest of it veiled; its area outlined, its name at the top left,
 * which comes back out when clicked, and a grip in the middle of each side, which shows more or less
 * of the plan, what it still shows staying where the view draws it.
 */
function PlanInside(props: { node: NodeOf<'planview'> }) {
  const { node } = props
  const view = useStore((s) => s.view)
  const viewport = useStore((s) => s.viewport)
  const selecting = useStore((s) => s.tool === 'select')
  const locked = useStore((s) => isLocked(s.doc, node))
  const { x, y, width, height } = node.area
  const at = { left: x * view.zoom + view.x, top: y * view.zoom + view.y, width: width * view.zoom, height: height * view.zoom }

  // A side: its area larger or smaller there, the view moved by as much where it is drawn when its
  // left or top side moves, so that what it still shows stays where it was on the sheet.
  const pressSide = (side: 'n' | 'e' | 's' | 'w') => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const before = useStore.getState().doc
    const start = before.nodes[node.id]
    if (start?.type !== 'planview') return
    const index = { n: 4, e: 5, s: 6, w: 7 }[side]
    const handle = planViewHandles(start)[index]
    const gone = dragDistance(e.clientX, e.clientY)
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const move = (event: PointerEvent) => {
      const d = gone(event.clientX, event.clientY)
      const to = { x: handle.x + Math.round(d.x), y: handle.y + Math.round(d.y) }
      preview([{ op: 'update_node', id: start.id, patch: movePlanViewHandle(start, index, to) }])
    }
    const up = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', up)
      commit()
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
  }

  // The veil over the rest: the whole of the canvas but the area, which shows through.
  const veil = `M0 0H${viewport.width}V${viewport.height}H0Z M${at.left} ${at.top}V${at.top + at.height}H${at.left + at.width}V${at.top}Z`
  return (
    <>
      <svg className="plan-veil" width={viewport.width} height={viewport.height} aria-hidden>
        <path d={veil} fillRule="evenodd" />
      </svg>
      <div className="view-inside plan-inside" style={at}>
        <div className="view-frame-name" title={t('Click to come out of the view')} onPointerDown={(e) => (e.stopPropagation(), comeOutOfView())}>
          {labelOf(useStore.getState().doc, node)}
        </div>
        {!locked && selecting && (['n', 'e', 's', 'w'] as const).map((side) => <div key={side} className={`view-frame-grip ${side}`} title={t('Drag to show more or less of the plan')} onPointerDown={pressSide(side)} />)}
      </div>
    </>
  )
}
