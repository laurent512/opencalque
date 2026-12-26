import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { BrickWall, Rows3, Cable, Camera, ChevronDown, Link2, Link2Off, ScanEye, Circle, Hexagon, Component, File, Frame, Group, Image, LayoutDashboard, Lock, LockOpen, MessageSquare, Minus, RulerDimensionLine, Shapes, SeparatorVertical, Spline, Square, SquareDashed, StickyNote, Sun, Table, Tag, Type, type LucideIcon } from 'lucide-react'
import type { Document, Node } from '@opencalque/core'
import { AngleDimension, ConstructionLine, FloorOpening, GridLine, Railing, RadiusDimension, Slab } from './icons'
import { msg, t } from './i18n'
import { registry } from './extensions'
import { setPrefs, usePrefs } from './prefs'
import { collapseHistory, holdEdits, releaseEdits, useStore } from './store'
import { dashIndex, DASHES } from './strokes'
import { formatNumber, parseLength, parseNumber, unitSuffix } from './units'
import { Select } from './Select'
import { Tip } from './Tip'

const TYPE_LABELS: Record<Node['type'], string> = {
  page: msg('Page'),
  component: msg('Component'),
  level: msg('Level'),
  group: msg('Group'),
  line: msg('Line'),
  polyline: msg('Polyline'),
  rect: msg('Rectangle'),
  paper: msg('Paper'),
  mosaic: msg('Mosaic'),
  annotation: msg('Annotation'),
  gridline: msg('Grid line'),
  room: msg('Room'),
  divider: msg('Room divider'),
  slab: msg('Slab'),
  elevation: msg('Elevation'),
  planview: msg('Plan view'),
  autodimensions: msg('Automatic dimensions'),
  camera: msg('Viewpoint'),
  sun: msg('Sun'),
  link: msg('Link'),
  table: msg('Table of quantities'),
  ellipse: msg('Ellipse'),
  text: msg('Text'),
  wall: msg('Wall'),
  dimension: msg('Dimension'),
  radialDimension: msg('Radius dimension'),
  angleDimension: msg('Angle dimension'),
  construction: msg('Construction line'),
  image: msg('Picture'),
  instance: msg('Instance'),
  parametric: msg('Parametric object'),
}

const TYPE_ICONS: Record<Node['type'], LucideIcon> = {
  page: File,
  level: Rows3,
  component: Component,
  group: Group,
  line: Minus,
  polyline: Spline,
  rect: Square,
  paper: StickyNote,
  mosaic: LayoutDashboard,
  annotation: MessageSquare,
  gridline: GridLine,
  room: SquareDashed,
  divider: SeparatorVertical,
  slab: Slab,
  elevation: ScanEye,
  planview: Frame,
  autodimensions: RulerDimensionLine,
  camera: Camera,
  sun: Sun,
  link: Cable,
  table: Table,
  ellipse: Circle,
  text: Type,
  wall: BrickWall,
  dimension: RulerDimensionLine,
  radialDimension: RadiusDimension,
  angleDimension: AngleDimension,
  construction: ConstructionLine,
  image: Image,
  instance: Component,
  parametric: Shapes,
}

/**
 * The small picture that tells kinds of object apart at a glance. Components and their instances are
 * tinted; a tag, though drawn by a component, is shown as a tag, as the toolbar's Tag tool is, untinted.
 */
export function TypeIcon({ node }: { node: Node }) {
  const shut = node.type === 'polyline' && node.closed
  const tag = node.type === 'instance' && node.of !== undefined
  const hole = node.type === 'slab' && node.hole
  const railing = node.type === 'wall' && node.railing === true
  const Icon = shut ? Hexagon : tag ? Tag : hole ? FloorOpening : railing ? Railing : TYPE_ICONS[node.type]
  return (
    <i className={`type-icon ${tag ? 'tag' : node.type}`} title={shut ? t('Polygon') : tag ? t('Tag') : hole ? t('Opening in the floor') : railing ? t('Railing') : t(TYPE_LABELS[node.type])}>
      <Icon size={13} />
    </i>
  )
}

/** The name shown for a node that the user has not named. */
/**
 * What kind of thing a node is, in the person's words, whatever it is called: "Wall", "Door", the
 * name of a component for one of its placements. `also` holds nodes not in `doc` (those a
 * proposal of the assistant adds), where a placement's component may be.
 */
export function kindOf(doc: Document, node: Node, also: Record<string, Node | null> = {}): string {
  if (node.type === 'instance') {
    if (node.of !== undefined) return t('Tag')
    const component = doc.nodes[node.component] ?? also[node.component]
    return component?.name ?? t(TYPE_LABELS.component)
  }
  if (node.type === 'parametric') return t(registry.parametric.get(node.kind)?.label ?? node.kind)
  if (node.type === 'polyline' && node.closed) return t('Polygon')
  if (node.type === 'slab' && node.hole) return t('Opening in the floor')
  if (node.type === 'wall' && node.railing === true) return t('Railing')
  return t(TYPE_LABELS[node.type])
}

