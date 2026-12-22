import { sceneOf } from '../scenes'
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Box, Lock } from 'lucide-react'
import { buildScene, cameraSun, coveredInScene, fovOf, groundOf, hitTest, isLocked, isVisible, leavesOf, levelsShown, lookedAt, moveOps, rootOf, solidAt, span, wallFollowOps, type Asset, type Camera, type Document, type Op, type Vec2 } from '@opencalque/core'
import { t } from '../i18n'
import { usePrefs } from '../prefs'
import { apply, commit, preview, select, useStore } from '../store'
import { goIntoView } from '../navigation'
import type { PerspectiveView, Sheet } from './render'
import { floorSheets, sheetSlabs } from './sheets'
import { drawnOf, plansOf, storeysIn3d, storeysKey } from './storeys'
import { boxOf, cameraFor, depthOf, orbited, panned, pivotOf, pointAt, zoomedAt, type Point3 } from './eye'
import { cameraPatch, Carried, useWalking, viewpointEye, WalkEdge, WalkingBar } from './walking'
import { NavBar, useDrag } from './NavBar'
import { seeIn3D } from '../actions/stage3d'
import { useNextFrame } from './nextFrame'
import { camerasOf, framesOf, later, planMoved, useSeen, type Frame, type Look } from './seen'
import { duskOf } from './wishes'
import { viewPainted, viewPictures } from '../canvas/draw'
import { nameBox } from '../canvas/ElevationLabels'
import { registry } from '../extensions'
import { draggedOps, dragDistance, dropOnMosaics, holderSelected, letDropGo, mosaicOf, pressTakes, worldAtClient } from '../actions/mosaic'
import { carried, carriedBase, carryOver, dropOnRow, endCarry, overRow, startCarry } from '../pageCarry'

/*
 * The views of the viewpoints, each in a frame of its own on the plan (ARCHITECTURE, "Viewpoints"):
 * placed in the drawing (`frame` of the camera node), they pan and zoom with it, but are drawn by the
 * editor only, never printed. Every view is worked with the same way (ARCHITECTURE §10, "Views: one
 * way to work in them"). Outside, a click on a view selects it, its viewpoint, as a click on a
 * group does, and a drag moves it; once selected, its corners and sides size it (hovered, it is only outlined), and a click in it
 * (or a double-click from outside) goes into it, picking what it shows there (`openView`, `goIntoView`): a click there selects what is under the pointer, the plan's own object
 * (`solidAt`), or the viewpoint where nothing is, and (unless its camera is fixed) a drag looks
 * around, the middle button or Shift moves where it stands, the wheel walks and, with Ctrl, changes
 * the lens. Esc, or a press on the plan, comes out of it. Only the view gone into moves in 3D, so
 * that a press on a view, or working on the plan, never turns it by mistake. Over any other frame
 * the wheel zooms the plan, as everywhere on it; with a drawing tool, the frames let the plan have
 * the pointer.
 */

/** How far a turn of the wheel walks, as a share of how far the eye is from what it shows, for each pixel it scrolls (a notch is about 100), how much it changes the lens with Ctrl, and how long it is still before its turns are one step of undo, in ms. */
const WALK_PER_PIXEL = 0.0015
const LENS_PER_PIXEL = 0.002
const WHEEL_PAUSE = 400
/**
 * How long the plan must stay still (not zoomed nor panned) before views do anything heavy, in ms:
 * meanwhile each keeps its last picture, stretched, and the plan moves as smoothly as with none.
 */
const SETTLE = 250
/** The most views that keep a renderer (a WebGL context) at once: past it, those seen least lately give theirs back. */
const MOST_RENDERERS = 8
/** Below this width on screen, in pixels, a frame's view is not drawn again: its last picture is shrunk. */
const SMALLEST = 60
/** The most pixels a view is drawn across: the largest frame on the largest screen, drawn twice for smooth lines. */
const MOST_PIXELS = 3200
/** The least width of a frame, in mm. */
const NARROWEST = 500
/** How far the pointer may go, in pixels, for a press and release to be a click rather than a drag. */
const CLICK = 4
/** How far a click on Zoom in or Zoom out walks, as a share of how far the eye is from what it shows. */
const ZOOM_STEP = 0.25
/** How many degrees a pixel of a drag turns round what is in the middle of the view, across and up. */
const ORBIT_ACROSS = 0.4
const ORBIT_UP = 0.25

