import { buildingsOf, eyeHeightOf, fovOf, levelsShown, lookedAt, lookOf, pageOf, pitchOf, rootOf, solidAt, storeysOf, type Camera, type Document, type Op, type Solid } from '@opencalque/core'
import { Camera as ViewpointIcon, ChevronsLeft, ChevronsRight, Eye, Mouse, PersonStanding, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { t } from '../i18n'
import { apply, commit, preview, useStore } from '../store'
import { formatLength, parseLength } from '../units'
import { lookAcross, looked, meetsLevel, obstaclesOf, rayAt, walked, type WayBack } from './eye'
import { cornersOf } from './sheets'
import { levelsLeftOut } from './storeys'

/*
 * Walking through the building in a 3D view (#92, built with #99 by the owner's choice): the
 * viewpoint is the walker. The stickman of the view's bar, clicked, is taken up: it dangles over the
 * pointer, the ring where it would land drawn on the floor under it, and a second click puts it down
 * on that floor, the viewpoint standing there, looking at that level (`page`) when it is another
 * (the owner's choice: a click that walked at once felt like a drag and drop gone off by itself).
 * Dragged there, button held, it is put down where the button is let go. Clicked again on its
 * button, it walks from where the viewpoint stands. Escape, or a click off every floor, lets it go.
 * Escape, or the walking bar's way back, stops walking and puts the view back where it was before
 * (the owner's choice); the bar's pin keeps where it walked to (`stay`), as does leaving the view.
 * The pointer looks round as it moves over the view, no button held,
 * and keeps turning at a side, brought back from which it turns nothing until the middle (`lookAcross`); the keys where W, A, S, D are (Z, Q, S, D on a French keyboard) and
 * the arrows walk, Shift faster; the wheel takes a longer or a wider lens, never moving the walker;
 * the walls of its level stop it and the doors let it through. Each
 * pause is a step of undo: where it stops is where the viewpoint stays. Escape, or the bar's button,
 * stops walking. While walking the view takes those keys before the commands, whose keys W, A, S and
 * D are too, but never from a field being typed in.
 */

/** How fast someone walks, in mm a second, and how many times faster with Shift. */
const WALK_SPEED = 1400
const RUN = 2.5
/** How high the eyes of someone put down to walk are over their floor, in mm; and the lowest and highest they may be set to. */
const WALK_EYES = 1600
const MOST_EYES = [300, 3000] as const
/** How wide the ring where the stickman would land is, in mm from its middle: a little wider than a person. */
const LANDING = 400
/**
 * How many degrees the head turns as the pointer crosses the whole view; the share of the view at
 * each side where it keeps turning, and how fast at the very edge, in degrees a second. It turns
 * faster the further out the pointer is, slowly at first (the owner's choice: 90 a second at the edge
 * was too slow).
 */
const LOOK_ACROSS = 180
const EDGE = 0.08
const EDGE_TURN = 200
/** How far into a side the pointer is, -1 at the left edge to 1 at the right one, 0 out of both: the share of the fastest turn is its square. */
export function edgeOf(at: number | null): number {
  if (at === null) return 0
  if (at < EDGE) return -Math.min(1, 1 - Math.max(0, at) / EDGE)
  if (at > 1 - EDGE) return Math.min(1, (at - (1 - EDGE)) / EDGE)
  return 0
}
/** How much a pixel of the wheel changes the lens while walking (as Ctrl and the wheel do out of it), and the widest and longest it takes, in degrees across. */
const LENS_PER_PIXEL = 0.002
const MOST_LENS = [10, 150] as const
/** How long the walker is still before where it went is one step of undo, in ms. */
const PAUSE = 400
/** The keys a walker walks with, by where they are on the keyboard (`KeyboardEvent.code`): W, A, S, D are Z, Q, S, D on a French one. */
const WALK_KEYS = { ahead: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], faster: ['ShiftLeft', 'ShiftRight'] }
const walkKeys = new Set(Object.values(WALK_KEYS).flat())

/** A camera as a viewpoint keeps it, rounded to the mm and the tenth of a degree, its eye never under its floor. */
export function cameraPatch(camera: Camera): Record<string, unknown> {
  const pitch = Math.round(pitchOf(camera) * 10) / 10
  return {
    a: { x: Math.round(camera.a.x), y: Math.round(camera.a.y) },
    b: { x: Math.round(camera.b.x), y: Math.round(camera.b.y) },
    eyeHeight: Math.max(0, Math.round(eyeHeightOf(camera))),
    pitch: pitch === 0 ? null : Math.max(-60, Math.min(60, pitch)),
    ...(camera.fov !== undefined ? { fov: camera.fov } : {}),
  }
}