export function labelOf(doc: Document, node: Node): string {
  if (node.name) return node.name
  // A sun by its moment, which tells two apart.
  if (node.type === 'sun') return `${t('Sun')} ${node.time}, ${node.date}`
  // A text is known by its first line; a note by its words, when it has some.
  if (node.type === 'text' || (node.type === 'annotation' && node.text.trim())) return node.text.split('\n')[0]
  if (node.type === 'gridline' && node.label.trim()) return t('Grid line {label}', { label: node.label })
  // A tag by what it is the tag of ("Tag D01"), not by the component that draws it.
  if (node.type === 'instance' && node.of !== undefined) {
    const object = doc.nodes[node.of]
    return object ? t('Tag {name}', { name: labelOf(doc, object) }) : t('Tag')
  }
  if (node.type === 'instance') return labelOf(doc, doc.nodes[node.component] ?? node)
  if (node.type === 'parametric') return t(registry.parametric.get(node.kind)?.label ?? node.kind)
  // A link by what it joins: "Switch → Ceiling light".
  if (node.type === 'link') {
    const [from, to] = [doc.nodes[node.from], doc.nodes[node.to]]
    if (from && to && from.type !== 'link' && to.type !== 'link') return `${labelOf(doc, from)} → ${labelOf(doc, to)}`
  }
  // A closed polyline is a polygon: what it is called says which.
  if (node.type === 'polyline' && node.closed) return t('Polygon')
  if (node.type === 'slab' && node.hole) return t('Opening in the floor')
  if (node.type === 'wall' && node.railing === true) return t('Railing')
  return t(TYPE_LABELS[node.type])
}

/**
 * A button that is an icon. `active` and `pressed` light it in the accent colour, as a tool in use;
 * `on` marks a setting of a row that is switched on (locked, hidden), which keeps its icon dark
 * where the row's other icons are light until the pointer comes over them.
 */
export function IconButton(props: { title: string; onClick: () => void; active?: boolean; pressed?: boolean; on?: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      className={`icon-button${props.active || props.pressed ? ' active' : ''}${props.on ? ' on' : ''}`}
      title={props.title}
      aria-label={props.title}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={(e) => {
        e.stopPropagation()
        props.onClick()
      }}
    >
      {props.children}
    </button>
  )
}

/** Text that turns into an input on double-click. */
export function EditableText({ value, onChange, start, onStart }: { value: string; onChange: (value: string) => void; start?: boolean; onStart?: () => void }) {
  const [editing, setEditing] = useState(false)
  // Opened for typing by what made it (a page just added), as a double-click opens it.
  useEffect(() => {
    if (!start) return
    setEditing(true)
    onStart?.()
  }, [start])
  if (!editing) {
    return (
      <span className="editable" title={t('Double-click to rename')} onDoubleClick={() => setEditing(true)}>
        {value}
      </span>
    )
  }
  return (
    <input
      className="inline-input"
      autoFocus
      defaultValue={value}
      onFocus={(e) => e.target.select()}
      onBlur={(e) => {
        setEditing(false)
        const next = e.target.value.trim()
        if (next && next !== value) onChange(next)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.value = value
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
      }}
    />
  )
}

/** A labelled input that commits on Enter or blur, so half-typed values never reach the document. */
/** Millimetres a length changes by for each pixel it is dragged. */
const LENGTH_STEP = 10

/**
 * Lets a number be changed by holding Alt and dragging sideways on its field: right for more, left
 * for less, Shift for ten times faster. `read` gives the number as it is now (null when there is
 * none to start from) and `write` is called with each new one. With `snap`, the number starts from
 * the nearest multiple of it, so that the steps land on whole values. However far the drag goes,
 * it is one gesture (`holdEdits`) and one step to undo; it is written at most once a frame. Once the
 * pointer leaves the window, it is locked (`requestPointerLock`), hidden and held where it was: the
 * drag goes on past the edge of the window and of the screen, as far as the hand goes.
 */
