import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { Check, ChevronDown, ChevronLeft, Eye, Grid3x3, House, Magnet, Map as FloorPlan, MoveVertical, RulerDimensionLine, SlidersHorizontal, type LucideIcon } from 'lucide-react'
import { levelsOn, type Document, type NodeOf } from '@opencalque/core'
import { pageWith, setLook, storeysShown } from './actions'
import { useShortcutLabel } from './commands'
import { FLOATING, useFloating } from './floating'
import { msg, t } from './i18n'
import { LevelMark } from './PageIcon'
import { CATEGORIES, CATEGORIES_3D, CATEGORY_ICONS, CATEGORY_NAMES, SHOWN_2D, SHOWN_3D, type Category } from './categories'
import { faintLevels, fadesSet, fadesWith, lookOf, sharedFade, sharedSeenThrough } from './plans'
import { setPrefs, usePrefs, type Prefs } from './prefs'
import { SnapList } from './SnapMenu'
import { useStore, type Look } from './store'
import { labelOf, OneOf, scrub, YesNo } from './ui'
import { formatLength, parseNumber } from './units'

/*
 * How the drawing is seen, from one button beside the 2D / 3D switch at the top right (the owner's
 * choice, December 2026): the same icon in both modes, opening the settings of the mode in use. A
 * "···" on each half of the switch came first, which read as more actions and showed the settings of
 * the mode not in use; then the scale on the plan and what is shown in 3D, which changed the width of
 * the button from one mode to the other and said little. On the plan: the grid, the temporary
 * dimensions, snapping, and, on a page with levels, which other levels are drawn faint under the one
 * shown and how faint, each a panel beside the window. Its title says which mode it sets, bold over
 * it (the owner's choice: that they depend on the mode was not plain). The zoom is in View, on the wheel and the keys, with no bar of
 * its own. In 3D: how opaque each level is, the same list as the levels drawn faint, the ceilings
 * and roofs, the plans on their floors, how far apart the levels are spread.
 * There is no level switcher over the drawing: the Pages panel and Page Up / Page Down go from level
 * to level. What concerns the levels is how the page is looked at, a rule that follows the level
 * shown (`Look`), kept with the page and never a step of undo; the rest is preferences.
 */

/** The furthest the 3D spreads the levels apart, in mm. */
const MOST_SPREAD = 8000

/** What the plan shows, switched on and off, each by the command that does it elsewhere. */
const PLAN_TOGGLES: [command: string, title: string, pref: keyof Prefs, icon: LucideIcon][] = [
  ['view.toggleGrid', msg('Show grid'), 'showGrid', Grid3x3],
  ['view.toggleClearances', msg('Show temporary dimensions'), 'showClearances', RulerDimensionLine],
]

/**
 * The button beside the 2D / 3D switch, the same in both modes (a word or a scale on it changed its
 * width from one to the other, and said little: the owner's choice), which opens under it how the
 * mode in use shows the drawing.
 */
export function ViewChoice({ in3d }: { in3d: boolean }) {
  const zoom = useStore((s) => s.view.zoom)
  const [open, setOpen] = useState(false)
  const field = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const close = () => setOpen(false)
  const { closing, style } = useFloating(open, close, field, panel)
  const label = in3d ? t('3D settings') : t('2D settings')
  return (
    <>
      <button
        ref={field}
        type="button"
        className="view-choice"
        title={t('Display options')}
        aria-label={t('Display options')}
        aria-haspopup="dialog"
        // The zoom, in pixels per millimetre, for scripts and tests.
        data-zoom={zoom}
        aria-expanded={open}
        onClick={() => {
          if (!closing.current) setOpen(!open)
        }}
      >
        <SlidersHorizontal size={15} />
        <ChevronDown size={12} />
      </button>
      {open &&
        createPortal(
          <div ref={panel} className={`view-menu ${FLOATING}`} style={style} role="dialog" aria-label={label}>
            <h3 className="view-menu-heading">{label}</h3>
            {in3d ? <Settings3D /> : <PlanSettings />}
          </div>,
          document.body,
        )}
    </>
  )
}