/**
 * Where a 3D view's eye is kept, and how it is moved: a viewpoint of the drawing (`viewpointEye`),
 * each move a step of undo, or the page's 3D (`Stage3D`), moved as the plan is panned.
 */
export interface Eye {
  /** The camera as it is now, steps shown and not yet kept included. */
  now(): Camera
  /** `to` shown at once; false when it cannot be. */
  show(to: Camera): boolean
  /** What was shown kept. */
  keep(): void
  /** `to` shown and kept at once, looking at `level` when given (its height over that level's floor). */
  put(to: Camera, level?: string): void
}

/** The eye of the viewpoint `id`: each move previewed, kept as a step of undo. */
export function viewpointEye(id: string, fallback: Camera): Eye {
  const now = (): Camera => {
    const node = useStore.getState().doc.nodes[id]
    return node?.type === 'camera' ? node : fallback
  }
  return {
    now,
    show: (to) => preview([{ op: 'update_node', id, patch: cameraPatch(to) } as Op]),
    keep: () => commit(),
    put: (to, level) => {
      const doc = useStore.getState().doc
      const own = rootOf(doc, now().parent)?.id
      apply([{ op: 'update_node', id, patch: { ...cameraPatch(to), ...(level !== undefined ? { page: level === own ? null : level } : {}) } } as Op])
    },
  }
}

/** The levels a view shows (a plan of a page without levels, alone), each with its floor as the view raises it. */
function storeysSeen(doc: Document, camera: Camera): { id: string; base: number }[] {
  const root = rootOf(doc, lookedAt(doc, camera))
  if (!root) return []
  const all = storeysOf(doc, root.id, levelsLeftOut(doc, camera), levelsShown(camera).spread)
  const levels = all.filter(({ id }) => doc.nodes[id]?.type === 'level')
  return levels.length > 0 ? levels : all
}

/** The floor under the stickman as it is carried, and the ring where it would land, in pixels of the frame. */
interface Carried {
  x: number
  y: number
  ring: string | null
}

/**
 * Walking in the view of `camera`: whether it walks, the stickman carried, and what the frame hands
 * it (the pointer over the view, the bar's stickman). `canvas` is the view's, `hits` what it shows,
 * `project` where a point of the drawing is in the picture.
 */