export function scrub(read: () => number | null, write: (value: number) => void, step = 1, min = -Infinity, snap?: number) {
  return {
    // Marked, so that every field dragged so shows it while Alt is held (`watchScrubKey`).
    'data-scrub': '',
    onPointerDown(e: React.PointerEvent<HTMLInputElement>) {
      const now = read()
      if (!e.altKey || e.button !== 0 || now === null || !Number.isFinite(now)) return
      const start = snap ? Math.round(now / snap) * snap : now
      // No caret and no text selection: this press is a drag on the number.
      e.preventDefault()
      const input = e.currentTarget
      input.blur()
      input.setPointerCapture(e.pointerId)
      // How far it has gone: from where the pointer is, until it leaves the window; then it is locked,
      // and stays put and says only how far it moved (`movementX`). Locked only then, not from the
      // press: what a locked pointer says of its moves is less sure than where it is (moves made by a
      // program, as tests make them, come out as jumps to and from the middle of the window on Linux),
      // and a drag within the window needs no lock. Locked on the page, not on the field, which the
      // value may make anew and so let go of it. Where it is let go all the same (Escape), the next
      // move counts as far as it moved, then from where it is again.
      let dx = 0
      let lastX: number | null = e.clientX
      const held = document.body
      const locked = () => document.pointerLockElement === held
      const lockChanged = () => {
        lastX = null
      }
      document.addEventListener('pointerlockchange', lockChanged)
      let asked = false
      const lock = () => {
        asked = true
        try {
          const lockAsked = held.requestPointerLock() as unknown
          if (lockAsked instanceof Promise) lockAsked.catch(() => {})
        } catch {
          // Refused (a page in a frame, a browser that has none): the drag stops at the edge of the screen.
        }
      }
      // A gesture, as a drag on the canvas: what waits for an edit to be over waits until it is let go.
      holdEdits()
      let last = now
      // The value the pointer is at, written once a frame: however fast it moves, and however long
      // the drawing takes to follow, the values in between are let go rather than queued, so the
      // drawing never falls behind the pointer.
      let pending: number | null = null
      let frame = 0
      const flush = () => {
        frame = 0
        if (pending === null) return
        const value = pending
        pending = null
        write(value)
      }
      const move = (m: PointerEvent) => {
        if (m.pointerId !== e.pointerId) return
        dx += locked() || lastX === null ? m.movementX : m.clientX - lastX
        lastX = locked() ? null : m.clientX
        if (!asked && !locked() && (m.clientX <= 0 || m.clientX >= window.innerWidth - 1)) lock()
        const next = Math.max(min, Math.round((start + Math.round(dx) * step * (m.shiftKey ? 10 : 1)) * 1e6) / 1e6)
        if (next === last) return
        last = next
        pending = next
        if (!frame) frame = requestAnimationFrame(flush)
      }
      const end = (up: PointerEvent) => {
        if (up.pointerId !== e.pointerId) return
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        document.removeEventListener('pointerlockchange', lockChanged)
        if (locked()) document.exitPointerLock()
        // Where it was let go is written, before the gesture ends.
        if (frame) cancelAnimationFrame(frame)
        flush()
        releaseEdits()
      }
      // On the window: the value may make the field anew (one that followed its level no longer does),
      // and a drag heard by the box that was pressed stopped there.
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    },
  }
}

/**
 * An opacity from 0 to 1, as a slider and the percentage it is at (or "Mixed" when the objects
 * selected do not agree). Each position is written as the slider moves, so the drawing follows it;
 * however far it moves in one press, it is one step to undo.
 */
export function OpacitySlider({ value, onChange }: { value: number | undefined; onChange: (value: number) => void }) {
  const percent = Math.round((value ?? 1) * 100)
  return (
    <div className="opacity-slider">
      <input
        className="color-alpha"
        type="range"
        min={0}
        max={100}
        value={percent}
        aria-label={t('Opacity')}
        onPointerDown={() => {
          const mark = useStore.getState().past.length
          // Let go wherever the pointer is: over the slider or not.
          window.addEventListener('pointerup', () => collapseHistory(mark), { once: true })
        }}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
      />
      <span>{value === undefined ? t('Mixed') : `${percent} %`}</span>
    </div>
  )
}

/** A percentage as it may be set: a whole number from 0 to 100. */
const asPercent = (value: number) => Math.min(100, Math.max(0, Math.round(value)))

/**
 * The row of a percentage (a parameter with `unit: 'percent'`): its name, a slider, and the number,
 * typed or dragged with Alt. Whichever way it is set, it stays between 0 and 100; a value outside,
 * from a file, is shown as the bound it is drawn at. A slide is one step to undo.
 */
