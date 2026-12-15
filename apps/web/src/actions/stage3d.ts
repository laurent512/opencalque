import { eyeHeightOf, floorOf, isPlan, lookedAt, newId, pageOf, rootOf, type Camera, type Document, type Modifier, type NodeInput, type NodeOf } from '@opencalque/core'
import { t } from '../i18n'
import { showPage } from '../navigation'
import { newFrame } from '../perspective/seen'
import { lookModifiers, plansOf, storeysIn3d, type Storey3D } from '../perspective/storeys'
import { cameraPatch, type Eye } from '../perspective/walking'
import { levelsIn3d, lookOf } from '../plans'
import { apply, layerHere, select, setTool, useStore, type Eye3, type Look } from '../store'
import { toast } from '../windows'

const get = useStore.getState
const set = useStore.setState

/*
 * The plan shown seen in 3D, in place of the plan (#99, the owner's choice: a 2D / 3D switch at the
 * top right of the drawing, rather than a page of its own shown as its building, whose settings were
 * the person's and never printed). What it shows is how the page's levels are shown (`Look`, set in
 * the 3D settings, beside the 2D / 3D switch): how opaque each level is, counted from the level
 * shown, solid, seen through or left out (as the levels drawn faint under a plan are: the owner's
 * choice, after a choice of the level alone, those under it or all); closed by its ceilings and
 * roofs or open above, to see into the rooms; their plans laid flat on their floors or not; how
 * far apart they are spread. It follows the level shown
 * (the owner's choice, after a list of levels kept with each level, set in Properties, which read as
 * something of the level). That and where its eye is, one for the page (`eyes` and `looks` in the
 * store), are navigation, as panning the plan is, and go into the file when it is saved; the eye
 * stands over the floor of the page's lowest level, so that it stays where it is as another level is
 * shown. A view kept from it (`keepThisView`) is a viewpoint on the plan, which is printed;
 * a viewpoint is seen here by its frame's button (`seeIn3D`).
 */

/** The page whose 3D the plan `level` is seen in. */
export const pageWith = (doc: Document, level: string): NodeOf<'page'> | undefined => {
  const page = pageOf(doc, level)
  return page?.type === 'page' ? page : undefined
}

/** How the levels of the page of the plan shown are shown (`Look`). */
export const lookHere = (s: { doc: Document; looks: Readonly<Record<string, Partial<Look>>>; page: string } = get()): Look => lookOf(s.doc, s.looks, pageWith(s.doc, s.page)?.id)

/** Whether the plan shown is seen in 3D: the switch on, the plan of a page or a level shown, and not a group or a component gone into. */
export const shows3d = (s: { stage3d: boolean; scope: string; page: string; doc: Document }): boolean => s.stage3d && s.scope === s.page && isPlan(s.doc.nodes[s.page])

/** The plan shown seen in 3D, or (`on` false) as a plan again. A drawing tool in hand is put down: there is nothing to draw in 3D. */
export function show3d(on: boolean): void {
  const s = get()
  if (!on) return s.stage3d ? set({ stage3d: false }) : undefined
  if (shows3d(s)) return
  if (s.tool !== 'select') setTool('select')
  // Inside a group or a component, out to the plan it is on.
  if (s.scope !== s.page || !isPlan(s.doc.nodes[s.page])) showPage(s.page)
  set({ stage3d: true, openView: null })
}

export const toggle3d = () => show3d(!shows3d(get()))

/**
 * The plans the 3D of `shown` lays out, lowest first (the levels of its page, or the page alone),
 * each with how opaque it is shown (`fade`, `levelsIn3d`), what it shows of what it holds (`shows`,
 * by category), whether it raises its walls and objects, whether it lays its plan flat and whether
 * its ceilings and roofs close it (`closed`), as `look` says: the level shown as its own settings,
 * the others as theirs (`others3d`). Read from its viewpoint (`stageCamera`), as a 3D view's are.
 */
export function storeysShown(doc: Document, shown: string, look: Look): Storey3D[] {
  return storeysIn3d(doc, stageCamera(doc, shown, null, look))
}

/** The plans the 3D of `shown` lays flat on their floors, by level id (or the page's own). */
export function plansLaid(doc: Document, shown: string, look: Look): ReadonlySet<string> {
  return plansOf(storeysShown(doc, shown, look))
}

/** The eye read from each page's saved `view3d`, so that the same one gives the same eye. */
const savedEyes = new WeakMap<object, Eye3>()

/**
 * Where the eye of a page's 3D is: moved in this session, else as saved, else null (to be framed on
 * what it shows). The same object while nothing changes: `Stage3D` reads it through a selector of the
 * store, and a new one at each read made it render without end (a drawing opened or recovered with its eye saved).
 */
export function eyeOf(s: { doc: Document; eyes: Readonly<Record<string, Eye3>> }, pageId: string): Eye3 | null {
  const moved = s.eyes[pageId]
  if (moved) return moved
  const saved = (s.doc.nodes[pageId] as NodeOf<'page'> | undefined)?.view3d
  if (!saved?.a || !saved.b) return null
  let eye = savedEyes.get(saved)
  if (!eye) savedEyes.set(saved, (eye = { a: saved.a, b: saved.b, eyeHeight: saved.eyeHeight ?? 1600, pitch: saved.pitch, fov: saved.fov }))
  return eye
}