/** The level rule of the page shown: its page, how many levels it has, and how it is looked at. */
function usePageLook() {
  const doc = useStore((s) => s.doc)
  const shown = useStore((s) => s.page)
  const looks = useStore((s) => s.looks)
  const page = pageWith(doc, shown)
  return {
    levels: page ? levelsOn(doc, page.id).length : 0,
    look: lookOf(doc, looks, page?.id),
  }
}

/** A setting of the plan, ticked while on, with its shortcut. */
function ToggleRow({ command, title, on, flip, icon: Icon }: { command: string; title: string; on: boolean; flip: () => void; icon: LucideIcon }) {
  const shortcut = useShortcutLabel(command)
  return (
    <button type="button" role="menuitemcheckbox" aria-checked={on} className="snap-row" onClick={flip}>
      <span className="menu-check">{on && <Check size={12} />}</span>
      <Icon size={16} className="menu-icon" />
      <span className="menu-title">{title}</span>
      {shortcut && <kbd>{shortcut}</kbd>}
    </button>
  )
}

/** Which line of the plan's menu has its panel open beside the window: one at a time. */
const useSide = create<{ open: string | null }>(() => ({ open: null }))

/**
 * A line of the plan's menu that opens a panel beside the window, to its left, as a menu inside a
 * menu does: under the pointer, or on a click for a touch or a keyboard (a click only opens it: under
 * a mouse it is already open when the click comes), closing any other. Closed as soon as the pointer
 * leaves it and its line (a moment later, it stayed lit beside the next line pointed at: the owner's
 * report); a bridge over the gap keeps it open on the way from one to the other. Ticked while what
 * it sets is on. Not closed while a button is held, so that a slider dragged out of it is not lost.
 */
function SideRow({ title, icon, ticked, role, className, children }: { title: string; icon: ReactNode; ticked: boolean; role: 'menu' | 'group'; className?: string; children: ReactNode }) {
  const open = useSide((s) => s.open === title)
  useEffect(
    () => () => {
      if (useSide.getState().open === title) useSide.setState({ open: null })
    },
    [title],
  )
  const show = () => useSide.setState({ open: title })
  // Not while a button is held, nor Alt: a number dragged sideways with it (`scrub`) is let go wherever the drag took the pointer.
  const hide = (e: ReactPointerEvent) => {
    if (e.buttons === 0 && !e.altKey && useSide.getState().open === title) useSide.setState({ open: null })
  }
  return (
    <div className="view-menu-sub" onPointerEnter={show} onPointerLeave={hide}>
      <button type="button" className={`snap-row${open ? ' open' : ''}`} aria-haspopup={role === 'menu' ? 'menu' : 'true'} aria-expanded={open} onClick={show}>
        <span className="menu-check">{ticked && <Check size={12} />}</span>
        {icon}
        <span className="menu-title">{title}</span>
        <ChevronLeft size={14} />
      </button>
      {open && (
        <div className={`menu-list view-menu-flyout${className ? ` ${className}` : ''}`} role={role} aria-label={title}>
          {children}
        </div>
      )}
    </div>
  )
}

/** Snapping: the list View › Snapping shows (`SnapList`), beside the window; ticked while the pointer holds to anything. */
function SnappingRow() {
  const snapping = usePrefs((p) => p.snapToGrid || p.snapToObjects || p.ortho)
  return (
    <SideRow title={t('Snapping')} icon={<Magnet size={16} className="menu-icon" />} ticked={snapping} role="menu">
      <SnapList />
    </SideRow>
  )
}

/**
 * The other levels, beside the window, the same in 2D and 3D (`LevelVisibility`; the owner's choice,
 * December 2026: Level visibility read as the other levels' on the plan and as the building's in 3D).
 * On the plan, which are drawn faint under the one shown and what they draw; in 3D, which are shown,
 * seen through or solid, and what they show, their ceilings and roofs and their plans on their floors
 * among the rest, as the 3D window says for the level shown. Counted from the level shown, so the
 * rule follows it from level to level (`faintLevels`, `levelsIn3d`).
 */
