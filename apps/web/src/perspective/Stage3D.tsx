import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { AssistantLayer3D, usePreviewed } from './AssistantLayer3D'
import { Camera as ViewpointIcon } from 'lucide-react'
import { cameraSun, fovOf, groundOf, isLocked, leavesOf, levelsShown, solidAt, span, type Camera, type Solid } from '@opencalque/core'
import { msg, t } from '../i18n'
import { usePrefs } from '../prefs'
import { select, setTool, useStore } from '../store'
import { eyeOf, keepThisView, pageWith, show3d, stageCamera, stageEye } from '../actions/stage3d'
import { lookOf } from '../plans'
import type { PerspectiveView, Sheet } from './render'
import { floorSheets, sheetSlabs } from './sheets'
import { drawnOf, plansOf, storeysIn3d, storeysKey } from './storeys'
import { useNextFrame } from './nextFrame'
import { boxOf, cameraFor, depthOf, orbited, panned, pivotOf, pointAt, seesAny, zoomedAt, type Point3 } from './eye'
import { Carried, useWalking, WalkEdge, WalkingBar } from './walking'
import { useSeen, type Look } from './seen'
import { duskOf } from './wishes'
import { NavBar, useDrag } from './NavBar'
import { LevelLadder } from './LevelLadder'

/*
 * The plan shown seen in 3D, in place of the plan (#99; `actions/stage3d.ts`): the whole of the
 * drawing area, the drawing tools put away and the bar to move in it at its foot. It is drawn as a
 * viewpoint's view is (`useSeen`, `PerspectiveView`), with a camera that is not in the drawing
 * (`stageCamera`), standing on the level shown and showing the levels the 3D settings say. It
 * is worked in as a viewpoint gone into is: a click selects what it shows, which Properties then
 * shows; a drag turns round what is in the middle or moves, as the bar says, the middle button or
 * Shift moving; the wheel comes nearer, with Ctrl changes the lens; the stickman walks. Its eye moves
 * at once, as panning the plan does: no step of undo. It frames what it shows the first time it is
 * seen, and again when gone into with an eye that sees none of it, and keeps the view of each page
 * while the drawing is open, and in the file once saved.
 *
 * Shown the first time on a page, it says how far it has got making it (`Loader`: a turning cube
 * over a bar, and what it is doing), and shows the view once it is drawn whole, not piece by piece
 * (the owner's choice). The plan back, it stays, hidden (`active` false), its renderer, what it
 * raised and the pieces it made kept, doing nothing: seen again, it is drawn at once, or what the
 * plan changed meanwhile is made again alone, a thin bar at its top saying so when it takes long.
 */

/** What it is doing while it makes the 3D, from the first step to the last. */
type Phase = 'renderer' | 'raising' | 'building' | 'plans' | 'shaders' | 'drawing'
const PHASES: Record<Phase, { words: string; from: number; to: number }> = {
  renderer: { words: msg('Starting the 3D'), from: 0, to: 0.05 },
  raising: { words: msg('Raising the plan'), from: 0.05, to: 0.25 },
  building: { words: msg('Building the 3D model'), from: 0.25, to: 0.75 },
  plans: { words: msg('Laying the plans flat'), from: 0.75, to: 0.82 },
  shaders: { words: msg('Preparing the drawing'), from: 0.82, to: 0.88 },
  // The first drawing sends the shapes it made to the graphics card (the pictures painted on them went while building, `upload`).
  drawing: { words: msg('Drawing the view'), from: 0.88, to: 1 },
}

/** Three.js and the renderer, loaded once, when the first 3D is drawn. */
let loading: Promise<typeof import('./render')> | null = null
const renderer = () => (loading ??= import('./render'))