/**
 * The camera the 3D of the plan `level` is drawn with: a viewpoint that is not in the drawing,
 * standing on `level` (its eye over that level's floor), showing what `look` says, in its Visibility
 * modifiers (`lookModifiers`), as a 3D view on the plan does. Before its eye is placed, it stands at the
 * origin; `Stage3D` frames it once it sees the plan.
 */
export function stageCamera(doc: Document, level: string, eye: Eye3 | null, look: Look): Camera {
  const page = pageWith(doc, level)
  return {
    id: `view3d:${page?.id ?? level}`,
    type: 'camera',
    parent: level,
    order: 'a0',
    a: eye?.a ?? { x: 0, y: 0 },
    b: eye?.b ?? { x: 0, y: -1000 },
    eyeHeight: (eye?.eyeHeight ?? 1600) - floorOf(doc, level),
    ...(eye?.pitch !== undefined ? { pitch: eye.pitch } : {}),
    ...(eye?.fov !== undefined ? { fov: eye.fov } : {}),
    modifiers: lookModifiers(doc, level, look),
  } as Camera
}

/** `camera`, standing on the plan it looks at, as a page's 3D keeps its eye: its height over the floor of the lowest level. */
function eyeFrom(doc: Document, camera: Camera, level = lookedAt(doc, camera)): Eye3 {
  return { a: camera.a, b: camera.b, eyeHeight: eyeHeightOf(camera) + floorOf(doc, level), ...(camera.pitch !== undefined ? { pitch: camera.pitch } : {}), ...(camera.fov !== undefined ? { fov: camera.fov } : {}) }
}

/** The eye of `pageId`'s 3D put where `eye` is. */
export function setEye(pageId: string, eye: Eye3): void {
  set({ eyes: { ...get().eyes, [pageId]: eye } })
}

/** The eye of the plan shown's 3D, for walking and the bar: moved at once, nothing to keep. Put down on another level, that level is shown. */
export function stageEye(): Eye {
  const now = (): Camera => {
    const s = get()
    const page = pageWith(s.doc, s.page)
    return stageCamera(s.doc, s.page, page ? eyeOf(s, page.id) : null, lookHere(s))
  }
  const move = (to: Camera, level = get().page) => {
    const { doc, page: shown } = get()
    const page = pageWith(doc, level)
    if (!page) return false
    setEye(page.id, eyeFrom(doc, to, level))
    if (level !== shown) showPage(level)
    return true
  }
  return { now, show: (to) => move(to), keep: () => {}, put: (to, level) => void move(to, level) }
}

/** A viewpoint seen in the 3D, in place of the plan: the plan it looks at shown, the 3D's eye where it stands. */
export function seeIn3D(camera: Camera): void {
  const { doc } = get()
  const level = lookedAt(doc, camera)
  const page = level ? pageWith(doc, level) : undefined
  if (!level || !page) return
  setEye(page.id, eyeFrom(doc, camera, level))
  showPage(level)
  show3d(true)
}

/**
 * How the levels of the page of the plan shown are shown changed (`patch`): at once, as the eye
 * moves, neither a step of undo nor a change to save; written into the file when it is saved.
 */
export function setLook(patch: Partial<Look>): void {
  const s = get()
  const page = pageWith(s.doc, s.page)
  if (!page) return
  // What the patch leaves undefined stays as it was.
  const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined))
  set({ looks: { ...s.looks, [page.id]: { ...s.looks[page.id], ...given } } })
}

/**
 * The 3D as it is seen now kept as a viewpoint on the plan shown, which is printed: standing where
 * the eye is, showing what it shows (each level solid, seen through or not, what each shows, its
 * ceilings and roofs and its plan, how far apart: its Visibility modifiers), its
 * view in the upper right of what the plan shows on screen. The plan is shown again, the viewpoint
 * selected on it (the owner's choice: staying in 3D, nothing said where it went).
 */
export function keepThisView(size: { width: number; height: number }): void {
  const s = get()
  const page = pageWith(s.doc, s.page)
  if (!page || !rootOf(s.doc, s.page)) return
  const camera = stageCamera(s.doc, s.page, eyeOf(s, page.id), lookHere(s))
  const frame = newFrame(s.view, s.viewport)
  // Its view as wide as the plan makes it, of the shape of what is seen now.
  const shaped = frame && size.width > 0 && size.height > 0 ? { ...frame, height: Math.round((frame.width * size.height) / size.width) } : frame
  const count = Object.values(s.doc.nodes).filter((node) => node.type === 'camera').length
  const id = newId('camera')
  const name = t('3D view {n}', { n: count + 1 })
  const node = {
    id,
    parent: s.page,
    ...layerHere(),
    type: 'camera',
    name,
    ...Object.fromEntries(Object.entries(cameraPatch(camera)).filter(([, value]) => value !== null)),
    // What the 3D shows, as its two Visibility modifiers, in the view's list of modifiers.
    ...(camera.modifiers ? { modifiers: camera.modifiers } : {}),
    ...(shaped ? { frame: shaped } : {}),
    // Kept to be printed, its view is what matters: its camera is left off the plan, shown again from the Structure panel.
    mark: false,
  } as NodeInput
  if (!apply([{ op: 'add_node', node }])) return
  // Back to the plan, where it now is, selected: what happened is seen.
  show3d(false)
  select([id])
  toast(t('Kept on the plan as {name}, to print it', { name }))
}