export function PercentField({ label, value, onChange }: { label: string; value: number | undefined; onChange: (value: number) => void }) {
  const percent = value === undefined || !Number.isFinite(value) ? undefined : asPercent(value)
  const shown = percent === undefined ? '' : String(percent)
  const [text, setText] = useState(shown)
  useEffect(() => {
    setText(shown)
  }, [shown])
  const set = (next: number) => {
    if (asPercent(next) !== percent) onChange(asPercent(next))
  }
  const commit = () => {
    if (text === shown) return
    const typed = parseNumber(text)
    if (typed === null || !Number.isFinite(typed)) return setText(shown)
    set(typed)
    // 150 typed where it is already 100: nothing changes, and the box says 100 again.
    setText(String(asPercent(typed)))
  }
  return (
    <div className="field with-unit percent-field">
      <span>{label}</span>
      <input
        className="percent-range"
        type="range"
        min={0}
        max={100}
        step={1}
        value={percent ?? 0}
        aria-label={label}
        style={{ '--filled': `${percent ?? 0}%` } as React.CSSProperties}
        onPointerDown={() => {
          const mark = useStore.getState().past.length
          // Let go wherever the pointer is: over the slider or not.
          window.addEventListener('pointerup', () => collapseHistory(mark), { once: true })
        }}
        onChange={(e) => set(Number(e.target.value))}
      />
      <input
        value={text}
        placeholder={percent === undefined ? t('Mixed') : undefined}
        aria-label={label}
        title={t('Hold Alt and drag sideways to change the value')}
        {...scrub(() => percent ?? null, set, 1, 0)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <span className="field-unit" aria-hidden="true">
        %
      </span>
    </div>
  )
}

/**
 * While Alt is held, number fields show a sideways arrow to say they can be dragged. Returns a
 * function that stops it.
 */
export function watchScrubKey(): () => void {
  const set = (on: boolean) => document.body.classList.toggle('scrubbing', on)
  const onKey = (e: KeyboardEvent) => {
    set(e.altKey)
    // Alt on its own would otherwise put the keyboard focus on the window's menu.
    if (e.key === 'Alt') e.preventDefault()
  }
  const off = () => set(false)
  window.addEventListener('keydown', onKey)
  window.addEventListener('keyup', onKey)
  window.addEventListener('blur', off)
  return () => {
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('keyup', onKey)
    window.removeEventListener('blur', off)
  }
}

/**
 * Keys a field let go of, for the drawing to act on as if no field had had the focus
 * (`CanvasView`'s Escape: letting go of the selection, coming out of where it was gone into).
 */
export const keysPassedOn = new WeakSet<Event>()

/**
 * Escape in a field: what was typed and not yet written is dropped and the field let go of. With
 * nothing typed, the same press goes on to the drawing, so that a field left with the focus after a
 * change (by Tab, by a click in it) does not hold Escape back: in a plan view gone into, Escape
 * still lets go of the selection, then comes back out.
 */
function leaveOnEscape(e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>, typed: boolean, dropped: { current: boolean }): void {
  if (e.key !== 'Escape') return
  dropped.current = typed
  e.currentTarget.blur()
  if (!typed) keysPassedOn.add(e.nativeEvent)
}

/**
 * `from`: where dragging the number with Alt starts while the field is empty; `note`: said when the
 * pointer rests on it, or `tip`, a card of the app's own that may hold a button; `follows`: the
 * empty field takes a number worked out elsewhere (with a `tip`), written in it as plainly as one
 * typed, "(auto)" after it.
 */
export function Field(props: { label: string; value: string | number; from?: number; note?: string; tip?: (close: () => void) => ReactNode; follows?: boolean; numeric?: boolean; length?: boolean; optional?: boolean; step?: number; min?: number; snap?: number; decimals?: number; placeholder?: string; multiline?: boolean; lead?: ReactNode; prefix?: string; suffix?: string; readOnly?: boolean; name?: string; after?: ReactNode; onCommit: (value: any) => void }) {
  // What the number is counted in, written faint inside the box after it and not part of what is
  // typed: the user's unit for a length (none for feet and inches, which carry their marks), or `suffix`.
  usePrefs((prefs) => prefs.unit)
  const suffix = props.suffix ?? (props.length ? unitSuffix() : '')
  // A length is kept in mm and shown in the user's unit; any other number is shown as it is, to `decimals` places (2 unless said).
  const places = 10 ** (props.decimals ?? 2)
  const shown = typeof props.value !== 'number' ? props.value : props.length ? formatNumber(props.value) : String(Math.round(props.value * places) / places)
  const [text, setText] = useState(shown)
  // What is written may be kept to something else (whole steps, the most it can be), which may be
  // what it was: the box then says that again, not what was typed.
  const [written, setWritten] = useState(0)
  useEffect(() => {
    setText(shown)
  }, [shown, written])
  // Escape leaves the field without writing what was typed in it (`leaveOnEscape`).
  const dropped = useRef(false)
  const commit = () => {
    if (dropped.current) {
      dropped.current = false
      return setText(shown)
    }
    if (text === shown) return
    // Emptying an optional field unsets the property.
    if (props.optional && text.trim() === '') return props.onCommit(undefined)
    // What is written faint before the number ("1:" of a scale) may be typed too.
    const typed = props.prefix && text.trimStart().startsWith(props.prefix) ? text.trimStart().slice(props.prefix.length) : text
    const value = props.length ? parseLength(typed) : props.numeric ? parseNumber(typed) : typed
    if (props.numeric && (value === null || !Number.isFinite(value))) return setText(shown)
    props.onCommit(value)
    setWritten((times) => times + 1)
  }
  if (props.readOnly) {
    // Worked out, never typed (an area, a total): written as text after "=", with no box, so that
    // it is not taken for a field to type in (the owner's choice).
    return (
      <label className="field computed" title={props.note}>
        <span>{props.label}</span>
        <output>
          {shown}
          {suffix && <em>{suffix}</em>}
        </output>
      </label>
    )
  }
  if (props.multiline) {
    // A text of several lines: Enter makes a new one, and leaving the box keeps what was typed.
    return (
      <label className="field tall">
        <span>{props.label}</span>
        <textarea value={text} rows={Math.min(6, Math.max(2, text.split('\n').length))} placeholder={props.placeholder} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => (e.key === 'Enter' && (e.ctrlKey || e.metaKey) ? e.currentTarget.blur() : leaveOnEscape(e, text !== shown, dropped))} />
      </label>
    )
  }
  const box = (
    <input
      value={text}
      name={props.name}
      placeholder={props.placeholder}
      title={[props.note, props.numeric ? t('Hold Alt and drag sideways to change the value') : undefined].filter(Boolean).join('\n') || undefined}
      {...(props.numeric ? scrub(() => (typeof props.value === 'number' ? props.value : (props.from ?? null)), props.onCommit, props.step ?? (props.length ? LENGTH_STEP : 1), props.min, props.snap) : {})}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => (e.key === 'Enter' ? e.currentTarget.blur() : leaveOnEscape(e, text !== shown, dropped))}
    />
  )
  // Following a number worked out elsewhere: "(auto)" just after it, faint, until one is typed (the
  // owner's choice). Drawn over the box, after a copy of the number that is not seen.
  const follows = props.follows && text === '' && props.placeholder && (
    <span className="field-follows" aria-hidden="true">
      <span>{props.placeholder}</span> {t('(auto)')}
    </span>
  )
  const unit = suffix && (
    <span className="field-unit" aria-hidden="true">
      {suffix}
    </span>
  )
  return (
    <label className={`field${props.numeric ? ' numeric' : ''}${props.follows ? ' follows' : ''}${props.lead ? ' with-lead' : ''}${props.prefix ? ' with-prefix' : ''}${suffix ? ' with-unit' : ''}`}>
      <span>{props.label}</span>
      {props.lead}
      {props.prefix && (
        <span className="field-prefix" aria-hidden="true">
          {props.prefix}
        </span>
      )}
      {props.tip ? (
        // Its card comes up over the box, the unit inside it, and not over what is after it.
        <Tip className="field-box" tip={props.tip} typed>
          {box}
          {follows}
          {unit}
        </Tip>
      ) : props.after ? (
        // With something after it (going back to the number it follows), its box and its unit kept together, the unit inside the box.
        <span className="field-box">
          {box}
          {unit}
        </span>
      ) : (
        <>
          {box}
          {unit}
        </>
      )}
      {props.after}
    </label>
  )
}

