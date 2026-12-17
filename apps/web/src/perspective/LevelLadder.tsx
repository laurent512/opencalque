import { useEffect, useMemo, useRef, useState } from 'react'
import { type Camera, type Document } from '@opencalque/core'
import { setLevelHeights } from '../actions'
import { msg, t } from '../i18n'
import { TOTAL_NOTE } from '../panels/properties/building'
import { scrub } from '../ui'
import { formatLength, formatNumber, parseLength, unitSuffix } from '../units'
import type { BuildingBox } from './eye'
import { ladderOf, type LadderPart } from './ladder'

/*
 * How the levels are stacked, as a dimension line standing in the 3D beside the building (3D
 * settings › Show height ladder; `ladderOf` works out where): each level's slab, ceiling height and
 * the void over it, a stretch each, with its number beside it, and its name and total over it. Each
 * number is typed (a click) or dragged sideways with Alt (`scrub`, one step of undo), as in
 * Properties, through the same action (`setLevelHeights`). Drawn over the picture, never hidden by
 * the building, and faded out as the view looks down on it from above, where heights shrink to nothing.
 * Pointed at, it lays what it measures over the building (asked for by the owner): every stretch
 * faintly, and the one pointed at, or the whole level whose name is, plainly. The levels other than
 * the one shown say only their name and total until they are pointed at, which opens them; they close
 * again a moment after the pointer has left them, so that one opening under it, its numbers pushing
 * the others aside, does not close at once.
 */

const PARTS: Record<LadderPart, { name: string; note: string }> = {
  void: { name: msg('Void'), note: msg('Between the ceiling and the slab of the level above') },
  ceiling: { name: msg('Ceiling'), note: msg('From the floor to the ceiling of the rooms that have none of their own') },
  slab: { name: msg('Slab'), note: msg('The slab it stands on, under its floor') },
}

/** How long its ticks are, in pixels. */
const TICK = 6
/** How long a level opened by pointing at it stays open once the pointer has left it, in ms. */
const CLOSING = 400