function OtherLevelsRow({ in3d }: { in3d: boolean }) {
  const doc = useStore((s) => s.doc)
  const shown = useStore((s) => s.page)
  const { look } = usePageLook()
  const level = doc.nodes[shown]
  const levels = level?.type === 'level' && level.parent ? levelsOn(doc, level.parent) : []
  const at = levels.findIndex((one) => one.id === shown)
  const below = in3d ? look.below3d : look.below
  const above = in3d ? look.above3d : look.above
  const set = ({ below, above }: { below?: number[]; above?: number[] }) => setLook(in3d ? { below3d: below, above3d: above } : { below, above })
  // Any other level shown, whatever it shows; ticked while one draws something.
  const others = levels.some((_, i) => i !== at && ((i < at ? below[at - 1 - i] : above[i - at - 1]) ?? 0) > 0)
  const drawn = in3d ? storeysShown(doc, shown, look).some((one) => !one.current && one.model) : faintLevels(doc, shown, look).length > 0
  const others3d = look.others3d
  const elements = in3d ? (
    <ElementsShown
      in3d
      shows={others3d.shows}
      setShows={(shows) => setLook({ others3d: { ...others3d, shows } })}
      idle={!others}
      more={
        <>
          <ElementRow on={others3d.closed} icon={House} title={t('Ceilings and roofs')} hint={t('Shown, the levels are closed; left out, they are open above, to see into the rooms')} idle={!others} flip={() => setLook({ others3d: { ...others3d, closed: !others3d.closed } })} />
          <ElementRow on={others3d.plans} icon={FloorPlan} title={t('Plans on the floors')} idle={!others} flip={() => setLook({ others3d: { ...others3d, plans: !others3d.plans } })} />
        </>
      }
    />
  ) : (
    <ElementsShown in3d={false} shows={look.faintShows} setShows={(faintShows) => setLook({ faintShows })} idle={!others} />
  )
  return (
    <SideRow title={t('Visibility of other levels')} icon={<LevelMark size={16} className="menu-icon" />} ticked={drawn} role="group" className="faint-levels">
      {at >= 0 && <LevelVisibility doc={doc} levels={levels} at={at} below={below} above={above} set={set} in3d={in3d} elements={elements} />}
    </SideRow>
  )
}

/**
 * The levels of a building, the highest first, the level shown said so, and how the others are
 * shown, on each row: on the plan, drawn faint or not (Yes / No); in 3D, not at all, seen through or
 * solid. Under them, what every one of them shows (`elements`) and how opaque they all are
 * (`SharedOpacity`: on the plan, those drawn faint; in 3D, those seen through), greyed while none is
 * shown rather than left out, the same for all (the owner's choice, December 2026: which levels is a
 * question for each, what of them is not). On the plan the level shown is whole, being the one worked
 * on; in 3D its own list is in the window (`Settings3D`). A slider on every row, then a list of elements for each level
 * opened under its row, were tried first, and presets (All below, All above, None) over the rows,
 * which a Yes / No on each made one click more at most (the owner's choice). Over the rows, under
 * the title Levels shown as the elements have theirs, Show all and Hide all (asked for by the owner
 * later, December 2026): all drawn faint on the plan, all solid in 3D; or none.
 *
 * `below` and `above` are each level's opacity, counted from the level shown (`at`), as kept in the
 * file; the opacity they share is that of the first (`sharedFade`, `sharedSeenThrough`), and the
 * slider sets it on all of them.
 */