export function useWalking(props: { camera: Camera; eye: Eye; entered: boolean; solids: Solid[] | null; hits: Solid[]; canvas: RefObject<HTMLCanvasElement | null>; project: (x: number, y: number, h: number) => { u: number; v: number } | null }) {
  const { camera, entered } = props
  const eye = () => latest.current.eye
  const [walking, setWalking] = useState(false)
  /** The walk keys held, to light them in the walking bar. */
  const [down, setDown] = useState<ReadonlySet<string>>(new Set())
  /** Where the view was before it walked, and the level it looked at: Escape puts it back there. */
  const before = useRef<{ camera: Camera; level: string | undefined } | null>(null)
  const remember = () => {
    const camera = eye().now()
    before.current = { camera, level: lookedAt(useStore.getState().doc, camera) ?? undefined }
  }
  const [carried, setCarried] = useState<Carried | null>(null)
  const pending = useRef<number | null>(null)
  /** Where the pointer is across the view (0 at its left, 1 at its right), null when it is out of it. */
  const aim = useRef<number | null>(null)
  /** How far into a side of the view the pointer is (`edgeOf`), by tenths: the view shades that side. */
  const [edge, setEdge] = useState(0)
  /** The pointer on its way back from a side, where a move towards the middle turns nothing (`lookAcross`). */
  const wayBack = useRef<WayBack | null>(null)
  const latest = useRef(props)
  latest.current = props

  /** The viewpoint put where `to` is, at once, and kept as a step of undo once it has been still a moment. */
  const move = (to: Camera) => {
    if (!eye().show(to)) return
    window.clearTimeout(pending.current ?? undefined)
    pending.current = window.setTimeout(settle, PAUSE)
  }
  const settle = () => {
    // Only its own steps: never another gesture's, under way.
    if (pending.current === null) return
    window.clearTimeout(pending.current)
    pending.current = null
    eye().keep()
  }
  /** Stops walking: `back`, the view put back where it was before it walked; else left where it walked to. */
  const stop = (back: boolean) => {
    settle()
    aim.current = null
    wayBack.current = null
    setEdge(0)
    const was = before.current
    before.current = null
    if (back && was) eye().put(was.camera, was.level)
    setWalking(false)
  }
  /** Walks from where the viewpoint stands: its eyes at a person's height if they were not, looking level if it looked steeply. */
  const start = () => {
    settle()
    remember()
    const now = eye().now()
    const eyes = eyeHeightOf(now)
    const tilt = pitchOf(now)
    if (eyes < MOST_EYES[0] || eyes > MOST_EYES[1] || Math.abs(tilt) > 20) eye().put({ ...now, eyeHeight: eyes < MOST_EYES[0] || eyes > MOST_EYES[1] ? WALK_EYES : eyes, pitch: Math.abs(tilt) > 20 ? undefined : tilt || undefined })
    setWalking(true)
  }
  // Gone out of the view, or its viewpoint gone: walking stops.
  useEffect(() => {
    if (walking && !entered) stop(false)
  }, [entered, walking])
  useEffect(() => () => window.clearTimeout(pending.current ?? undefined), [])

  // What stops the walker: the walls of the level it looks at (its floor at 0 in what the view raises), shown or not.
  const obstacles = useRef<ReturnType<typeof obstaclesOf>>([])
  useEffect(() => {
    if (!walking || !props.solids) return
    const doc = useStore.getState().doc
    const root = rootOf(doc, lookedAt(doc, camera))?.id
    obstacles.current = obstaclesOf(
      props.solids.filter((solid) => rootOf(doc, solid.node)?.id === root),
      0,
    )
  }, [walking, props.solids, camera.page])

  // The keys, held, walk every frame; taken before the commands, but never from a field being typed in.
  useEffect(() => {
    if (!walking) return
    const held = new Set<string>()
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]') !== null
    const onDown = (e: KeyboardEvent) => {
      if (typing(e)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        stop(true)
        return
      }
      if (!walkKeys.has(e.code) || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!held.has(e.code)) {
        held.add(e.code)
        setDown(new Set(held))
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (!held.delete(e.code)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      setDown(new Set(held))
    }
    const onBlur = () => {
      held.clear()
      setDown(new Set())
    }
    // A press in the view, or starting to walk, takes the focus out of a field (the eye height of the
    // walking bar, a field of Properties): the view's presses keep it, and the keys would type there
    // instead of walking (the owner's report).
    const field = () => {
      const now = document.activeElement
      return now instanceof HTMLElement && now.closest('input, textarea, select, [contenteditable]') ? now : null
    }
    const onPress = (e: PointerEvent) => {
      if (e.target instanceof Node && props.canvas.current?.contains(e.target)) field()?.blur()
    }
    field()?.blur()
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    window.addEventListener('blur', onBlur)
    const any = (codes: string[]) => (codes.some((code) => held.has(code)) ? 1 : 0)
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(now: number) {
      const seconds = Math.min(0.1, (now - last) / 1000)
      last = now
      const [ahead, right] = [any(WALK_KEYS.ahead) - any(WALK_KEYS.back), any(WALK_KEYS.right) - any(WALK_KEYS.left)]
      // The pointer at a side of the view keeps turning that way, faster the nearer the edge.
      const deep = edgeOf(aim.current)
      const side = Math.sign(deep) * deep * deep
      if (ahead !== 0 || right !== 0 || side !== 0) {
        let to: Camera | undefined = eye().now()
        if (to && side !== 0) to = looked(to, side * EDGE_TURN * seconds, 0)
        if (to && (ahead !== 0 || right !== 0)) {
          const step = (WALK_SPEED * (any(WALK_KEYS.faster) ? RUN : 1) * seconds) / Math.hypot(ahead, right)
          to = walked(to, ahead * step, right * step, obstacles.current)
        }
        if (to) move(to)
      }
      frame = requestAnimationFrame(tick)
    })
    return () => {
      setDown(new Set())
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointerdown', onPress, true)
    }
  }, [walking])

  /**
   * The pointer over the view while walking: the head follows it, no button held, as a game's does,
   * the pointer seen and free to leave the view for a panel (the owner's choice: a click that captured
   * the mouse kept it until Escape, a drag had to be held). Across the whole view, it turns half round.
   */
  const hover = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return
    aim.current = (e.clientX - rect.left) / rect.width
    const deep = edgeOf(aim.current)
    setEdge(Math.round(deep * 10) / 10)
    // Brought back from a side, towards the middle, it turns nothing: the view is turned as wanted.
    const { share, back } = lookAcross(wayBack.current, aim.current, e.movementX, Math.sign(deep))
    wayBack.current = back
    const now = eye().now()
    const degrees = LOOK_ACROSS / rect.width
    if (now && (e.movementX * share !== 0 || e.movementY !== 0)) move(looked(now, e.movementX * share * degrees, -e.movementY * degrees))
  }
  const leave = () => {
    aim.current = null
    setEdge(0)
  }
  /**
   * The wheel while walking: a longer lens turned away from the walker (up), a wider one towards them
   * (down), as Ctrl and the wheel do out of walking. It never moves the walker off their floor.
   * `step` is how far it turned, in pixels.
   */
  const lens = (step: number) => {
    const now = eye().now()
    const fov = Math.round(Math.min(MOST_LENS[1], Math.max(MOST_LENS[0], fovOf(now) * Math.exp(step * LENS_PER_PIXEL))) * 10) / 10
    if (fov !== fovOf(now)) move({ ...now, fov })
  }

  /** The floor under a point of the screen, and where on it: what is seen there, and the floor of its level, else none. */
  const floorUnder = (x: number, y: number): { level: string; base: number; at: { x: number; y: number } } | null => {
    const { canvas, hits } = latest.current
    const rect = canvas.current?.getBoundingClientRect()
    if (!rect || rect.width < 1 || rect.height < 1) return null
    const [u, v, aspect] = [(x - rect.left) / rect.width, (y - rect.top) / rect.height, rect.width / rect.height]
    if (u < 0 || u > 1 || v < 0 || v > 1) return null
    const doc = useStore.getState().doc
    const now = eye().now()
    const storeys = storeysSeen(doc, now)
    const page = pageOf(doc, lookedAt(doc, now))
    // A thin slab on each floor, over each building, only to find where the stickman is dropped.
    const areas = page ? buildingsOf(doc, page.id) : []
    const slabs = storeys.flatMap(({ id, base }) => areas.map((area): Solid => ({ node: id, role: 'object', outline: cornersOf({ minX: area.minX - 1500, minY: area.minY - 1500, maxX: area.maxX + 1500, maxY: area.maxY + 1500 }), bottom: base - 1, top: base })))
    const hit = solidAt([...hits, ...slabs], now, u, v, aspect)
    if (!hit) return null
    const of = (id: string) => storeys.find((one) => one.id === id) ?? storeys.find((one) => one.id === rootOf(doc, id)?.id)
    const floor = of(hit.solid.node)
    if (!floor) return null
    // On a floor (or what lies on it, a room's floor), where it was found. On a wall or an object, at
    // its foot, on the side the eye is, a person's width out from it: the floor behind it, where the
    // line from the eye meets that floor, cannot be seen, and a ring drawn there lay over the wall,
    // under the pointer, on no floor (the owner's report).
    if (hit.solid.node === floor.id || hit.height - floor.base < 100) {
      const at = hit.solid.node === floor.id ? hit.at : meetsLevel(rayAt(now, u, v, aspect), floor.base)
      return at ? { level: floor.id, base: floor.base, at } : null
    }
    const [dx, dy] = [now.a.x - hit.at.x, now.a.y - hit.at.y]
    const away = Math.hypot(dx, dy)
    const out = away > 1 ? Math.min(LANDING * 1.25, away) / away : 0
    return { level: floor.id, base: floor.base, at: { x: hit.at.x + dx * out, y: hit.at.y + dy * out } }
  }
  /** The stickman carried to the pointer: the ring where it would land, as wide as a person, lying on that floor as the view shows it. */
  const carry = (e: { clientX: number; clientY: number }, frame: DOMRect) => {
    const target = floorUnder(e.clientX, e.clientY)
    const { project } = latest.current
    const ring = target
      ? Array.from({ length: 24 }, (_, i) => {
          const turn = (i / 24) * 2 * Math.PI
          return project(target.at.x + Math.cos(turn) * LANDING, target.at.y + Math.sin(turn) * LANDING, target.base + 2)
        })
      : []
    const spot = ring.length > 0 && ring.every((p) => p !== null) ? ring.map((p) => `${p!.u * frame.width},${p!.v * frame.height}`).join(' ') : null
    setCarried({ x: e.clientX - frame.left, y: e.clientY - frame.top, ring: spot })
    return target
  }
  /** Put down on `target`: the viewpoint stands there, looking at its level, its eyes at a person's height, looking level the way it looked. */
  const land = (target: { level: string; at: { x: number; y: number } }) => {
    remember()
    const now = eye().now()
    const look = lookOf(now) ?? { x: 0, y: -1 }
    const a = { x: Math.round(target.at.x), y: Math.round(target.at.y) }
    eye().put({ ...now, a, b: { x: Math.round(a.x + look.x * 1000), y: Math.round(a.y + look.y * 1000) }, eyeHeight: WALK_EYES, pitch: undefined }, target.level)
    setWalking(true)
  }
  // Escape lets the stickman go: nothing walks. So does leaving the view.
  useEffect(() => {
    if (!carried) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      letGo()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [carried !== null])
  useEffect(() => {
    if (!entered && carriedRef.current) letGo()
  }, [entered])

  /** Where the stickman was pressed, while the button is held on it; and whether it is held up by a click, following the pointer with no button held. */
  const pressed = useRef<{ x: number; y: number } | null>(null)
  const [held, setHeld] = useState(false)
  /** The bar's stickman, and where its view is on the screen: handed by the bar each time it is drawn. */
  const button = useRef<HTMLElement | null>(null)
  const frameOf = useRef<() => DOMRect | undefined>(() => undefined)
  const letGo = () => {
    pressed.current = null
    setHeld(false)
    setCarried(null)
  }

  // Taken up by a click: it follows the pointer anywhere, and the next press puts it down, on the
  // floor under it, or walks from where the view stands when it is its own button. That press does
  // nothing else: it neither turns the view nor presses a button of the bar.
  useEffect(() => {
    if (!held) return
    const onMove = (e: PointerEvent) => {
      const box = frameOf.current()
      if (box) carry(e, box)
    }
    const swallow = (e: MouseEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const onPress = (e: PointerEvent) => {
      // This press, its release and the click they make: none reaches what is under the pointer.
      swallow(e)
      window.addEventListener('click', swallow, true)
      const released = (up: PointerEvent) => {
        swallow(up)
        window.removeEventListener('pointerup', released, true)
        window.setTimeout(() => window.removeEventListener('click', swallow, true))
      }
      window.addEventListener('pointerup', released, true)
      const box = frameOf.current()
      const onButton = e.target instanceof Node && button.current?.contains(e.target)
      const target = e.button === 0 && !onButton && box ? carry(e, box) : null
      letGo()
      if (e.button !== 0) return
      if (onButton) start()
      else if (target) land(target)
    }
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerdown', onPress, true)
    return () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerdown', onPress, true)
    }
  }, [held])

  /** The bar's stickman: clicked, it is taken up and a second click puts it down; dragged onto a floor of the view, put down where it is let go. */
  const stickman = (frame: () => DOMRect | undefined) => {
    frameOf.current = frame
    return {
      'aria-pressed': held,
      onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        button.current = e.currentTarget
        e.currentTarget.setPointerCapture(e.pointerId)
        pressed.current = { x: e.clientX, y: e.clientY }
        const box = frame()
        if (box) carry(e, box)
      },
      onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => {
        const box = frame()
        if (pressed.current && box && carriedRef.current) carry(e, box)
      },
      onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => {
        const box = frame()
        const from = pressed.current
        pressed.current = null
        if (!carriedRef.current || !box || !from) return
        // Let go where it was pressed: a click, which takes it up until the next one.
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) <= 4) return setHeld(true)
        const target = carry(e, box)
        letGo()
        if (target) land(target)
      },
      onPointerCancel: () => {
        if (!held) letGo()
      },
    }
  }
  const carriedRef = useRef(carried)
  carriedRef.current = carried

  return { walking, down, edge: walking ? edge : 0, start, stop: () => stop(true), stay: () => stop(false), hover, leave, lens, carried, stickman }
}