/** Where a frame is taken to be sized: its corners and the middles of its sides, by the compass. */
type Grip = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
const GRIPS: Grip[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

/**
 * A frame sized by `grip`, dragged `dx`, `dy` mm: the sides it holds move, the others stay, never
 * under `NARROWEST` either way. A corner with `keep` grows both ways alike, by the more it was dragged.
 */
function sized(frame: Frame, grip: Grip, dx: number, dy: number, keep: boolean): Frame {
  const [west, east, north, south] = [grip.includes('w'), grip.includes('e'), grip.includes('n'), grip.includes('s')]
  let width = frame.width + (east ? dx : west ? -dx : 0)
  let height = frame.height + (south ? dy : north ? -dy : 0)
  if (keep && (west || east) && (north || south)) {
    const scale = Math.max(width / frame.width, height / frame.height)
    ;[width, height] = [frame.width * scale, frame.height * scale]
  }
  width = Math.round(Math.max(NARROWEST, width))
  height = Math.round(Math.max(NARROWEST, height))
  return { x: west ? frame.x + frame.width - width : frame.x, y: north ? frame.y + frame.height - height : frame.y, width, height }
}

/** The accent colour of the page, what is selected is lit in. */
const accentColour = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2f80ed'

/** Three.js and the renderer, loaded once, when the first view is drawn. */
let loading: Promise<typeof import('./render')> | null = null
const renderer = () => (loading ??= import('./render'))

/**
 * The views that hold a renderer, the one seen last at the end: a view keeps its renderer and its
 * last picture when it goes out of sight or is zoomed small, so that it is back at once, until more
 * than `MOST_RENDERERS` hold one (a browser allows few WebGL contexts), when those seen least lately
 * give theirs back.
 */
const holding: { id: string; release: () => void }[] = []
function seenNow(id: string, release: () => void): void {
  const at = holding.findIndex((one) => one.id === id)
  if (at >= 0) holding.splice(at, 1)
  holding.push({ id, release })
  while (holding.length > MOST_RENDERERS) holding.shift()!.release()
}
function letGo(id: string): void {
  const at = holding.findIndex((one) => one.id === id)
  if (at >= 0) holding.splice(at, 1)
}

/** How wide the picture shown before a view is drawn is made, in pixels: stretched over the frame, it is soft, which says it is not the view yet. */
const SOFT_WIDTH = 320
/** The soft pictures made, by the picture they were made from. */
const softened = new WeakMap<Asset, Promise<HTMLCanvasElement | null>>()

/**
 * The picture a view keeps in the drawing (`picture`, made at the last save), small and blurred: what
 * its frame shows from the moment the drawing opens until the view is drawn, which waits for the
 * plan to stand still. Decoded and shrunk off the page's thread (`createImageBitmap`); null where it
 * cannot be.
 */
function softPicture(asset: Asset): Promise<HTMLCanvasElement | null> {
  let made = softened.get(asset)
  if (!made) {
    made = (async () => {
      try {
        const bytes = Uint8Array.from(atob(asset.data), (c) => c.charCodeAt(0))
        const width = Math.min(SOFT_WIDTH, asset.width ?? SOFT_WIDTH)
        const bitmap = await createImageBitmap(new Blob([bytes], { type: asset.mime }), { resizeWidth: width, resizeQuality: 'medium' })
        const out = document.createElement('canvas')
        out.width = bitmap.width
        out.height = bitmap.height
        const context = out.getContext('2d')!
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, out.width, out.height)
        context.filter = 'blur(2px)'
        context.drawImage(bitmap, 0, 0)
        bitmap.close()
        return out
      } catch {
        return null
      }
    })()
    softened.set(asset, made)
  }
  return made
}

/** A live view kept while its renderer is let go: small and blurred, like its saved picture. */
function softCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  if (canvas.width < 1 || canvas.height < 1) return null
  const out = document.createElement('canvas')
  out.width = Math.min(SOFT_WIDTH, canvas.width)
  out.height = Math.max(1, Math.round((canvas.height * out.width) / canvas.width))
  const context = out.getContext('2d')
  if (!context) return null
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, out.width, out.height)
  context.filter = 'blur(2px)'
  context.drawImage(canvas, 0, 0, out.width, out.height)
  return out
}

/** The sun a view is lit by, on the plan it looks at, as the drawing `doc` is. */
const sunOf = (doc: Document, camera: Camera) => cameraSun(doc, doc.nodes[camera.id]?.type === 'camera' ? (doc.nodes[camera.id] as Camera) : camera)

/** Whether the plan has stood still for `SETTLE` ms: false while it is zoomed or panned. */
function useSettled(): boolean {
  const view = useStore((s) => s.view)
  const [settled, setSettled] = useState(true)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setSettled(false)
    planMoved()
    const id = window.setTimeout(() => setSettled(true), SETTLE)
    return () => window.clearTimeout(id)
  }, [view.zoom, view.x, view.y])
  return settled
}