/**
 * Two values on one row under one name: X and Y, a width and a height. Each is a field of its own,
 * whose name is hidden here but still names its box for a screen reader. `lock` goes after the name.
 */
export function FieldPair(props: { label: string; lock?: ReactNode; three?: boolean; children: ReactNode }) {
  return (
    <div className={`field-pair${props.three ? ' three' : ''}`}>
      <span className="field-pair-name">
        {props.label}
        {props.lock}
      </span>
      {props.children}
    </div>
  )
}

/** Whether a width and a height typed change together, for whatever is selected: a choice of the person's, not of the drawing's. */
export function ProportionLock() {
  const kept = usePrefs((prefs) => prefs.keepProportions)
  return (
    <IconButton on={kept} title={kept ? t('Proportions kept: click to set width and height apart') : t('Keep the proportions: width and height change together')} onClick={() => setPrefs({ keepProportions: !kept })}>
      {kept ? <Link2 size={13} /> : <Link2Off size={13} />}
    </IconButton>
  )
}

/**
 * Yes or no (or two other `words`, which may be pictures, then said by `titles`), as two tabs side
 * by side, the one that holds lit, in place of a checkbox, which reads less plainly. Neither is lit
 * when what it is about disagrees (several things selected). Not to be put in a label: a label would
 * hand every click to the first tab.
 */
/**
 * A row of choices whose mark slides to the one chosen, as a tab selector's does, rather than
 * jumping to it (the owner's choice): the row (the element given the ref) is told where its chosen
 * button is (`.active`, or pressed), as `--mark-x`, `--mark-y`, `--mark-w` and `--mark-h`, where
 * its `::before` is drawn (`.slides` in styles.css), sliding only once it has been placed, so that
 * it does not fly in when the row is first shown. Placed again as `chosen` changes, and as the row
 * changes size (a panel made wider, a row first shown in a folded section).
 */