export function LevelLadder({ doc, page, current, spread, box, camera, width, height, hidden }: { doc: Document; page: string; current: string; spread: number; box: BuildingBox; camera: Camera; width: number; height: number; hidden: ReadonlySet<string> }) {
  // What is pointed at: a stretch or a level's name, by its key, or the line ('' for none of them).
  const [pointed, setPointed] = useState<string | null>(null)
  // The level opened by pointing at it, its numbers written as the level shown's are.
  const [opened, setOpened] = useState<string | null>(null)
  // The level one of whose numbers is being typed, open whatever the pointer does.
  const [typing, setTyping] = useState<string | null>(null)
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Whether the pointer is on it, and whether one of its numbers is held (dragged with Alt): a level
  // stays open while either is, the numbers moving under the pointer as they change.
  const on = useRef(false)
  const held = useRef(false)
  useEffect(() => () => void (closing.current && clearTimeout(closing.current)), [])
  const close = () => {
    if (closing.current) clearTimeout(closing.current)
    closing.current = setTimeout(() => {
      closing.current = null
      if (!on.current && !held.current) setOpened(null)
    }, CLOSING)
  }
  const open = useMemo(() => new Set([opened, typing].filter((id): id is string => id !== null)), [opened, typing])
  const ladder = ladderOf(doc, page, current, spread, box, camera, width, height, { hidden, open })
  if (!ladder) return null
  const { bands, ticks, labels, zones, side, opacity } = ladder
  const levelOf = (key: string) => key.split(' ')[0]
  const lit = (key: string) => () => {
    on.current = true
    setPointed(key)
    setOpened(levelOf(key))
  }
  const unlit = () => {
    on.current = false
    setPointed(null)
    close()
  }
  const hold = () => {
    held.current = true
    window.addEventListener(
      'pointerup',
      () => {
        held.current = false
        close()
      },
      { once: true, capture: true },
    )
  }
  const partOf = (key: string) => key.split(' ').pop() as LadderPart | 'name'
  const toward = side === 'left' ? -1 : 1
  return (
    <div className={`level-ladder ${side}`} style={{ opacity }} role="group" aria-label={t('Level heights')}>
      <svg width={width} height={height} aria-hidden="true">
        {pointed !== null &&
          [...zones].map(([key, zone]) => {
            // The whole levels only when a name is pointed at; the stretches always, the one pointed at plainly.
            const name = partOf(key) === 'name'
            if (name && key !== pointed) return null
            const strong = key === pointed
            return (
              <g key={key} className={`level-ladder-zone ${partOf(key)}${strong ? ' strong' : ''}`}>
                <polygon points={zone.hull.map((p) => `${p.x},${p.y}`).join(' ')} />
                <polygon className="edge" points={zone.foot.map((p) => `${p.x},${p.y}`).join(' ')} />
                <polygon className="edge" points={zone.top.map((p) => `${p.x},${p.y}`).join(' ')} />
              </g>
            )
          })}
        {bands.map((band) => (
          <line key={`hit ${band.key}`} className="level-ladder-hit" x1={band.from.x} y1={band.from.y} x2={band.to.x} y2={band.to.y} onPointerEnter={lit(band.key)} onPointerLeave={unlit} />
        ))}
        {bands.map((band) => (
          <line key={`${band.level.id} ${band.part}`} className={`level-ladder-band ${band.part}`} x1={band.from.x} y1={band.from.y} x2={band.to.x} y2={band.to.y} />
        ))}
        {ticks.map((tick, i) => (
          <line key={i} className="level-ladder-tick" x1={tick.x - TICK} y1={tick.y} x2={tick.x + TICK} y2={tick.y} />
        ))}
        {labels.map((label) =>
          Math.abs(label.y - label.at.y) > 2 || Math.abs(label.x - label.at.x) > 20 ? <polyline key={label.key} className="level-ladder-leader" points={`${label.at.x},${label.at.y} ${label.x - toward * 4},${label.y}`} /> : null,
        )}
      </svg>
      {labels.map((label) => (
        <div
          key={label.key}
          className={`level-ladder-label ${label.part}${label.level.id === current ? ' current' : ''}${pointed === label.key ? ' pointed' : ''}`}
          style={{ left: label.x, top: label.y }}
          onPointerEnter={lit(label.key)}
          onPointerLeave={unlit}
          onPointerDown={hold}
          onFocus={() => setTyping(label.level.id)}
          onBlur={() => setTyping(null)}
          title={label.part === 'name' ? t(TOTAL_NOTE) : t(PARTS[label.part].note)}>
          {label.part === 'name' ? (
            <>
              <span className="level-ladder-name">{label.level.name}</span>
              <span className="level-ladder-total">{formatLength(label.mm)}</span>
            </>
          ) : (
            <>
              <span className="level-ladder-part">{t(PARTS[label.part].name)}</span>
              <LadderNumber value={label.mm} label={`${t(PARTS[label.part].name)} – ${label.level.name}`} min={label.part === 'ceiling' ? 1 : 0} onCommit={(value) => setLevelHeights(label.level.id, { [label.part]: value })} />
            </>
          )}
        </div>
      ))}
    </div>
  )
}

/** A length of the ladder: typed and kept on Enter or leaving it, put back by Escape, or dragged sideways with Alt. */
function LadderNumber({ value, label, min, onCommit }: { value: number; label: string; min: number; onCommit: (value: number) => void }) {
  const shown = formatNumber(value)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  const dropped = useRef(false)
  const commit = () => {
    if (dropped.current || text === shown) {
      dropped.current = false
      return setText(shown)
    }
    const mm = parseLength(text)
    if (mm === null || !Number.isFinite(mm) || mm < min) return setText(shown)
    onCommit(mm)
  }
  return (
    <label className="level-ladder-value">
      <input
        value={text}
        aria-label={label}
        title={t('Hold Alt and drag sideways to change the value')}
        inputMode="decimal"
        {...scrub(() => value, onCommit, 10, min)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            dropped.current = true
            e.currentTarget.blur()
          }
        }}
      />
      <em>{unitSuffix()}</em>
    </label>
  )
}