export function LevelVisibility({
  doc,
  levels,
  at,
  below,
  above,
  set,
  in3d,
  elements,
}: {
  doc: Document
  levels: NodeOf<'level'>[]
  at: number
  below: readonly number[]
  above: readonly number[]
  set: (to: { below?: number[]; above?: number[] }) => void
  in3d: boolean
  elements?: ReactNode
}) {
  const fadeOf = (i: number) => (i < at ? below[at - 1 - i] : above[i - at - 1]) ?? 0
  // On the plan, every level drawn faint as faint as the others; in 3D, every one seen through as seen through.
  const faint = sharedFade(below, above, at, levels.length - 1 - at)
  const through = sharedSeenThrough(below, above, at, levels.length - 1 - at)
  const setAt = (i: number, fade: number) => (i < at ? set({ below: fadesWith(below, at - 1 - i, fade) }) : set({ above: fadesWith(above, i - at - 1, fade) }))
  const anyShown = [...levels.keys()].some((i) => i !== at && fadeOf(i) > 0)
  // Every other level shown: on the plan drawn faint, in 3D solid.
  const all = in3d ? 1 : faint
  const allShown = [...levels.keys()].every((i) => i === at || fadeOf(i) === all)
  // None shown is no level named, as the file keeps it (`fadesWith`).
  const setAll = (fade: number) => set({ below: fade > 0 ? Array<number>(at).fill(fade) : [], above: fade > 0 ? Array<number>(levels.length - 1 - at).fill(fade) : [] })
  return (
    <div className="level-opacities">
      <div className="level-common-head level-shown-head">
        <span className="faint-part">{t('Levels shown')}</span>
        <span className="level-all">
          {/* Always alike, whether there is anything to do or not (the owner's choice: their look changing was a distraction). */}
          <button type="button" className="text-button" onClick={() => !allShown && setAll(all)}>
            {t('Show all')}
          </button>
          <button type="button" className="text-button" onClick={() => anyShown && setAll(0)}>
            {t('Hide all')}
          </button>
        </span>
      </div>
      <div className="faint-list">
        {[...levels.keys()].reverse().map((i) => {
          const level = levels[i]
          const name = labelOf(doc, level)
          const fade = i === at ? 1 : fadeOf(i)
          return (
            <div key={level.id} className={`faint-level${i === at ? ' shown' : ''}${fade === 0 ? ' off' : ''}`}>
              <span className="faint-name">{name}</span>
              {i === at ? (
                <em>{t('Shown')}</em>
              ) : in3d ? (
                <OneOf
                  value={fade === 0 ? 'none' : fade >= 1 ? 'solid' : 'through'}
                  label={t('How {level} is shown', { level: name })}
                  options={[
                    { value: 'none', word: t('No') },
                    { value: 'through', word: t('See-through') },
                    { value: 'solid', word: t('Opaque') },
                  ]}
                  onChange={(how) => setAt(i, how === 'none' ? 0 : how === 'solid' ? 1 : through)}
                />
              ) : (
                <YesNo value={fade > 0} label={t('Show {level}', { level: name })} onChange={(on) => setAt(i, on ? faint : 0)} />
              )}
            </div>
          )
        })}
      </div>
      {elements && (
        // Always there, greyed while no other level is drawn: it is for all of them, never one alone.
        <div className={`level-common${anyShown ? '' : ' idle'}`}>
          <div className="level-common-head">
            <span className="faint-part">{t('Elements shown')}</span>
            <SharedOpacity levels={levels.length} at={at} below={below} above={above} set={set} in3d={in3d} />
          </div>
          {elements}
        </div>
      )}
    </div>
  )
}

/**
 * How opaque the other levels are, one for all of them, as a percentage typed at the right of the
 * title of what it sets (the owner's choice, against a slider as wide as the window): on the plan,
 * the levels drawn faint; in 3D, those seen through. Greyed while none is drawn so. Stored as each
 * level's value and set on all at once (`fadesSet`), read back from the first (`sharedFade`,
 * `sharedSeenThrough`).
 */