export function ViewFrames() {
  const doc = useStore((s) => s.doc)
  const scope = useStore((s) => s.scope)
  const view = useStore((s) => s.view)
  const drawing = useStore((s) => s.tool !== 'select')
  const viewport = useStore((s) => s.viewport)
  const selection = useStore((s) => s.selection)
  const cameras = useMemo(() => camerasOf(doc, scope).filter((c) => isVisible(doc, c)), [doc, scope])
  // The view gone into, by a double-click: the one a click picks in and a drag turns.
  const open = useStore((s) => s.openView)
  const frames = useMemo(() => framesOf(doc, cameras), [doc, cameras])
  // What is stacked over a view hides its frame, as it hides its picture; and where its name is, its name.
  const scene = useMemo(() => (cameras.length > 0 ? sceneOf(doc, scope) : []), [doc, scope, cameras])
  const covered = useMemo(() => {
    const out = new Map<string, { frame: boolean; name: boolean }>()
    for (const camera of cameras) {
      const f = frames.get(camera.id)!
      const box = { minX: f.x, minY: f.y, maxX: f.x + f.width, maxY: f.y + f.height }
      out.set(camera.id, { frame: coveredInScene(scene, camera.id, box), name: coveredInScene(scene, camera.id, nameBox(box, view.zoom)) })
    }
    return out
  }, [scene, cameras, frames, view.zoom])
  const settled = useSettled()
  return (
    <>
      {cameras.map((camera) => {
        const frame = frames.get(camera.id)!
        const box = { left: frame.x * view.zoom + view.x, top: frame.y * view.zoom + view.y, width: frame.width * view.zoom, height: frame.height * view.zoom }
        // Out of sight, it is not drawn again, but kept, with its last picture, to be back at once.
        const off = box.left > viewport.width || box.top > viewport.height || box.left + box.width < 0 || box.top + box.height < 0
        const active = selection.includes(camera.id)
        // Selected with other things, it is one of them: a drag in it or by its name moves them all.
        const together = active && selection.length > 1
        return <ViewFrame key={camera.id} camera={camera} frame={frame} box={box} off={off} settled={settled} active={active} together={together} covered={active ? undefined : covered.get(camera.id)} inHand={open === camera.id} faded={open !== null && open !== camera.id} passive={drawing} />
      })}
    </>
  )
}