export function useSlidingMark<E extends HTMLElement = HTMLDivElement>(chosen: unknown) {
  const ref = useRef<E>(null)
  useLayoutEffect(() => {
    const row = ref.current
    if (!row) return
    const place = () => {
      const mark = row.querySelector<HTMLElement>(':scope > .active, :scope > [aria-pressed="true"]')
      if (!mark || mark.offsetWidth === 0) return row.removeAttribute('data-mark')
      row.style.setProperty('--mark-x', `${mark.offsetLeft}px`)
      row.style.setProperty('--mark-y', `${mark.offsetTop}px`)
      row.style.setProperty('--mark-w', `${mark.offsetWidth}px`)
      row.style.setProperty('--mark-h', `${mark.offsetHeight}px`)
      if (row.hasAttribute('data-mark')) return
      row.setAttribute('data-mark', 'placed')
      requestAnimationFrame(() => requestAnimationFrame(() => row.getAttribute('data-mark') === 'placed' && row.setAttribute('data-mark', 'slides')))
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(row)
    return () => observer.disconnect()
  }, [chosen])
  return ref
}

export function YesNo(props: { value: boolean | undefined; onChange: (value: boolean) => void; label: string; title?: string; words?: [yes: ReactNode, no: ReactNode]; titles?: [yes: string, no: string] }) {
  const row = useSlidingMark(props.value)
  return (
    <div ref={row} className="yes-no slides" role="radiogroup" aria-label={props.label} title={props.title}>
      {[true, false].map((one) => (
        <button key={String(one)} type="button" role="radio" aria-checked={props.value === one} aria-label={props.titles?.[one ? 0 : 1]} title={props.titles?.[one ? 0 : 1]} className={props.value === one ? 'active' : ''} onClick={() => props.value !== one && props.onChange(one)}>
          {props.words ? props.words[one ? 0 : 1] : one ? t('Yes') : t('No')}
        </button>
      ))}
    </div>
  )
}

/**
 * A small switch, on or off: what is switched on or off as a whole (a modifier), where an eye would
 * be taken for showing or hiding something (the owner's choice: the eyes of a view's layers sat
 * under the eye of their modifier). `title` says what a click does.
 */
export function Switch(props: { on: boolean; onChange: (on: boolean) => void; title: string }) {
  return <input type="checkbox" role="switch" className="pref-switch small" checked={props.on} title={props.title} aria-label={props.title} onChange={(e) => props.onChange(e.target.checked)} />
}

/** One of a few choices side by side, drawn as `YesNo` is: a word for each, and what it does when pointed at. */
export function OneOf<T extends string>(props: { value: T; onChange: (value: T) => void; label: string; options: { value: T; word: ReactNode; title?: string }[] }) {
  const row = useSlidingMark(props.value)
  return (
    <div ref={row} className="yes-no slides" role="radiogroup" aria-label={props.label}>
      {props.options.map((one) => (
        <button key={one.value} type="button" role="radio" aria-checked={props.value === one.value} aria-label={one.title} title={one.title} className={props.value === one.value ? 'active' : ''} onClick={() => props.value !== one.value && props.onChange(one.value)}>
          {one.word}
        </button>
      ))}
    </div>
  )
}

/** Provided by a panel whose sections fold under their headings. */
export const FoldingSections = createContext(false)

/**
 * Provided while a panel opens on some of its sections (`keep`, by their titles as shown): the
 * others are folded, whatever is remembered of them, until a heading is clicked (`release`), when
 * each is again as remembered, the one clicked opened or folded as asked.
 */
export const FocusedSections = createContext<{ keep: string[]; release: () => void } | null>(null)

/**
 * A heading and what is under it. In a panel that says so (`FoldingSections`) a click on the heading
 * folds it, and it stays folded for whatever is selected next, known by its title. `count` is shown
 * after the title and is no part of it, so that a section stays folded whatever it counts.
 */
export function Section(props: { title: string; count?: number; action?: ReactNode; reveal?: number; children: ReactNode }) {
  const folding = useContext(FoldingSections)
  const focus = useContext(FocusedSections)
  const remembered = usePrefs((prefs) => folding && prefs.foldedSections.includes(props.title))
  // Folded while the panel opens on other sections.
  const held = folding && focus !== null && !focus.keep.includes(props.title)
  const folded = held || remembered
  // Opened when `reveal` changes, folded or not: something was just added to it (a modifier), to be seen.
  const revealed = useRef(props.reveal)
  useEffect(() => {
    if (props.reveal === revealed.current) return
    revealed.current = props.reveal
    if (held) focus?.release()
    if (remembered) setPrefs({ foldedSections: usePrefs.getState().foldedSections.filter((title) => title !== props.title) })
  }, [props.reveal])
  const heading = props.count === undefined ? props.title : `${props.title} (${props.count})`
  const toggle = () => {
    const list = usePrefs.getState().foldedSections
    focus?.release()
    // Held folded, a click opens it: as remembered, it may have been open already.
    if (held && !remembered) return
    setPrefs({ foldedSections: folded ? list.filter((title) => title !== props.title) : [...list, props.title] })
  }
  return (
    <section className={`section${folded ? ' folded' : ''}`}>
      <h3>
        {folding ? (
          <button type="button" className="section-fold" aria-expanded={!folded} onClick={toggle}>
            <ChevronDown size={10} className="icon-bold" />
            {heading}
          </button>
        ) : (
          heading
        )}
        {props.action}
      </h3>
      {folding ? <SectionBody folded={folded}>{props.children}</SectionBody> : props.children}
    </section>
  )
}

/** How long a section takes to open or fold, in ms: as a modifier does (`.modifier-body`). */
const SLIDE = 180

/**
 * What a section that folds holds, slid open and shut as a modifier is (the owner's choice): its
 * height from nothing to all of it (`grid-template-rows`), faded in. Folded, it is not drawn at all
 * once it has slid shut, so that a folded section costs nothing; cut to its height only while it
 * slides, so that nothing in it (a list opened from it) is cut once it is open.
 */
function SectionBody({ folded, children }: { folded: boolean; children: ReactNode }) {
  // 'closed': not drawn; 'start': drawn, shut, to slide open from; 'opening', 'open'; 'closing'.
  const [phase, setPhase] = useState<'closed' | 'start' | 'opening' | 'open' | 'closing'>(folded ? 'closed' : 'open')
  useLayoutEffect(() => {
    if (!folded && (phase === 'closed' || phase === 'closing')) setPhase('start')
    if (folded && phase !== 'closed' && phase !== 'closing') setPhase('closing')
  }, [folded])
  useEffect(() => {
    if (phase === 'start') {
      // Drawn shut for one frame first, else there is nothing to slide from.
      const frame = requestAnimationFrame(() => setPhase('opening'))
      return () => cancelAnimationFrame(frame)
    }
    if (phase !== 'opening' && phase !== 'closing') return
    const done = setTimeout(() => setPhase(phase === 'opening' ? 'open' : 'closed'), SLIDE)
    return () => clearTimeout(done)
  }, [phase])
  if (phase === 'closed') return null
  return (
    <div className={`section-body${phase === 'opening' || phase === 'open' ? ' open' : ''}${phase === 'open' ? '' : ' sliding'}`} inert={folded}>
      <div>{children}</div>
    </div>
  )
}

/**
 * The kinds of line as a row of small pictures to pick from: each a short stroke drawn with its
 * dashes. `value` is the pattern in use (none for a solid line); one that is not among the kinds
 * leaves no picture chosen.
 */
/** Where the line of a wall can be, and where it is in its picture: along the left face of a wall drawn from left to right, along its middle, or along its right face. */
const JUSTIFY_LINES: ['left' | 'center' | 'right', number][] = [
  ['left', 5],
  ['center', 9],
  ['right', 13],
]

/**
 * The line the pictures of a row of choices are drawn with, in pixels on the screen: what Lucide's
 * 1.5 comes to at the 13-16 px icons are shown at, so that they weigh the same as the icons.
 */
export const PICTURE_LINE = 1

/** The least room a picture of a row of choices needs, in pixels: with less, the row is a dropdown. */
const PICTURE_ROOM = 30

/**
 * A row of small pictures to pick one from (the ends of a line, its dashes, the joint of a wall),
 * each named when the pointer rests on it. Where the row has no room for them all, in a narrow
 * panel, it is a dropdown of them instead, the chosen one drawn on it and each drawn beside its
 * name in its list, which stays on its row rather than going under its label. None is lit when
 * `value` is none of them (several objects that differ). The row takes the width it is given
 * (`align-self: stretch` in a column), never its content's, and goes back to pictures only with a
 * few pixels to spare, so that it cannot go back and forth between the two.
 */
export function PictureRow<T extends string>(props: {
  className: string
  label?: string
  value: T | undefined
  choices: { value: T; name: string; picture: ReactNode }[]
  onPick: (value: T) => void
  onHover?: (value: T | null) => void
}) {
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [narrow, setNarrow] = useState(false)
  const count = props.choices.length
  useLayoutEffect(() => {
    if (!box) return
    const need = count * PICTURE_ROOM + 4
    const fit = () => setNarrow((was) => box.clientWidth > 0 && box.clientWidth < (was ? need + 8 : need))
    fit()
    const resized = new ResizeObserver(fit)
    resized.observe(box)
    return () => resized.disconnect()
  }, [box, count])
  return (
    <div ref={setBox} className="picture-row">
      {narrow ? (
        <Select named value={props.value ?? ''} placeholder="—" aria-label={props.label} className={`picture-select ${props.className}`} options={props.choices.map((choice) => ({ value: choice.value, label: choice.name, picture: choice.picture }))} onChange={(value) => props.onPick(value as T)} />
      ) : (
        <div className={`end-picker ${props.className}`} role="radiogroup" aria-label={props.label} onMouseLeave={() => props.onHover?.(null)}>
          {props.choices.map((choice) => (
            <button
              key={choice.value}
              type="button"
              role="radio"
              aria-checked={choice.value === props.value}
              className={choice.value === props.value ? 'active' : ''}
              title={choice.name}
              aria-label={choice.name}
              onClick={() => props.onPick(choice.value)}
              onMouseEnter={() => props.onHover?.(choice.value)}
            >
              {choice.picture}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Three pictures to choose the line of a wall by: its left face, its middle, its right face, as
 * the wall runs. None is lit when `value` is undefined (several walls that differ). `onHover` is
 * told which one the pointer is on, and null when it leaves them.
 */
export function JustifyPicker(props: {
  value: 'left' | 'center' | 'right' | undefined
  names: Record<'left' | 'center' | 'right', string>
  label: string
  onPick: (value: 'left' | 'center' | 'right') => void
  onHover?: (value: 'left' | 'center' | 'right' | null) => void
}) {
  return (
    <PictureRow
      className="justify-picker"
      label={props.label}
      value={props.value}
      onPick={props.onPick}
      onHover={props.onHover}
      choices={JUSTIFY_LINES.map(([value, y]) => ({
        value,
        name: props.names[value],
        // The wall as a band, and its line as a dashed line with its two corners.
        picture: (
          <svg width="28" height="18" viewBox="0 0 28 18" fill="none" stroke="currentColor" strokeWidth={PICTURE_LINE}>
            <rect x="3" y="5" width="22" height="8" fill="currentColor" fillOpacity="0.18" />
            <path d={`M3 ${y}h22`} strokeDasharray="3 2" />
            <circle cx="3" cy={y} r="1.8" fill="currentColor" stroke="none" />
            <circle cx="25" cy={y} r="1.8" fill="currentColor" stroke="none" />
          </svg>
        ),
      }))}
    />
  )
}

export function DashPicker(props: { value: unknown; none?: boolean; label?: string; onPick: (pattern: number[] | null) => void; hidden?: { chosen: boolean; onPick: () => void }; faint?: boolean }) {
  // With `hidden`, the line can also be no line at all, the last choice; `faint` shows the choice as one that is inherited.
  const current = props.none || props.hidden?.chosen ? -1 : dashIndex(props.value)
  const choices = DASHES.map(([name, pattern], i) => ({
    value: String(i),
    name: t(name),
    picture: (
      <svg width="28" height="18" viewBox="0 0 28 18" fill="none" stroke="currentColor" strokeWidth={PICTURE_LINE}>
        {/* The patterns are in screen pixels of a drawn line; here they are shown a little tighter to fit a few repeats. */}
        <path d="M2 9h24" strokeDasharray={pattern?.map((length) => length * 0.6).join(' ')} />
      </svg>
    ),
  }))
  if (props.hidden)
    choices.push({
      value: 'none',
      name: t('No line'),
      picture: (
        <svg width="28" height="18" viewBox="0 0 28 18" fill="none" stroke="currentColor" strokeWidth={PICTURE_LINE} opacity="0.5">
          <path d="M2 9h24" strokeDasharray="1 2.5" />
          <path d="M10 4l8 10" />
        </svg>
      ),
    })
  return (
    <PictureRow
      className={`dash-picker${props.faint ? ' faint-choice' : ''}`}
      label={props.label}
      value={props.hidden?.chosen ? 'none' : current >= 0 ? String(current) : undefined}
      choices={choices}
      onPick={(value) => (value === 'none' ? props.hidden?.onPick() : props.onPick(DASHES[Number(value)][1]))}
    />
  )
}

/**
 * A choice among a few, all in sight: a row of tabs. The tabs take equal widths when the names
 * fit, so moving from one to another moves nothing; use it where a `Select` would hide choices
 * that are better seen side by side.
 */
export function Tabs<T extends string>(props: { label: string; value: T | undefined; options: { value: T; label: string }[]; onChange: (value: T) => void; className?: string }) {
  const row = useSlidingMark(props.value)
  return (
    <div ref={row} className={props.className ? `segments slides ${props.className}` : 'segments slides'} role="tablist" aria-label={props.label}>
      {props.options.map((option) => (
        <button key={option.value} type="button" role="tab" aria-selected={option.value === props.value} className={option.value === props.value ? 'active' : ''} onClick={() => props.onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  )
}