function SharedOpacity({ levels, at, below, above, set, in3d }: { levels: number; at: number; below: readonly number[]; above: readonly number[]; set: (to: { below?: number[]; above?: number[] }) => void; in3d: boolean }) {
  const which = in3d ? (one: number) => one > 0 && one < 1 : (one: number) => one > 0
  const others = [...below.slice(0, at), ...above.slice(0, levels - 1 - at)]
  const value = (in3d ? sharedSeenThrough : sharedFade)(below, above, at, levels - 1 - at)
  return (
    <PercentInput
      value={value}
      min={in3d ? 10 : 5}
      max={in3d ? 90 : 100}
      label={in3d ? t('Opacity of the levels seen through') : t('Opacity of the levels drawn faint')}
      idle={!others.some(which)}
      onChange={(fade) => set({ below: fadesSet(below, which, fade), above: fadesSet(above, which, fade) })}
    />
  )
}

/** Opacity: a percentage typed, or dragged with Alt as every number is (`scrub`), kept between `min` and `max`; the arrows step it by 5. */
function PercentInput({ value, min, max, label, idle, onChange }: { value: number; min: number; max: number; label: string; idle: boolean; onChange: (value: number) => void }) {
  const percent = Math.round(value * 100)
  const [text, setText] = useState(String(percent))
  useEffect(() => setText(String(percent)), [percent])
  const put = (to: number) => {
    const kept = Math.min(max, Math.max(min, Math.round(to)))
    setText(String(kept))
    if (kept !== percent) onChange(kept / 100)
  }
  const commit = () => {
    const typed = parseNumber(text.replace('%', ''))
    if (Number.isFinite(typed)) put(typed)
    else setText(String(percent))
  }
  return (
    <label className={`faint-opacity${idle ? ' idle' : ''}`}>
      <span>{t('Opacity')}</span>
      <span className="faint-percent">
        <input
          type="text"
          inputMode="numeric"
          value={text}
          disabled={idle}
          aria-label={label}
          title={t('Hold Alt and drag sideways to change the value')}
          {...scrub(() => percent, put, 1, min)}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              put(percent + (e.key === 'ArrowUp' ? 5 : -5))
            }
          }}
        />
        %
      </span>
    </label>
  )
}

/**
 * The elements shown, by category (`categories.ts`), each with its picture, ticked on or off: on the
 * plan, of the levels drawn faint; in 3D, of the whole building, the level shown with them, and with
 * them the ceilings and roofs and the plans on the floors (`more`; the owner's choice, December 2026,
 * against those two as switches apart, under the list).
 */
export function ElementsShown({ in3d, shows, setShows, more, idle = false }: { in3d: boolean; shows: readonly Category[] | null; setShows: (shows: readonly Category[] | null) => void; more?: ReactNode; idle?: boolean }) {
  const offered = in3d ? CATEGORIES_3D : CATEGORIES
  const byDefault = in3d ? SHOWN_3D : SHOWN_2D
  const showing = (shows ?? byDefault).filter((one) => offered.includes(one))
  // What is shown when nothing says is kept as nothing said.
  const keep = (list: readonly Category[]) => setShows(list.length === byDefault.length && list.every((one) => byDefault.includes(one)) ? null : list)
  return (
    <div role="group" aria-label={t('Elements shown')} className="elements-shown">
      {offered.map((category) => {
        const on = showing.includes(category)
        return <ElementRow key={category} on={on} icon={CATEGORY_ICONS[category]} title={t(CATEGORY_NAMES[category])} idle={idle} flip={() => keep(offered.filter((one) => (one === category ? !on : showing.includes(one))))} />
      })}
      {more}
    </div>
  )
}

/** One line of the elements shown: ticked or not, its picture, its name. */
export function ElementRow({ on, icon: Icon, title, hint, idle = false, flip }: { on: boolean; icon: LucideIcon; title: string; hint?: string; idle?: boolean; flip: () => void }) {
  return (
    <button type="button" role="menuitemcheckbox" aria-checked={on} className="faint-category" title={hint} disabled={idle} onClick={flip}>
      <span className="menu-check">{on && <Check size={12} />}</span>
      <Icon size={15} className="menu-icon" />
      <span className="menu-title">{title}</span>
    </button>
  )
}

