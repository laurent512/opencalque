import { useEffect, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { arcOf, buildScene, hitTest, leavesOf, pointInPolygon, WALL_FILL, type Vec2, type Document, type Node, type Op, type SceneItem, madeLikeWall } from '@opencalque/core'
import { registry } from './extensions'
import { FillSwatch } from './FillChoice'
import { t } from './i18n'
import { materialChoices, materialInOps, materialLook, unfilledPatch } from './materials'
import { cancel, commit, preview, useStore } from './store'
import { toWorld } from './view'

/*
 * A material dragged from the Materials panel onto the plan. While it is dragged, what is under the
 * pointer is shown made of it: a wall, a slab or the floor of a room takes it as its material, any other
 * closed shape its look (its fill and its pattern), inside groups as well as out; dropped on
 * something selected, the whole selection takes it, what its groups hold included. Let go there, it is done in one step to undo; let go anywhere else, or
 * Escape, and nothing has changed. A press that does not move is a click, which shows the
 * material's settings as before.
 */

/** How far the pointer moves, in pixels, before a press on a row is a drag. */
const DRAG_FROM = 4

interface Carried {
  material: string
  name: string
  x: number
  y: number
  /** What it is shown on now. */
  on: string[]
}

const useCarried = create<{ carried: Carried | null }>(() => ({ carried: null }))

/** Whether a click is the end of a drag, which shows nothing more. */
let dragged = false
export const endOfDrag = (): boolean => {
  const was = dragged
  dragged = false
  return was
}

/** What can take a material: walls, columns, slabs and floors as their material, closed shapes as their look; not a floor opening, which is no floor. */
function takes(node: Node | undefined): boolean {
  if (!node || (node.type === 'slab' && node.hole)) return false
  if (madeLikeWall(node, registry) || node.type === 'room' || node.type === 'slab' || node.type === 'rect') return true
  if (node.type === 'ellipse') return !arcOf(node)
  if (node.type === 'polyline') return !!node.closed
  return false
}

/** The operations that make `ids` of a material: a wall or a floor of it, a shape of its look. */
export function materialDropOps(doc: Document, material: string, ids: string[]): Op[] {
  const look = materialLook(doc, material)
  if (!look) return []
  const ops: Op[] = [...materialInOps(doc, material)]
  for (const id of ids) {
    const node = doc.nodes[id]
    if (!takes(node)) continue
    if (madeLikeWall(node, registry) || node.type === 'room') {
      ops.push({ op: 'update_node', id, patch: { material, ...unfilledPatch(node) } })
      continue
    }
    if (node.type === 'slab') {
      ops.push({ op: 'update_node', id, patch: { material } })
      continue
    }
    const { pattern: _, ...style } = node.style ?? {}
    ops.push({ op: 'update_node', id, patch: { style: { ...style, fill: look.fill ?? '#ffffff', ...(look.pattern ? { pattern: look.pattern } : {}) } } })
  }
  return ops.length > materialInOps(doc, material).length ? ops : []
}

/**
 * The room whose floor the point is on, the topmost of those, inside groups too: floors are left out
 * of what the pointer finds (`hitTest`), so that a click on one picks what lies on it.
 */
export function floorAt(scene: SceneItem[], p: Vec2, doc: Document, groupScenes: Map<string, SceneItem[]>): SceneItem | null {
  for (let i = scene.length - 1; i >= 0; i--) {
    const item = scene[i]
    const node = doc.nodes[item.id]
    if (item.locked || !node) continue
    if (node.type === 'group') {
      let inner = groupScenes.get(item.id)
      if (!inner) groupScenes.set(item.id, (inner = buildScene(doc, item.id, registry)))
      const found = floorAt(inner, p, doc, groupScenes)
      if (found) return found
    }
    if (node.type === 'room' && item.prims.some((prim) => prim.kind === 'path' && prim.backdrop === 'floor' && prim.closed && pointInPolygon(p, prim.points))) return item
  }
  return null
}

/**
 * The slab the point is inside, the topmost of those, inside groups too: a slab is drawn as its
 * outline alone, so the pointer finds it (`hitTest`) only on that line, not over its inside.
 */
export function slabAt(scene: SceneItem[], p: Vec2, doc: Document, groupScenes: Map<string, SceneItem[]>): SceneItem | null {
  for (let i = scene.length - 1; i >= 0; i--) {
    const item = scene[i]
    const node = doc.nodes[item.id]
    if (item.locked || !node) continue
    if (node.type === 'group') {
      let inner = groupScenes.get(item.id)
      if (!inner) groupScenes.set(item.id, (inner = buildScene(doc, item.id, registry)))
      const found = slabAt(inner, p, doc, groupScenes)
      if (found) return found
    }
    if (node.type === 'slab' && !node.hole && pointInPolygon(p, node.points)) return item
  }
  return null
}

/** The canvas the plan is drawn on, and where it is on the screen. */
const canvasBox = () => document.querySelector<HTMLCanvasElement>('.stage canvas.canvas')?.getBoundingClientRect()

/**
 * Starts following a press on a material's row: past a few pixels it is a drag of the material,
 * shown on what is under the pointer as it goes.
 */
export function pressMaterial(e: ReactPointerEvent, material: string, name: string): void {
  if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button, input'))) return
  const from = { x: e.clientX, y: e.clientY }
  let scene: SceneItem[] | null = null
  // The scenes of the groups the pointer has been over, built once each.
  const groupScenes = new Map<string, SceneItem[]>()
  let on: string[] = []
  const show = (ids: string[]) => {
    if (ids.join(' ') === on.join(' ')) return
    on = ids
    const ops = ids.length > 0 ? materialDropOps(useStore.getState().base ?? useStore.getState().doc, material, ids) : []
    if (ops.length > 0) preview(ops)
    else {
      on = []
      cancel()
    }
  }
  const move = (m: PointerEvent) => {
    const carried = useCarried.getState().carried
    if (!carried && Math.hypot(m.clientX - from.x, m.clientY - from.y) < DRAG_FROM) return
    if (!carried) {
      const s = useStore.getState()
      // The plan as it is when the drag starts: showing a material changes no shape, so what is where stays.
      scene = buildScene(s.base ?? s.doc, s.scope, registry)
      document.body.classList.add('carrying')
    }
    const box = canvasBox()
    const inside = box && m.clientX >= box.left && m.clientX <= box.right && m.clientY >= box.top && m.clientY <= box.bottom
    let ids: string[] = []
    if (inside && scene) {
      const s = useStore.getState()
      const world = toWorld({ x: m.clientX - box.left, y: m.clientY - box.top }, s.view)
      const doc = s.base ?? s.doc
      const tolerance = 5 / s.view.zoom
      const top = hitTest(scene, world, tolerance)
      // Through groups, however deep: what is under the pointer is what is in them, as their scene finds it.
      let hit = top
      while (hit && doc.nodes[hit.id]?.type === 'group') {
        let inner = groupScenes.get(hit.id)
        if (!inner) groupScenes.set(hit.id, (inner = buildScene(doc, hit.id, registry)))
        hit = hitTest(inner, world, tolerance)
      }
      // A floor is passed through by the pointer, to pick what lies on it: here it is what is wanted, under whatever takes nothing;
      // and under a floor, the slab it lies on, which is drawn by its outline alone.
      if (!hit || !takes(doc.nodes[hit.id])) hit = floorAt(scene, world, doc, groupScenes) ?? slabAt(scene, world, doc, groupScenes) ?? hit
      // On something selected, a group selected or what is in one, the whole selection takes it, what its groups hold included.
      const selected = top && (s.selection.includes(top.id) || (hit && s.selection.includes(hit.id)))
      if (selected) ids = s.selection.flatMap((id) => (doc.nodes[id]?.type === 'group' ? leavesOf(doc, id).map((leaf) => leaf.id) : [id])).filter((id) => takes(doc.nodes[id]))
      else if (hit && takes(doc.nodes[hit.id])) ids = [hit.id]
    }
    show(ids)
    useCarried.setState({ carried: { material, name, x: m.clientX, y: m.clientY, on } })
  }
  const end = (done: boolean) => {
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('keydown', key, true)
    if (!useCarried.getState().carried) return
    // The click this release ends with, if it lands on the row, is no click; one later is.
    dragged = true
    setTimeout(() => (dragged = false))
    document.body.classList.remove('carrying')
    useCarried.setState({ carried: null })
    if (done && on.length > 0) commit()
    else cancel()
  }
  const up = () => end(true)
  const key = (k: KeyboardEvent) => {
    if (k.key !== 'Escape' || !useCarried.getState().carried) return
    k.stopPropagation()
    end(false)
  }
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('keydown', key, true)
}

/**
 * What the eyedropper of a material would take, over the wall or floor under the pointer: its
 * material's id, and where the pointer is on the screen. Null over nothing that has one.
 */
const useEyedropped = create<{ eyed: { material: string; of: 'walls' | 'floors'; x: number; y: number } | null }>(() => ({ eyed: null }))

/** Shows, over the pointer, the material the eyedropper would take there ('' for none, of walls or of floors); nothing over what has none. */
export function showEyedropped(taken: { material: string; of: 'walls' | 'floors' } | undefined, x: number, y: number): void {
  useEyedropped.setState({ eyed: taken ? { ...taken, x, y } : null })
}

/**
 * Above the pointer while the eyedropper takes a material: the material of the wall or floor under
 * it, its thumbnail and its name (the default one it is made of, for one of none). Gone
 * with the tool, and when the pointer leaves the plan.
 */
export function EyedroppedMaterial() {
  const eyed = useEyedropped((s) => s.eyed)
  const taking = useStore((s) => s.tool === 'eyedropper' && s.eyedropMaterial)
  const doc = useStore((s) => s.base ?? s.doc)
  useEffect(() => {
    if (!taking) return showEyedropped(undefined, 0, 0)
    const leave = (e: PointerEvent) => !(e.target instanceof Element && e.target.closest('.stage canvas.canvas')) && showEyedropped(undefined, 0, 0)
    window.addEventListener('pointermove', leave, true)
    return () => window.removeEventListener('pointermove', leave, true)
  }, [taking])
  if (!eyed || !taking) return null
  // Not specified, as the lists of materials show it.
  const look = materialChoices(doc, eyed.of).find((one) => one.id === eyed.material)
  if (!look) return null
  return createPortal(
    <div className="carried-material eyedropped" style={{ left: eyed.x + 10, top: eyed.y - 36 }} aria-hidden>
      <FillSwatch wide fill={look.fill} pattern={look.pattern} />
      <span>{look.name}</span>
    </div>,
    document.body,
  )
}

/** What follows the pointer while a material is dragged: its thumbnail and its name. */
export function CarriedMaterial() {
  const carried = useCarried((s) => s.carried)
  const doc = useStore((s) => s.base ?? s.doc)
  useEffect(() => () => document.body.classList.remove('carrying'), [])
  if (!carried) return null
  const look = materialLook(doc, carried.material)
  return createPortal(
    <div className={`carried-material${carried.on.length > 0 ? ' over' : ''}`} style={{ left: carried.x + 14, top: carried.y + 10 }} aria-hidden>
      <FillSwatch wide fill={look?.fill ?? '#ffffff'} pattern={look?.pattern} />
      <span>{carried.name}</span>
    </div>,
    document.body,
  )
}