/**
 * The side of the view the pointer is in while walking, where the head keeps turning: shaded from
 * that edge, the deeper the pointer, the stronger, with the way it turns (the owner's choice).
 */
export function WalkEdge({ edge }: { edge: number }) {
  if (edge === 0) return null
  const Way = edge < 0 ? ChevronsLeft : ChevronsRight
  return (
    <div className={`view-walk-edge ${edge < 0 ? 'left' : 'right'}`} style={{ width: `${EDGE * 100}%`, opacity: 0.35 + 0.65 * Math.abs(edge) }} aria-hidden>
      <Way size={22} />
    </div>
  )
}

/** The person carried, dangling over the pointer, and the ring where it would land. */
export function Carried({ carried, width, height }: { carried: Carried; width: number; height: number }) {
  return (
    <>
      {carried.ring && (
        <svg className="view-landing" width={width} height={height} aria-hidden>
          <polygon points={carried.ring} />
        </svg>
      )}
      <div className={`view-carried${carried.ring ? ' over-floor' : ''}`} style={{ left: carried.x, top: carried.y }} aria-hidden>
        <PersonStanding size={32} />
      </div>
    </>
  )
}

/** The bar while walking: what the keys and the mouse do, drawn as keys, how high the eyes are, keeping the view, and the way back. */
export function WalkingBar({ camera, eye, down, onKeep, keepTitle, onStop, className }: { camera: Camera; eye: Eye; down: ReadonlySet<string>; onKeep: () => void; keepTitle: string; onStop: () => void; className?: string }) {
  const names = useKeyNames()
  return (
    <div className={`floating-bar view-nav${className ? ` ${className}` : ''}`} role="toolbar" aria-label={t('Walking')}>
      <span className="view-walk-mark" title={t('Walking')}>
        <PersonStanding size={18} />
      </span>
      <WalkKeys names={names} down={down} />
      <hr />
      <WalkEyes camera={camera} eye={eye} />
      <hr />
      <button type="button" className="icon-button" title={keepTitle} aria-label={keepTitle} onClick={onKeep}>
        <ViewpointIcon size={16} />
      </button>
      <button type="button" className="icon-button" title={t('Stop walking: back to where the view was (Esc)')} aria-label={t('Stop walking: back to where the view was (Esc)')} onClick={onStop}>
        <Undo2 size={16} />
      </button>
    </div>
  )
}