function ViewFrame(props: { camera: Camera; frame: Frame; box: { left: number; top: number; width: number; height: number }; off: boolean; settled: boolean; active: boolean; together: boolean; covered?: { frame: boolean; name: boolean }; inHand: boolean; faded: boolean; passive: boolean }) {
  const { camera, frame, box, active, together } = props
  // Locked (its own status or its layer's), the view stays where it is on the plan and as large: its frame is neither moved nor sized.
  const locked = useStore((s) => isLocked(s.doc, s.doc.nodes[camera.id] ?? camera))
  // Its camera fixed (`fixed`, apart from that lock), it keeps where it stands and the way it looks: no drag or wheel moves it, and the wheel over it is the plan's.
  const fixed = camera.fixed === true
  // In a mosaic, its cell is its frame: no grips to size it.
  const laidOut = useStore((s) => mosaicOf(s.doc, camera.id) !== null)
  // Gone into (a double-click), a click picks in it; and unless its camera is fixed, it moves.
  const entered = props.inHand
  const inHand = entered && !fixed
  const look = usePrefs((s) => s.perspective.look) as Look
  // The light chosen for it: in the evening or at night, its lamps lit.
  const dusk = usePrefs((s) => duskOf(s.perspective.light))
  // Its own viewpoint being changed by a drag (in it, on the plan, a box scrubbed): drawn as large as shown, to keep up.
  const editing = useStore((s) => s.base !== null && s.base.nodes[camera.id] !== s.doc.nodes[camera.id])
  const small = box.width < SMALLEST
  // Drawn again only in sight, large enough, and with the plan still: while it is zoomed or panned,
  // nothing heavy is done, and the last picture is stretched.
  const shown = !props.off && !small && props.settled
  const raised = useSeen(camera, shown)
  // What its Visibility modifiers leave out of what it raised, and how opaque it draws the levels it
  // sees through (`drawnOf`), as the page's 3D does: the same while what is drawn is.
  const storeys = useMemo(() => (raised ? storeysIn3d(raised.doc, camera) : []), [raised?.doc, camera])
  const drawnKey = storeysKey(storeys)
  const laid = [...plansOf(storeys)].join(' ')
  const seen = useMemo(() => {
    if (!raised) return null
    const { hidden, fades } = drawnOf(raised.doc, raised.storeys, storeys)
    return { ...raised, solids: hidden.size === 0 ? raised.solids : raised.solids.filter((solid) => !hidden.has(solid)), fades, hidden }
  }, [raised, drawnKey])
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawer = useRef<PerspectiveView | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  // Its shaders compiled (`prepare`), and its picture drawn live at least once: until then the
  // plan paints the picture it keeps, softened (`softPicture`), or its white sheet.
  const [warm, setWarm] = useState(false)
  const [live, setLive] = useState(false)
  const liveCanvas = useRef(false)
  const soft = useRef<HTMLCanvasElement | null>(null)
  const kept = useStore((s) => (camera.picture ? s.doc.assets?.[camera.picture] : undefined))
  useEffect(() => {
    if (!kept || live) return
    let on = true
    softPicture(kept).then((picture) => {
      if (!on || !picture) return
      soft.current = picture
      viewPictures.set(camera.id, picture)
      viewPainted(camera.id)
    })
    return () => {
      on = false
    }
  }, [kept, live])

  // Its renderer, made when it is first shown and the editor is idle, then kept (`seenNow`).
  const release = useRef(() => {
    if (liveCanvas.current && canvas.current) soft.current = softCanvas(canvas.current) ?? soft.current
    liveCanvas.current = false
    drawer.current?.dispose()
    drawer.current = null
    given.current = null
    if (soft.current) viewPictures.set(camera.id, soft.current)
    else viewPictures.delete(camera.id)
    viewPainted(camera.id)
    setReady(false)
    setWarm(false)
    setLive(false)
  })
  useEffect(() => {
    if (!shown || ready || failed) return
    let live = true
    later(() => {
      if (!live || !canvas.current || drawer.current) return
      renderer().then(
        (module) => {
          if (!live || !canvas.current || drawer.current) return
          try {
            drawer.current = span('views: a renderer made', () => new module.PerspectiveView(canvas.current!))
            setReady(true)
          } catch {
            setFailed(true)
          }
        },
        () => setFailed(true),
      )
    })
    return () => {
      live = false
    }
  }, [shown, ready, failed])
  useEffect(() => {
    if (shown && ready) seenNow(camera.id, release.current)
  }, [shown, ready, camera.id])
  useEffect(
    () => () => {
      letGo(camera.id)
      release.current()
      viewPictures.delete(camera.id)
    },
    [camera.id],
  )

  // Its slabs built, only while it is shown: never in the middle of a zoom, and not again for the same.
  // The first time, its shaders are then compiled beside the page before it is drawn (`prepare`).
  const given = useRef<unknown>(null)
  // The plans it lays flat on their floors (`plans`), painted again only when what it raised is.
  const [sheets, setSheets] = useState<Sheet[]>([])
  useEffect(() => {
    if (!laid || !seen || !shown) return setSheets((was) => (was.length === 0 ? was : []))
    let on = true
    floorSheets(seen.doc, camera, seen.solids)
      .then((made) => on && setSheets(made))
      .catch(() => on && setSheets([]))
    return () => {
      on = false
    }
  }, [laid, seen?.solids, shown])
  useEffect(() => {
    if (!ready || !seen || !shown || given.current === seen.solids) return
    const first = given.current === null
    given.current = seen.solids
    const view = drawer.current
    // The ground round the plans too: they lie over their floors alone (`floorOutlines`); under the lowest level it shows.
    const root = rootOf(seen.doc, lookedAt(seen.doc, camera))
    const ground = root ? groundOf(seen.doc, root.id, seen.storeys, levelsShown(camera).spread, (solid) => !seen.hidden.has(solid)) : 0
    span('views: slabs built', () => view?.setSolids(seen.solids, true, undefined, seen.fades, ground))
    if (!first || !view) return
    view.setSun(sunOf(seen.doc, camera))
    view
      .prepare()
      .catch(() => {})
      .then(() => drawer.current === view && setWarm(true))
  }, [ready, seen?.solids, shown, sheets])
  // What it shows, to turn round what is in the middle of it and to see it all: the plans laid flat are found under the pointer too.
  const hits = useMemo(() => (seen ? [...seen.solids, ...sheetSlabs(sheets)] : []), [seen?.solids, sheets])
  const shows = useMemo(() => boxOf(hits, []), [hits])
  const eye = useMemo(() => viewpointEye(camera.id, camera), [camera])
  const walk = useWalking({ camera, eye, entered: inHand, solids: seen?.solids ?? null, hits, canvas, project: (x, y, h) => drawer.current?.project(x, y, h) ?? null })
  // What a drag does, as the bar says, and what a press held does in its place (the middle button, or Shift, moves).
  const { drag, setDrag, setHeld, doing } = useDrag()
  /** The viewpoint moved as `to` is, as one step of undo. */
  const moveTo = (to: Camera) => apply([{ op: 'update_node', id: camera.id, patch: cameraPatch(to) } as Op])
  const aspect = () => {
    const rect = canvas.current?.getBoundingClientRect()
    return rect && rect.height >= 1 ? rect.width / rect.height : frame.width / frame.height
  }
  /** Goes towards what the middle of the view shows (`by` 1) or back from it (-1), by a share of how far it is: by a share of how far the building was, a click close up went through a wall. */
  const walkBy = (by: 1 | -1) => moveTo(zoomedAt(camera, hits, shows, 0.5, 0.5, aspect(), by * ZOOM_STEP))
  /** Looks at all it shows, from above at an angle, far enough off to see it all. */
  const seeAll = () => moveTo(cameraFor(shows, aspect()))

  useEffect(() => {
    if (!ready) return
    drawer.current?.setSheets(sheets)
  }, [ready, sheets])

  // What is selected is lit where the view shows it, whether picked there or on the plan; a group, all it holds.
  const selection = useStore((s) => s.selection)
  const lit = useMemo(() => {
    const doc = useStore.getState().doc
    return selection.flatMap((id) => (doc.nodes[id]?.type === 'group' || doc.nodes[id]?.type === 'mosaic' ? leavesOf(doc, id).map((n) => n.id) : [id])).sort().join(',')
  }, [selection])
  useEffect(() => {
    if (ready) drawer.current?.setSelected(lit ? lit.split(',') : [], accentColour())
  }, [ready, lit, seen?.solids])

  // Its size on screen, followed once the plan has stood still: meanwhile, the picture is stretched.
  const [drawn, setDrawn] = useState({ width: box.width, height: box.height })
  useEffect(() => {
    if (!props.settled || (Math.abs(drawn.width - box.width) < 1 && Math.abs(drawn.height - box.height) < 1)) return
    setDrawn({ width: box.width, height: box.height })
  }, [box.width, box.height, props.settled])

  const nextFrame = useNextFrame()
  useEffect(() => {
    if (!ready || !warm || !seen || !shown || drawn.width < 1) return nextFrame(null)
    // Drawn twice as large as shown, its lines two pixels apart: one on the screen, smooth; while
    // something is dragged, or without a graphics card (`drawnBySoftware`), as large as shown, to keep up.
    const scale = Math.min(Math.min(2, window.devicePixelRatio || 1) * (editing || drawer.current?.software ? 1 : 2), MOST_PIXELS / drawn.width)
    // Drawn once the frame that shows the change is painted, unless something is dragged, which the
    // view follows frame by frame: drawn in that frame, it held back what a click changed elsewhere
    // (a choice lit in Properties, the plan) until the view was drawn too.
    let after = 0
    const draw = () => {
      if (!drawer.current) return
      drawer.current.setSun(sunOf(seen.doc, camera))
      drawer.current.setDusk(dusk)
      span('views: drawn', () => drawer.current?.render(camera, look, drawn.width * scale, drawn.height * scale, Math.max(1, Math.floor(scale / 2))))
      // Drawn: its own picture is painted with the plan from now on, where its viewpoint is stacked (`viewPictures`).
      if (!live && canvas.current) {
        viewPictures.set(camera.id, canvas.current)
        liveCanvas.current = true
        setLive(true)
      }
      viewPainted(camera.id)
    }
    nextFrame(() => {
      if (editing) draw()
      else after = window.setTimeout(draw)
    })
    return () => clearTimeout(after)
  }, [ready, warm, seen, camera, look, dusk, drawn, editing, lit, shown, sheets])

  /*
   * Clicked, it selects what is under the pointer. Dragged, if it is in hand, it turns round
   * what the middle of the view shows (`pivot`) or moves, as the bar under it says; with the
   * middle button (the wheel), or the left one and Shift, it moves. A view not in hand is not turned by a drag: dragged, it is moved on the plan, as
   * anything else pressed and dragged there, unless it is locked (`framing`); selected with other
   * things, it moves them all with it (`carrying`), as a drag of the selection on the plan does.
   */
  const grab = useRef<{ x: number; y: number; gone: (x: number, y: number) => Vec2; camera: Camera; frame: Frame; moving: boolean; looking: boolean; framing: boolean; carrying: boolean; moved: boolean; clickTakes: string; enters: boolean; pivot: Point3; held: Point3 } | null>(null)
  /**
   * Whether the plan has something stacked over the view where the pointer is: then the press is
   * the plan's (handed to it), as what is over the view is drawn over it.
   */
  const handed = useRef(false)
  const overIt = (e: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>): boolean => {
    const plan = document.querySelector<HTMLCanvasElement>('.stage canvas.canvas')
    if (!plan) return false
    const { doc, scope, view } = useStore.getState()
    const rect = plan.getBoundingClientRect()
    const world = { x: (e.clientX - rect.left - view.x) / view.zoom, y: (e.clientY - rect.top - view.y) / view.zoom }
    const scene = buildScene(doc, scope, registry)
    const hit = hitTest(scene, world, 5 / view.zoom)
    if (!hit || hit.id === camera.id) return false
    const own = scene.findIndex((item) => item.id === camera.id)
    return own >= 0 && scene.indexOf(hit) > own
  }
  const startLooking = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    // Said again at each press: a right-click handed to the plan is told apart from one on the view.
    handed.current = false
    if (overIt(e)) {
      handed.current = e.button === 2
      document.querySelector<HTMLCanvasElement>('.stage canvas.canvas')?.dispatchEvent(new PointerEvent('pointerdown', e.nativeEvent))
      e.preventDefault()
      return
    }
    // Walking, the pointer looks round as it moves: a press does nothing.
    if (walk.walking) {
      e.preventDefault()
      return
    }
    const moving = e.button === 1 || (e.button === 0 && e.shiftKey)
    if (e.button !== 0 && !moving) return
    // A press on another view lets go of the one gone into.
    if (!entered && useStore.getState().openView) useStore.setState({ openView: null })
    endWheeling()
    // The middle button would otherwise start the browser's scrolling by the pointer.
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    // In a mosaic not open, a press takes the mosaic, and a drag moves it; the mosaic selected, a drag
    // still moves it, and a click picks the view (`pressTakes`), as on the drawing.
    const inHolder = !inHand && holderSelected(camera.id)
    const taken = inHand ? camera.id : pressTakes(camera.id)
    if (taken !== camera.id) select([taken])
    const withMosaic = !moving && (inHolder || taken !== camera.id)
    // Selected alone already, a click goes into it, as a double-click does from further out.
    const selection = useStore.getState().selection
    const enters = !inHand && !withMosaic && !moving && selection.length === 1 && selection[0] === camera.id
    // What is under the pointer, taken once for the whole drag: turned round, and carried along by a move at its own depth; nothing there, what the middle of the view shows.
    const rect = e.currentTarget.getBoundingClientRect()
    const aspect = rect.width / Math.max(1, rect.height)
    const under = inHand ? pointAt(camera, hits, (e.clientX - rect.left) / Math.max(1, rect.width), (e.clientY - rect.top) / Math.max(1, rect.height), aspect, shows) : null
    const pivot = under ?? (inHand ? pivotOf(camera, shows, hits, aspect) : { x: 0, y: 0, z: 0 })
    const held = pivot
    grab.current = { x: e.clientX, y: e.clientY, gone: dragDistance(e.clientX, e.clientY), camera, frame, moving: moving || (inHand && drag === 'pan'), looking: inHand && !withMosaic, framing: !inHand && !together && !moving && !locked && !withMosaic, carrying: (together && !moving) || withMosaic, moved: false, clickTakes: inHolder ? camera.id : taken, enters, pivot, held }
    if (inHand && moving) setHeld('pan')
  }
  const dragTo = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (walk.walking) return walk.hover(e)
    const from = grab.current
    const rect = e.currentTarget.getBoundingClientRect()
    if (!from || rect.width < 1 || rect.height < 1) return
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y]
    if (!from.moved && Math.hypot(dx, dy) < CLICK) return
    // A drag, not a click: the hand (or the arrows of moving) shows only now, as it takes the view along.
    if (!from.moved && from.looking) e.currentTarget.classList.add(from.moving ? 'moving' : 'dragging')
    if (!from.moved && (from.framing || from.carrying)) {
      e.currentTarget.classList.add('carried')
      // Over a row of the Pages panel, it can go to that page with what it takes along (`pageCarry.ts`).
      const at = { x: e.clientX, y: e.clientY }
      lastAt.current = at
      startCarry(from.carrying ? useStore.getState().selection : [from.camera.id], () => carryFrame(from, lastAt.current.x, lastAt.current.y))
    }
    from.moved = true
    if (from.framing || from.carrying) {
      lastAt.current = { x: e.clientX, y: e.clientY }
      carryFrame(from, e.clientX, e.clientY)
      return
    }
    if (!from.looking) return
    const across = fovOf(from.camera)
    // Moved, what was under the pointer goes along with it, as far ahead as it is; turned, round it,
    // which stays where it is in the view: dragged to the right, it turns to the right.
    const mm = (2 * depthOf(from.camera, from.moving ? from.held : from.pivot) * Math.tan((across * Math.PI) / 360)) / rect.width
    const to = from.moving ? panned(from.camera, -dx * mm, dy * mm) : orbited(from.camera, from.pivot, dx * ORBIT_ACROSS, dy * ORBIT_UP)
    if (dx !== 0 || dy !== 0) preview([{ op: 'update_node', id: from.camera.id, patch: cameraPatch(to) } as Op])
  }
  const stopLooking = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.classList.remove('moving', 'dragging', 'carried')
    setHeld(null)
    const from = grab.current
    if (!from) return
    grab.current = null
    if (from.moved) {
      if (!from.looking && !from.carrying && !active) select([camera.id])
      // Let go on a page's row, it goes to that page; over a mosaic or off one, it goes in it or leaves it only now (`dropOnMosaics`).
      if ((from.framing || from.carrying) && dropOnRow(preview)) letDropGo()
      else if (from.framing) dropOnMosaics()
      if (from.looking || from.framing || from.carrying) commit()
      endCarry()
      return
    }
    if (e.type !== 'pointerup' || from.moving) return
    // Outside, a click takes the view (or its mosaic); once it is selected, or gone into, a click
    // picks what it shows, going into it first.
    if (from.enters) goIntoView(camera.id)
    if (entered || from.enters) pick(e)
    else select([from.clickTakes])
  }
  /** A double-click goes into the view, from outside; inside, it is two clicks that pick. */
  const goInto = () => {
    // Read from the store: the click this double-click ends may have gone in already, not yet drawn.
    if (useStore.getState().openView !== camera.id) goIntoView(camera.id)
  }
  /** Selects what the view shows under the pointer, as a click in an elevation does: the plan's own object, or the viewpoint where nothing is. */
  const pick = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const hit = seen && rect.width >= 1 && rect.height >= 1 ? solidAt(seen.solids, camera, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, rect.width / rect.height) : null
    const doc = useStore.getState().doc
    const node = hit ? doc.nodes[hit.solid.node] : undefined
    const id = node && !isLocked(doc, node) ? node.id : camera.id
    select([id])
  }

  /*
   * The wheel over the view in hand walks forward or back the way it looks; with
   * Ctrl, or pinched on a touchpad, it takes a longer or a shorter lens. The turns that follow one
   * another are one step of undo, kept when the wheel has been still a moment (`WHEEL_PAUSE`). Over
   * any other, the wheel is the plan's: it is handed to the plan.
   */
  const latest = useRef({ camera, inHand, shows, hits, walking: walk.walking, lens: walk.lens })
  latest.current = { camera, inHand, shows, hits, walking: walk.walking, lens: walk.lens }
  const wheeling = useRef<{ camera: Camera; now: Camera; fov: number; timer: number } | null>(null)
  const endWheeling = () => {
    const was = wheeling.current
    if (!was) return
    window.clearTimeout(was.timer)
    wheeling.current = null
    commit()
  }
  const holder = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = holder.current
    if (!element) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const { camera: now, inHand: held, shows: around, hits: seen, walking, lens } = latest.current
      // Walking, the keys walk: the wheel changes the lens, and never flies the walker off its floor.
      if (walking) return lens(e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1))
      if (!held) {
        const plan = document.querySelector<HTMLCanvasElement>('.stage canvas.canvas')
        plan?.dispatchEvent(new WheelEvent('wheel', e))
        return
      }
      if (grab.current) return
      const step = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1)
      const turn = wheeling.current?.camera.id === now.id ? wheeling.current : { camera: now, now, fov: fovOf(now), timer: 0 }
      window.clearTimeout(turn.timer)
      if (e.ctrlKey) turn.fov = Math.min(150, Math.max(10, turn.fov * Math.exp(step * LENS_PER_PIXEL)))
      else {
        // Towards what is under the pointer, by a share of how far it is, as in the 3D view.
        const rect = canvas.current?.getBoundingClientRect()
        if (!rect || rect.width < 1 || rect.height < 1) return
        turn.now = zoomedAt(turn.now, seen, around, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, rect.width / rect.height, -step * WALK_PER_PIXEL)
      }
      const fov = Math.round(turn.fov * 10) / 10
      const { a, b, eyeHeight } = cameraPatch(turn.now)
      preview([{ op: 'update_node', id: turn.camera.id, patch: { a, b, eyeHeight, ...(fov !== fovOf(turn.camera) ? { fov } : {}) } } as Op])
      turn.timer = window.setTimeout(endWheeling, WHEEL_PAUSE)
      wheeling.current = turn
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      element.removeEventListener('wheel', onWheel)
      endWheeling()
    }
  }, [])

  /**
   * What is selected with it, moved as far as the pointer went (`dx`, `dy`, in mm of the drawing, `dragDistance`), as a drag of
   * the selection on the plan moves it: its view goes along, the walls joined to those moved stretch
   * to stay joined. Nothing moves while any of it is locked.
   */
  const carry = (dx: number, dy: number) => {
    const { base, doc, selection } = useStore.getState()
    const before = carriedBase(base ?? doc)
    const nodes = selection.flatMap((id) => (before.nodes[id] ? [before.nodes[id]] : []))
    if (nodes.some((node) => isLocked(before, node))) return
    const d = { x: Math.round(dx), y: Math.round(dy) }
    preview(carried([...nodes.flatMap((node) => moveOps(before, node, d)), ...wallFollowOps(before, nodes, d, registry)]))
  }

  /** Where the pointer last was in a drag of the frame, to work it out again once carried to another page. */
  const lastAt = useRef({ x: 0, y: 0 })
  /**
   * The frame dragged by its picture to (`x`, `y`) in the window: alone, over a mosaic it goes in it,
   * out of the one it is in it leaves it (`draggedOps`); with others, they all move (`carry`). Over a
   * page's row it waits there, and is worked out on the page it is carried to (`pageCarry.ts`).
   */
  const carryFrame = (from: { gone: (x: number, y: number) => Vec2; camera: Camera; carrying: boolean }, x: number, y: number) => {
    carryOver(x, y)
    if (overRow()) return
    const { x: dx, y: dy } = from.gone(x, y)
    if (from.carrying) return carry(dx, dy)
    const { base, doc } = useStore.getState()
    const before = carriedBase(base ?? doc)
    const node = before.nodes[from.camera.id]
    if (node) preview(carried(draggedOps(before, [node], worldAtClient(x, y), { x: Math.round(dx), y: Math.round(dy) })))
  }

  /*
   * The frame moved by its name, or sized by a side or a corner as a rectangle is on the plan, in
   * the drawing's millimetres: its width and height are the shape of its picture. With Shift, a
   * corner keeps its proportions. One step of undo each.
   */
  const handle = (grip: Grip | null) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    // Its name is the view's own: a press there always selects it, locked or not (a click in the
    // view selects what it shows). Locked, it is not moved.
    // By its name in a mosaic, as on the drawing: the mosaic first (`pressTakes`); the mosaic selected, a drag moves it and a click picks the view.
    if (!entered && useStore.getState().openView) useStore.setState({ openView: null })
    const inHolder = grip === null && !active && holderSelected(camera.id)
    const taken = grip === null && !active ? pressTakes(camera.id) : camera.id
    if (!active && !inHolder) select([taken])
    if (locked) return
    const start = { x: e.clientX, y: e.clientY, frame }
    e.currentTarget.setPointerCapture(e.pointerId)
    // By its name, selected with other things, or with its mosaic, it takes them all along.
    const all = grip === null && (together || inHolder || taken !== camera.id)
    // By its name, it can be carried to another page over its row in the Pages panel (`pageCarry.ts`).
    const gone = dragDistance(start.x, start.y)
    const from = { gone, camera, carrying: all }
    let moved = false
    const move = (event: PointerEvent) => {
      if (!moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < CLICK) return
      if (!moved && !grip) startCarry(all ? useStore.getState().selection : [camera.id], () => carryFrame(from, lastAt.current.x, lastAt.current.y))
      moved = true
      lastAt.current = { x: event.clientX, y: event.clientY }
      if (!grip) return carryFrame(from, event.clientX, event.clientY)
      const { x: dx, y: dy } = gone(event.clientX, event.clientY)
      // Its proportions kept, by a corner, as the Properties panel keeps them (`keepProportions`), Shift doing the other, as for a shape on the plan.
      const keep = event.shiftKey !== usePrefs.getState().keepProportions
      preview([{ op: 'update_node', id: camera.id, patch: { frame: sized(start.frame, grip, dx, dy, keep) } }])
    }
    // Heard on the window: carried to another page, its name is drawn anew there.
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (!grip && dropOnRow(preview)) letDropGo()
      else if (!grip) dropOnMosaics()
      commit()
      endCarry()
      if (!moved && inHolder) select([camera.id])
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  /*
   * A right-click on it opens the menu of what it is, as on the plan: the viewpoint, or what was
   * picked in it while that is selected (Send to page, Cut, Copy…).
   */
  const openMenu = (e: ReactMouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    // A right-click handed to the plan (something over the view there) has opened its menu already.
    if (handed.current) {
      handed.current = false
      return
    }
    if (!props.inHand && !together) select([camera.id])
    useStore.setState({ contextMenu: { x: e.clientX, y: e.clientY }, menuPoint: null })
  }

  const name = camera.name || t('Viewpoint')
  return (
    <div ref={holder} className={`view-frame${active ? ' active' : ''}${props.covered?.frame ? ' covered' : ''}${props.covered?.name ? ' name-covered' : ''}${entered ? ' in-hand' : ''}${props.faded ? ' faded' : ''}${locked ? ' locked' : ''}${fixed ? ' fixed' : ''}${props.passive ? ' passive' : ''}${walk.walking ? ' walking' : ''}`} style={{ left: box.left, top: box.top, width: box.width, height: box.height }} onContextMenu={openMenu}>
      <div className="view-frame-name" title={locked ? t('Locked: click to select the view; unlock it in Properties to move it') : t('Click to select the view, drag to move it on the plan')} onPointerDown={handle(null)} onDoubleClick={goInto}>
        {locked && <Lock size={10} aria-hidden />}
        {name}
      </div>
      {failed ? (
        <p className="hint warning">{t('This computer cannot draw the view: its graphics (WebGL) are not available.')}</p>
      ) : (
        <canvas
          ref={canvas}
          title={!entered ? (active && !together ? t('Click to go into the view and select what it shows; drag to move it') : t('Click to select the view, drag to move it; double-click to go into it, to select what it shows and look around')) : fixed ? t('Camera fixed: click to select what it shows; the wheel zooms the plan; Esc to come out') : walk.walking ? undefined : t('Click to select · drag to turn round or move, as the bar says · middle button: move · wheel: come nearer · Esc: come out')}
          onPointerDown={startLooking}
          onDoubleClick={goInto}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onPointerMove={dragTo}
          onPointerUp={stopLooking}
          onPointerCancel={stopLooking}
          onLostPointerCapture={stopLooking}
          onPointerLeave={walk.leave}
        />
      )}
      {entered && !fixed && !walk.walking && (
        <NavBar doing={doing} setDrag={setDrag} zoom={walkBy} seeAll={seeAll} stickman={walk.stickman(() => canvas.current?.getBoundingClientRect())}>
          <hr />
          <button type="button" className="icon-button" title={t('See in 3D, in place of the plan')} aria-label={t('See in 3D, in place of the plan')} onClick={() => seeIn3D(useStore.getState().doc.nodes[camera.id]?.type === 'camera' ? (useStore.getState().doc.nodes[camera.id] as Camera) : camera)}>
            <Box size={16} />
          </button>
        </NavBar>
      )}
      {entered && walk.walking && <WalkingBar camera={camera} eye={eye} down={walk.down} onKeep={walk.stay} keepTitle={t('Stop walking here: the view stays where it is')} onStop={walk.stop} />}
      <WalkEdge edge={walk.edge} />
      {walk.carried && <Carried carried={walk.carried} width={box.width} height={box.height} />}
      {!laidOut && GRIPS.map((grip) => (
        <div key={grip} className={`view-frame-grip ${grip}`} title={t('Drag to size the view')} onPointerDown={handle(grip)} />
      ))}
    </div>
  )
}