/** How the plan is shown: the grid, the temporary dimensions, snapping and the levels drawn faint (each beside). */
function PlanSettings() {
  const prefs = usePrefs()
  const { levels } = usePageLook()
  return (
    <>
      <div className="menu-list view-menu-list" role="menu" aria-label={t('2D settings')}>
        {PLAN_TOGGLES.map(([command, title, pref, icon]) => (
          <ToggleRow key={command} command={command} title={t(title)} icon={icon} on={prefs[pref] === true} flip={() => setPrefs({ [pref]: !prefs[pref] })} />
        ))}
        <SnappingRow />
        {levels > 0 && <OtherLevelsRow in3d={false} />}
      </div>
    </>
  )
}

/**
 * What the 3D shows of the level shown, beside the window: its elements, its ceilings and roofs and
 * its plan on its floor. On a page without levels there is no level to name, and the line says what
 * it holds, Elements shown.
 */
function CurrentLevelRow({ onLevels }: { onLevels: boolean }) {
  const { look } = usePageLook()
  const title = onLevels ? t('Visibility of the current level') : t('Elements shown')
  const showing = (look.shows3d ?? SHOWN_3D).length > 0 || look.closed || look.plans
  return (
    <SideRow title={title} icon={<Eye size={16} className="menu-icon" />} ticked={showing} role="group" className="faint-levels">
      <div className="current-elements">
        <div className="faint-part">{t('Elements shown')}</div>
        <ElementsShown
          in3d
          shows={look.shows3d}
          setShows={(shows3d) => setLook({ shows3d })}
          more={
            <>
              <ElementRow on={look.closed} icon={House} title={t('Ceilings and roofs')} hint={t('Shown, it is closed; left out, it is open above, to see into the rooms')} flip={() => setLook({ closed: !look.closed })} />
              <ElementRow on={look.plans} icon={FloorPlan} title={t('Plan on the floor')} flip={() => setLook({ plans: !look.plans })} />
            </>
          }
        />
      </div>
    </SideRow>
  )
}

/**
 * How the 3D shows the page, as lines that each open their panel beside the window (`SideRow`), the
 * same for the level shown and for the others (the owner's choice, December 2026: a list of elements
 * in the window, beside a panel of the other levels, still read as the building's): what it shows of
 * the level shown, its ceilings and roofs and its plan on its floor among the rest
 * (`CurrentLevelRow`); on a page with levels, the other levels (`OtherLevelsRow`) and the heights
 * of the levels, a dimension line beside the building (`LevelLadder`); how far apart the levels are.
 */
function Settings3D() {
  const { levels: count, look } = usePageLook()
  const heights = usePrefs((p) => p.showLevelHeights)
  return (
    <>
      <div className="menu-list view-menu-list" role="menu" aria-label={t('3D settings')}>
        <CurrentLevelRow onLevels={count > 0} />
        {count > 0 && <OtherLevelsRow in3d />}
        {count > 0 && <ToggleRow command="view.toggleLevelHeights" title={t('Show height ladder')} icon={MoveVertical} on={heights} flip={() => setPrefs({ showLevelHeights: !heights })} />}
      </div>
      {count > 1 && (
        <div className="view-menu-options">
          <label className="field view-spread" title={t('How far apart the levels are spread')}>
            <span>{t('Spread')}</span>
            <input
              type="range"
              min={0}
              max={MOST_SPREAD}
              step={100}
              value={look.spread}
              aria-label={t('Gap between levels')}
              aria-valuetext={look.spread === 0 ? t('As built') : formatLength(look.spread)}
              onChange={(e) => setLook({ spread: Number(e.target.value) || 0 })}
            />
            <span className="level-spread-said">{look.spread === 0 ? t('As built') : formatLength(look.spread)}</span>
          </label>
        </div>
      )}
    </>
  )
}