/**
 * What the mouse and the keys do, drawn as the keys themselves (the owner's choice: a sentence was
 * read, keys are seen; no word under them, to keep the bar low): the mouse to look round, the four
 * where W A S D are (Z Q S D on a French keyboard) to walk, Shift to go faster, Esc to stop, each lit
 * while it is held. The sentence stays as their tooltip, with the arrows that walk too.
 */
function WalkKeys({ names, down }: { names: string[]; down: ReadonlySet<string> }) {
  const lit = (codes: string[]) => (codes.some((code) => down.has(code)) ? ' lit' : '')
  const cap = (codes: string[], name: string, at: string) => (
    <kbd className={`walk-key ${at}${lit(codes)}`}>{name}</kbd>
  )
  const hint = t('Move the mouse to look round · {keys} or the arrows to walk · Shift to go faster · the wheel to zoom · Esc to stop', { keys: names.join(' ') })
  return (
    <div className="view-walk-keys" title={hint} aria-label={hint} role="img">
      <span className="walk-mouse" title={t('Look')}>
        <Mouse size={16} />
      </span>
      <span className="walk-cluster" title={t('Walk')}>
        {cap(WALK_KEYS.ahead, names[0], 'up')}
        {cap(WALK_KEYS.left, names[1], 'left')}
        {cap(WALK_KEYS.back, names[2], 'down')}
        {cap(WALK_KEYS.right, names[3], 'right')}
      </span>
      <span title={t('Faster')}>{cap(WALK_KEYS.faster, t('⇧ Shift'), 'wide')}</span>
      <span title={t('Stop')}>{cap([], t('Esc'), 'wide')}</span>
    </div>
  )
}