/** How far a turn of the wheel walks, as a share of how far the eye is from what it shows, for each pixel it scrolls (a notch is about 100), and how much it changes the lens with Ctrl. */
const WALK_PER_PIXEL = 0.0015
const LENS_PER_PIXEL = 0.002
/** How far a click on Zoom in or Zoom out walks, as a share of how far the eye is from what it shows. */
const ZOOM_STEP = 0.25
/** How many degrees a pixel of a drag turns round what is in the middle of the view, across and up. */
const ORBIT_ACROSS = 0.4
const ORBIT_UP = 0.25
/** How far the pointer may go, in pixels, for a press and release to be a click rather than a drag. */
const CLICK = 4
/** The most pixels it is drawn across: drawn twice as large as shown when still, for smooth lines. */
const MOST_PIXELS = 4096
/** How long after it last moved it is drawn sharp again, in ms. */
const STILL = 200
/** How long after its loader has gone it is first drawn sharp, in ms: once it has faded in (`transition` of its canvas). */
const FADED_IN = 400
/** No plans laid on the floors. */
const NO_SHEETS: Sheet[] = []

const accentColour = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2f80ed'

export function Stage3D({ active }: { active: boolean }) {
  const stored = useStore((s) => s.doc)
  // A card of the Assistant previewed: the building raised with it applied, what it puts lit (`usePreviewed`).
  const previewed = usePreviewed(stored)
  const doc = previewed?.doc ?? stored
  const level = useStore((s) => s.page)
  const page = pageWith(doc, level)
  const eye3 = useStore((s) => (page ? eyeOf(s, page.id) : null))
  // How the page's levels are shown (the 3D settings): which, how far apart, their plans laid or not.
  const looks = useStore((s) => s.looks)
  const look = useMemo(() => lookOf(doc, looks, page?.id), [doc, looks, page?.id])
  // The eye on the level shown, which the building is raised for (`useSeen`).
  const target = useMemo(() => stageCamera(doc, level, eye3, look), [doc, level, eye3, look])
  const drawnAs = usePrefs((s) => s.perspective.look) as Look
  // The hour it is drawn at, as the 3D views on the plan are: by day, or lit by its lamps in the evening or at night.
  const dusk = usePrefs((s) => duskOf(s.perspective.light))
  // How the levels are stacked, as a dimension line beside the building, to change there (3D settings › Show height ladder).
  const gauge = usePrefs((s) => s.showLevelHeights)
  // All the plan holds, as the plan shows it, raised once however it is turned, with every level:
  // those left out are not drawn, and are drawn again at once, the building not raised again.
  const [raising, setRaising] = useState(false)
  const seen = useSeen(target, active, true, setRaising, previewed?.doc)
  // The eye it is drawn from, on the level the building it has was raised for: until the building is
  // raised again for another level shown, the same eye stood on that one's floor, so that what it
  // draws meanwhile stays where it was (drawn from the new level, it jumped by the height between
  // their floors for as long as the raising took: the owner saw it flicker going up a level).
  const drawnLevel = seen && seen.root !== level && doc.nodes[seen.root]?.type === 'level' ? seen.root : level
  const camera = useMemo(() => (drawnLevel === level ? target : stageCamera(doc, drawnLevel, eye3, look)), [target, drawnLevel, doc, eye3, look])
  // What it shows of each level, as the 3D views on the plan read it from their Visibility modifiers
  // (`storeysIn3d`): those left out, seen through, showing some of what they hold or open above are
  // not drawn, or drawn otherwise, the building not raised again. The same text while what is drawn is.
  const storeys = useMemo(() => storeysIn3d(doc, camera), [doc, camera])
  const drawnKey = storeysKey(storeys)
  // The levels it leaves out, which the ladder of their heights leaves out too.
  const leftOut = useMemo(() => new Set(storeys.flatMap((one) => (one.fade > 0 || one.current ? [] : [one.id]))), [drawnKey])
  const drawn = useMemo(() => (seen ? drawnOf(seen.doc, seen.storeys, storeys) : null), [seen?.storeys, drawnKey])
  const hidden = useMemo(() => drawn?.hidden ?? new Set<Solid>(), [drawn])
  const fades = useMemo(() => drawn?.fades ?? new Map<Solid, number>(), [drawn])
  const spread = levelsShown(camera).spread
  // The ground under the lowest level it shows, not under the level shown: a level shown under it stands on it.
  const groundAt = useMemo(() => (seen ? groundOf(seen.doc, drawnLevel, seen.storeys, spread, (solid) => !hidden.has(solid)) : 0), [seen, drawnLevel, spread, hidden])
  /** What it shows of what it raised. */
  const solids = useMemo(() => (seen ? (hidden.size === 0 ? seen.solids : seen.solids.filter((solid) => !hidden.has(solid))) : null), [seen?.solids, hidden])
  const holder = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawer = useRef<PerspectiveView | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [size, setSize] = useState({ width: 0, height: 0 })

  // Its renderer, made when it is first shown, given back when it is put away.
  useEffect(() => {
    let live = true
    renderer().then(
      (module) => {
        if (!live || !canvas.current) return
        try {
          drawer.current = span('views: a renderer made', () => new module.PerspectiveView(canvas.current!))
          setReady(true)
        } catch {
          setFailed(true)
        }
      },
      () => setFailed(true),
    )
    return () => {
      live = false
      drawer.current?.dispose()
      drawer.current = null
    }
  }, [])
  useEffect(() => {
    const element = holder.current
    if (!element) return
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // The plans it lays flat on their floors, painted again only when what it raised is; with what they were painted for.
  const laid = useMemo(() => [...plansOf(storeys)].sort().join(' '), [storeys])
  const [painted, setPainted] = useState<{ solids: Solid[] | null; laid: string; sheets: Sheet[] }>({ solids: null, laid: '', sheets: NO_SHEETS })
  const sheets = painted.sheets
  useEffect(() => {
    if (!active || !seen) return
    const made = (sheets: Sheet[]) => setPainted({ solids: seen.solids, laid, sheets })
    // No plans laid: the same empty list each time, or the pieces would be put in the view twice for each change.
    if (!laid) return made(NO_SHEETS)
    let on = true
    floorSheets(seen.doc, camera, seen.solids, new Set(laid.split(' ')))
      .then((sheets) => on && made(sheets))
      .catch(() => on && made(NO_SHEETS))
    return () => {
      on = false
    }
  }, [active, laid, seen?.solids, spread])
  const sheetsDone = painted.solids === (seen?.solids ?? null) && painted.laid === laid

  // The pieces made a slice at a time (`makePieces`), saying how far it has got, then put in the view;
  // what the view holds, to know when it is done. Its shaders compiled beside the page once it has
  // something to draw (`prepare`), before it is first drawn.
  const [made, setMade] = useState(0)
  const [put, setPut] = useState<{ solids: Solid[] | null; hidden: ReadonlySet<Solid> | null; fades: ReadonlyMap<Solid, number> | null }>({ solids: null, hidden: null, fades: null })
  const [warm, setWarm] = useState(false)
  const warming = useRef(false)
  useEffect(() => {
    const view = drawer.current
    if (!active || !ready || !seen || !view) return
    let live = true
    void (async () => {
      await view.makePieces(seen.solids, hidden, (share) => live && setMade(share * 0.6), () => !live)
      if (!live) return
      // The ground round the plans too: they lie over their floors alone (`floorOutlines`).
      span('views: slabs built', () => view.setSolids(seen.solids, true, hidden, fades, groundAt))
      view.setSheets(sheets)
      // The pictures painted on them sent to the graphics card while the loader is still there.
      await view.upload((share) => live && setMade(0.6 + share * 0.4), () => !live)
      if (!live) return
      setPut({ solids: seen.solids, hidden, fades })
      if (warming.current) return
      warming.current = true
      view
        .prepare()
        .catch(() => {})
        .then(() => drawer.current === view && setWarm(true))
    })()
    return () => {
      live = false
    }
  }, [active, ready, seen?.solids, sheets, hidden, fades, groundAt])
  const building = put.solids !== (seen?.solids ?? null) || put.hidden !== hidden || put.fades !== fades

  // Shown for the first time on this page of this drawing, it is made behind a loader; after, kept.
  const shownKey = page ? `${doc.id} ${page.id}` : ''
  const [drawnFor, setDrawnFor] = useState('')
  const loading = !failed && drawnFor !== shownKey
  const phase: Phase = !ready ? 'renderer' : raising || !seen ? 'raising' : building ? 'building' : !sheetsDone ? 'plans' : !warm ? 'shaders' : 'drawing'
  const step = PHASES[phase]
  // How far it has got; behind the loader, never going back while it is made for one page.
  const share = step.from + (step.to - step.from) * (phase === 'building' ? made : 0)
  const most = useRef({ key: '', share: 0 })
  if (most.current.key !== shownKey) most.current = { key: shownKey, share: 0 }
  most.current.share = Math.max(most.current.share, share)
  const done = ready && warm && !raising && seen !== null && !building && sheetsDone

  // What it shows, to turn round what is in the middle of it and to see it all: the plans laid flat are found under the pointer too.
  const hits = useMemo(() => (solids ? [...solids, ...sheetSlabs(sheets)] : []), [solids, sheets])
  const shows = useMemo(() => boxOf(hits, []), [hits])
  const aspect = () => (size.height >= 1 ? size.width / size.height : 16 / 9)
  /** Looks at all it shows, from above at an angle, far enough off to see it all. */
  const seeAll = () => {
    const s = useStore.getState()
    if (page && hits.length > 0) stageEye().put({ ...cameraFor(shows, aspect()), parent: s.page } as Camera)
  }
  // Seen for the first time, with nothing saved: framed on all it shows.
  useEffect(() => {
    if (active && !eye3 && page && seen && hits.length > 0 && size.width > 0) seeAll()
  }, [active, eye3 === null, page?.id, seen !== null && hits.length > 0, size.width > 0])
  // Gone into again with an eye that now sees none of what it shows (moved about while the plan was
  // empty, or the plan drawn elsewhere since): framed on all of it, once as it is gone into. An eye
  // that sees some of it stays where it was put, inside a room as well, never framed again for it.
  const checked = useRef('')
  useEffect(() => {
    if (!active) {
      checked.current = ''
      return
    }
    // Only once the 3D is of the plan as it is now: what it raised before it was drawn on is no guide.
    if (checked.current === shownKey || !eye3 || !seen || seen.doc !== doc || !sheetsDone || hits.length === 0 || size.width < 1 || size.height < 1) return
    checked.current = shownKey
    if (!span('views: the eye checked', () => seesAny(camera, hits, aspect()))) seeAll()
  }, [active, shownKey, eye3, seen, doc, sheetsDone, hits, size])

  const eye = useMemo(() => stageEye(), [])
  const walk = useWalking({ camera, eye, entered: active, solids, hits, canvas, project: (x, y, h) => drawer.current?.project(x, y, h) ?? null })
  const { drag, setDrag, setHeld, doing } = useDrag()
  /** Goes towards what the middle of the view shows (`by` 1) or back from it (-1), by a share of how far it is: by a share of how far the building was, a click close up went through a wall. */
  const walkBy = (by: 1 | -1) => eye.show(zoomedAt(eye.now(), hits, shows, 0.5, 0.5, aspect(), by * ZOOM_STEP))

  // What is selected is lit where it shows it, whether picked here or elsewhere; a group, all it holds.
  const selection = useStore((s) => s.selection)
  const lit = useMemo(() => {
    const now = useStore.getState().doc
    return selection.flatMap((id) => (now.nodes[id]?.type === 'group' || now.nodes[id]?.type === 'mosaic' ? leavesOf(now, id).map((n) => n.id) : [id])).sort().join(',')
  }, [selection])
  useEffect(() => {
    if (!active || !ready) return
    // While a card is previewed, what it puts is lit in its speaker's colour, in place of the selection.
    if (previewed) drawer.current?.setSelected(previewed.lit, previewed.color ?? accentColour())
    else drawer.current?.setSelected(lit ? lit.split(',') : [], accentColour())
  }, [active, ready, lit, put, previewed])

  // Moving, it is drawn as large as shown, to keep up; still a moment, twice as large, for smooth lines.
  const [moving, setMoving] = useState(false)
  const stillTimer = useRef(0)
  const firstEye = useRef(true)
  useEffect(() => {
    if (firstEye.current) {
      firstEye.current = false
      return
    }
    setMoving(true)
    window.clearTimeout(stillTimer.current)
    stillTimer.current = window.setTimeout(() => setMoving(false), STILL)
  }, [eye3])
  useEffect(() => () => window.clearTimeout(stillTimer.current), [])
  // Made behind its loader, it is first drawn as large as shown, and twice as large only once it has
  // faded in. The browser paints the page on the graphics card the 3D draws with: while a drawing
  // holds it, nothing on the screen moves, the loader's cube and the fade included (the owner saw the
  // cube stop). Drawn as large as shown, it holds it for a quarter of the pixels, a sixteenth on a
  // screen of two pixels to the point.
  const [sharpFor, setSharpFor] = useState('')
  useEffect(() => {
    if (loading || sharpFor === shownKey) return
    const id = window.setTimeout(() => setSharpFor(shownKey), FADED_IN)
    return () => window.clearTimeout(id)
  }, [loading, shownKey, sharpFor])
  // While something is dragged or a value scrubbed (a door's angle, the opacity of the levels seen
  // through), drawn at every step as large as shown too, and twice as large once let go: drawn
  // twice as large, a step took four times as long, and the value fell behind the pointer.
  const gesture = useStore((s) => s.base !== null || s.scrubbing)
  // Drawn by the processor, without a graphics card (`drawnBySoftware`): as large as shown, still or
  // not, a picture twice as large taking seconds there, and nothing on the screen moving meanwhile.
  const sharp = !moving && !gesture && sharpFor === shownKey && ready && !drawer.current?.software
  const later = useNextFrame()
  useEffect(() => {
    // Not before its eye is placed, but on a page with nothing to frame.
    if (!active || !ready || !warm || !seen || put.solids === null || (!eye3 && hits.length > 0) || size.width < 1 || size.height < 1) return later(null)
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    const scale = Math.min(ratio * (sharp ? 2 : 1), MOST_PIXELS / size.width)
    later(() => {
      const view = drawer.current
      if (!view) return
      view.setSun(cameraSun(seen.doc, camera))
      view.setDusk(dusk)
      span('views: drawn', () => view.render(camera, drawnAs, size.width * scale, size.height * scale, Math.max(1, Math.floor(scale))))
      // Drawn whole: the loader goes.
      if (done) setDrawnFor(shownKey)
    })
  }, [active, ready, warm, seen, put, camera, drawnAs, dusk, size, sharp, lit, sheets, eye3 !== null, hits.length > 0, done, shownKey])

  /*
   * Clicked, it selects what is under the pointer. Dragged, it turns round what the middle of the
   * view shows or moves, as the bar says; the middle button, or the left one and Shift, moves.
   */
  const grab = useRef<{ x: number; y: number; camera: Camera; moving: boolean; moved: boolean; pivot: Point3; held: Point3 } | null>(null)
  const press = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    // Walking, the pointer looks round as it moves: a press does nothing.
    if (walk.walking) return e.preventDefault()
    const movingNow = e.button === 1 || (e.button === 0 && e.shiftKey)
    if (e.button !== 0 && !movingNow) return
    // The middle button would otherwise start the browser's scrolling by the pointer.
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const rect = e.currentTarget.getBoundingClientRect()
    const aspect = rect.width / Math.max(1, rect.height)
    // What is under the pointer, the ground included, which a turn goes round and a move keeps under
    // it; nothing there, what the middle shows.
    const pivot = pointAt(camera, hits, (e.clientX - rect.left) / Math.max(1, rect.width), (e.clientY - rect.top) / Math.max(1, rect.height), aspect, shows) ?? pivotOf(camera, shows, hits, aspect)
    const held = pivot
    grab.current = { x: e.clientX, y: e.clientY, camera, moving: movingNow || drag === 'pan', moved: false, pivot, held }
    if (movingNow) setHeld('pan')
  }
  const dragTo = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (walk.walking) return walk.hover(e)
    const from = grab.current
    const rect = e.currentTarget.getBoundingClientRect()
    if (!from || rect.width < 1 || rect.height < 1) return
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y]
    if (!from.moved && Math.hypot(dx, dy) < CLICK) return
    if (!from.moved) e.currentTarget.classList.add(from.moving ? 'moving' : 'dragging')
    from.moved = true
    // Moved, what was under the pointer goes along with it, as far ahead as it is (what the middle
    // showed set the pace, so that a drag over something far barely moved it); turned, it follows the
    // pointer: dragged to the right, it turns to the right.
    const mm = (2 * depthOf(from.camera, from.held) * Math.tan((fovOf(from.camera) * Math.PI) / 360)) / rect.width
    eye.show(from.moving ? panned(from.camera, -dx * mm, dy * mm) : orbited(from.camera, from.pivot, dx * ORBIT_ACROSS, dy * ORBIT_UP))
  }
  const release = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.classList.remove('moving', 'dragging')
    setHeld(null)
    const from = grab.current
    grab.current = null
    if (!from || from.moved || from.moving || e.type !== 'pointerup') return
    pick(e)
  }
  /** Selects what is under the pointer, the plan's own object (nothing where nothing is, or what is locked). */
  const pick = (e: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>) => {
    const rect = canvas.current?.getBoundingClientRect()
    const hit = solids && rect && rect.width >= 1 && rect.height >= 1 ? solidAt(solids, camera, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, rect.width / rect.height) : null
    const now = useStore.getState().doc
    const node = hit ? now.nodes[hit.solid.node] : undefined
    select(node && !isLocked(now, node) ? [node.id] : [])
  }
  /** A right-click opens the menu of what is under the pointer, as on the plan. */
  const openMenu = (e: ReactMouseEvent<HTMLElement>) => {
    e.preventDefault()
    if (walk.walking) return
    pick(e)
    useStore.setState({ contextMenu: { x: e.clientX, y: e.clientY }, menuPoint: null })
  }

  // The wheel goes towards what is under the pointer or back from it, by a share of how far that is
  // (of how far the building was, steps stayed long close to a room); with Ctrl, or pinched on a
  // touchpad, it changes the lens.
  const latest = useRef({ camera, shows, hits, walking: walk.walking, lens: walk.lens })
  latest.current = { camera, shows, hits, walking: walk.walking, lens: walk.lens }
  useEffect(() => {
    const element = holder.current
    if (!element) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      // The eye as the last turn of the wheel left it: several turns come before the view is drawn again, and from the camera drawn, all but the last were lost.
      const { shows: around, hits: seen, walking, lens } = latest.current
      const now = eye.now()
      if (grab.current) return
      const step = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1)
      // Walking, the keys walk: the wheel changes the lens, and never flies the walker off its floor.
      if (walking) return lens(step)
      if (e.ctrlKey) eye.show({ ...now, fov: Math.round(Math.min(150, Math.max(10, fovOf(now) * Math.exp(step * LENS_PER_PIXEL))) * 10) / 10 })
      else {
        const rect = element.getBoundingClientRect()
        if (rect.width < 1 || rect.height < 1) return
        eye.show(zoomedAt(now, seen, around, (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height, rect.width / rect.height, -step * WALK_PER_PIXEL))
      }
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  return (
    <div ref={holder} hidden={!active} className={`stage-3d${walk.walking ? ' walking' : ''}${loading ? ' loading' : ''}`} onContextMenu={openMenu}>
      {failed ? (
        <p className="hint warning">{t('This computer cannot draw the view: its graphics (WebGL) are not available.')}</p>
      ) : (
        <canvas
          ref={canvas}
          title={walk.walking ? undefined : t('Click to select · drag to turn round or move, as the bar says · middle button: move · wheel: come nearer')}
          onPointerDown={press}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onPointerMove={dragTo}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onPointerLeave={walk.leave}
        />
      )}
      {loading && <Loader share={most.current.share} words={t(step.words)} />}
      {!loading && active && (raising || building || !sheetsDone) && <Loader share={share} words={t(step.words)} compact />}
      {!loading && active && done && hits.length === 0 && <Nothing />}
      {active && !walk.walking && (
        <NavBar className="stage-nav" doing={doing} setDrag={setDrag} zoom={walkBy} seeAll={seeAll} stickman={walk.stickman(() => canvas.current?.getBoundingClientRect())}>
          <hr />
          <button type="button" className="icon-button" title={t('Keep this view: a 3D view on the plan, to print')} aria-label={t('Keep this view: a 3D view on the plan, to print')} onClick={() => keepThisView(size)}>
            <ViewpointIcon size={16} />
          </button>
        </NavBar>
      )}
      {active && walk.walking && (
        <WalkingBar
          camera={camera}
          eye={eye}
          down={walk.down}
          // Kept where it walked to, as a 3D view on the plan; the walk ends there, not back where it began.
          onKeep={() => {
            walk.stay()
            keepThisView(size)
          }}
          keepTitle={t('Keep this view: a 3D view on the plan, to print')}
          onStop={walk.stop}
          className="stage-nav"
        />
      )}
      {active && gauge && !loading && !walk.walking && page && hits.length > 0 && <LevelLadder doc={doc} page={page.id} current={drawnLevel} spread={spread} box={shows} camera={camera} width={size.width} height={size.height} hidden={leftOut} />}
      {/* The proposal previewed, the speakers at work and their notes, where the 3D shows them. */}
      {active && !loading && size.width > 0 && <AssistantLayer3D project={(x, y, h) => drawer.current?.project(x, y, h) ?? null} width={size.width} height={size.height} camera={camera} />}
      <WalkEdge edge={walk.edge} />
      {walk.carried && <Carried carried={walk.carried} width={size.width} height={size.height} />}
    </div>
  )
}

/**
 * What the 3D says when it has nothing to show: a plan of lines, text or a page left empty raises
 * nothing. Said once it is made, in its middle, rather than by a 3D switch greyed out beforehand,
 * which could only know by raising the plan at every change, and whose reason a hover alone shows.
 */
function Nothing() {
  const drawWalls = () => {
    show3d(false)
    setTool('wall')
  }
  return (
    <div className="stage-empty">
      <p className="stage-empty-title">{t('Nothing to see in 3D yet')}</p>
      <p>{t('Walls, floors, roofs, stairs and objects from the library stand up here as you draw them on the plan.')}</p>
      <button type="button" className="pill" onClick={drawWalls}>
        {t('Draw walls')}
      </button>
    </div>
  )
}

/**
 * How far the 3D has got being made:a cube turning over a bar, and what it is doing; `compact`, a
 * thin bar along its top alone, while what it shows is made again (shown only when that takes long).
 */
function Loader({ share, words, compact = false }: { share: number; words: string; compact?: boolean }) {
  return (
    <div className={`stage-loader${compact ? ' compact' : ''}`} role="progressbar" aria-label={t('Making the 3D')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} aria-valuetext={words}>
      {!compact && (
        <div className="loader-cube" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      <div className="loader-bar">
        <i style={{ width: `${Math.round(share * 1000) / 10}%` }} />
      </div>
      {!compact && <p>{words}</p>}
    </div>
  )
}