/** What the keys are called on this keyboard: Z Q S D on a French one. */
function useKeyNames(): string[] {
  const [names, setNames] = useState(['W', 'A', 'S', 'D'])
  useEffect(() => {
    const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard
    keyboard
      ?.getLayoutMap?.()
      .then((map) => {
        const named = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((code) => map.get(code)?.toUpperCase())
        if (named.every(Boolean)) setNames(named as string[])
      })
      .catch(() => {})
  }, [])
  return names
}

/** How high the walker's eyes are over their floor: the viewpoint's own eye height, in the walking bar (the owner's choice: not a setting of the page). */
function WalkEyes({ camera, eye }: { camera: Camera; eye: Eye }) {
  const height = eyeHeightOf(camera)
  const shown = formatLength(height)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  const set = () => {
    const typed = parseLength(text)
    if (typed !== null && typed >= MOST_EYES[0] && typed <= MOST_EYES[1]) eye.put({ ...eye.now(), eyeHeight: Math.round(typed) })
    else setText(shown)
  }
  return (
    <label className="view-walk-eyes" title={t('How high the eyes of someone walking through the building are over their floor')}>
      <Eye size={15} />
      <input aria-label={t('Eyes')} value={text} onChange={(e) => setText(e.target.value)} onBlur={set} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </label>
  )
}
