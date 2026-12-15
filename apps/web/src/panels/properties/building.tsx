import { House, Map as FloorPlan } from 'lucide-react'
import { levelsOn, levelsShown, lookedAt, pageOf, type Camera, type Document, type Modifier, type NodeOf } from '@opencalque/core'
import { setLevelHeight } from '../../actions'
import { msg, t } from '../../i18n'
import { apply, commit, preview, useStore } from '../../store'
import { Field, Section } from '../../ui'
import { ElementRow, ElementsShown, LevelVisibility } from '../../ViewMenus'
import type { Category } from '../../categories'
import { formatLength } from '../../units'

/*
 * A level of a page (#99), in Properties while it is shown and nothing is selected (the owner's
 * choice: its height was beside its name in the Pages panel before): how high it stands, and what
 * that means. That alone: which other levels are seen with it, on the plan or in 3D, is how the page
 * is looked at, set in the 2D and 3D settings at the top right (`ViewMenus.tsx`; the owner's choice, after
 * rows here, kept with each level, which read as something of the level). What a 3D view shows is
 * its own, printed with it, in its two Visibility modifiers (`CurrentLevelVisibility`,
 * `OtherLevelsVisibility`).
 */

const HEIGHT_NOTE = msg('How high it stands, floor to floor: the levels over it move with it, and its walls stand as high')
/** What a level's height is, said under it: the owner took it for something the walls should say. */
const HEIGHTS = msg('From each floor to the floor above. Walls with no height of their own stand as high.')

/** The level shown: how high it stands. */
export function LevelSettings({ id }: { id: string }) {
  const level = useStore((s) => s.doc.nodes[id])
  if (level?.type !== 'level') return null
  return (
    <Section title={t('Level')}>
      <Field label={t('Level height')} note={t(HEIGHT_NOTE)} numeric length value={level.height} onCommit={(height: number) => setLevelHeight(level.id, height)} />
      <p className="hint">{t(HEIGHTS)}</p>
    </Section>
  )
}

/** The furthest a 3D spreads the levels apart, in mm. */
const MOST_SPREAD = 8000

/**
 * How far a 3D spreads the levels apart (shown with more than one), the level it stands on staying
 * put. `change` is given the spread while the slider is dragged (`live`: shown, not yet kept), then
 * nothing, to keep it.
 */
export function SpreadRow({ levels, spread, change }: { levels: number; spread: number; change: (spread: number | null, live?: boolean) => void }) {
  if (levels < 2) return null
  const said = spread === 0 ? t('As built') : formatLength(spread)
  return (
    <label className="field view-spread" title={t('How far apart the levels are spread')}>
      <span>{t('Spread')}</span>
      {/* The slider alone (the owner's choice): how far, said when pointed at. One step of undo for a drag. */}
      <input
        type="range"
        min={0}
        max={MOST_SPREAD}
        step={100}
        value={spread}
        aria-label={t('Gap between levels')}
        title={said}
        aria-valuetext={said}
        onChange={(e) => change(Number(e.target.value) || null, true)}
        onPointerUp={() => commit()}
        onKeyUp={() => commit()}
        onBlur={() => commit()}
      />
    </label>
  )
}

/** A modifier's parameters with what says nothing left out: what the file keeps. */
function tidy(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) continue
    out[key] = value
  }
  return out
}

/** The levels of the page a 3D view looks at, lowest first, and where among them the level it stands on is (-1: none). */
function levelsAround(doc: Document, camera: Camera): { levels: NodeOf<'level'>[]; at: number } {
  const looked = lookedAt(doc, camera)
  const page = looked ? pageOf(doc, looked) : undefined
  const levels = page?.type === 'page' ? levelsOn(doc, page.id) : []
  return { levels, at: levels.findIndex((one) => one.id === looked) }
}

/** Writes over the parameters of a view's modifier, the `index`th: kept (one step of undo), or shown while a slider is dragged (`live`). */
function writer(camera: Camera, modifier: Modifier, index: number) {
  const params = (modifier.params ?? {}) as Record<string, unknown>
  return (next: Record<string, unknown>, live = false) => {
    const modifiers = (camera.modifiers ?? []).map((one, i) => (i === index ? { ...one, params: tidy({ ...params, ...next }) } : one))
    ;(live ? preview : apply)([{ op: 'update_node', id: camera.id, patch: { modifiers } }])
  }
}

/** A modifier read as if switched on: switched off, its lines still say what it would show. */
const readOn = (modifier: Modifier) => levelsShown({ modifiers: [{ ...modifier, enabled: true }] })

/**
 * What a 3D view shows of the level it stands on, in its Visibility of the current level (the
 * owner's choice, December 2026: in the list of modifiers, as its layers are, rather than as
 * properties of the view, where they read as the camera's; and apart from the other levels, set
 * alone), with the same lines as the 3D settings beside the 2D / 3D switch: what it shows of what it
 * holds, its ceilings and roofs, its plan on its floor. Only what differs from the whole level.
 */
export function CurrentLevelVisibility({ camera, modifier, index }: { camera: Camera; modifier: Modifier; index: number }) {
  const own = readOn(modifier).own
  const write = writer(camera, modifier, index)
  return (
    <div className="view-visibility">
      <ElementsShown
        in3d
        shows={own.shows as Category[] | null}
        setShows={(shows) => write({ shows: shows ?? undefined })}
        more={
          <>
            <ElementRow on={own.ceilings} icon={House} title={t('Ceilings and roofs')} hint={t('Shown, it is closed; left out, it is open above, to see into the rooms')} flip={() => write({ ceilings: own.ceilings ? false : undefined })} />
            <ElementRow on={own.plans} icon={FloorPlan} title={t('Plan on the floor')} flip={() => write({ plans: own.plans ? undefined : true })} />
          </>
        }
      />
    </div>
  )
}

/**
 * What a 3D view shows of the other levels than the one it stands on, in its Visibility of other
 * levels: each not shown, seen through (as an X-ray) or opaque, with one opacity for those seen
 * through, what they show of what they hold, their ceilings, roofs and plans, and how far apart the
 * levels are spread. Written by level id, as a view on a sheet is of one building, not of a level
 * shown: those shown named, the others not shown (`LEVEL_ALONE`), so that a level added later is not.
 */
export function OtherLevelsVisibility({ camera, modifier, index }: { camera: Camera; modifier: Modifier; index: number }) {
  const doc = useStore((s) => s.doc)
  const shown = readOn(modifier)
  const write = writer(camera, modifier, index)
  const { levels, at } = levelsAround(doc, camera)
  if (at < 0) return <p className="hint">{t('This view is not of a level of a building.')}</p>
  // Each level's opacity, counted from the level it stands on as the rows of the 3D settings take them; one not named, not shown.
  const fadeOf = (id: string) => shown.fades[id] ?? 0
  const below = levels.slice(0, at).reverse().map((one) => fadeOf(one.id))
  const above = levels.slice(at + 1).map((one) => fadeOf(one.id))
  const setFades = (to: { below?: number[]; above?: number[] }) => {
    const fades = new Map(levels.flatMap((one, i) => (i === at ? [] : [[one.id, fadeOf(one.id)] as const])))
    // As the rows give them, counted from the level it stands on: one past the end of their list is not shown.
    if (to.below) for (let k = 0; k < at; k++) fades.set(levels[at - 1 - k].id, to.below[k] ?? 0)
    if (to.above) for (let k = 0; k < levels.length - 1 - at; k++) fades.set(levels[at + 1 + k].id, to.above[k] ?? 0)
    // Those shown named, solid (true) or seen through; one not named is not shown, nor one added to the building later.
    const entries = [...fades].flatMap(([id, fade]) => (fade <= 0 ? [] : [[id, fade >= 1 ? true : fade] as const]))
    write({ levels: Object.fromEntries(entries) })
  }
  const others = shown.others
  const anyOther = levels.some((one, i) => i !== at && fadeOf(one.id) > 0)
  return (
    <div className="view-visibility">
      <LevelVisibility
        doc={doc}
        levels={levels}
        at={at}
        below={below}
        above={above}
        set={setFades}
        in3d
        elements={
          <ElementsShown
            in3d
            shows={others.shows as Category[] | null}
            setShows={(shows) => write({ shows: shows ?? undefined })}
            idle={!anyOther}
            more={
              <>
                <ElementRow on={others.ceilings} icon={House} title={t('Ceilings and roofs')} hint={t('Shown, the levels are closed; left out, they are open above, to see into the rooms')} idle={!anyOther} flip={() => write({ ceilings: others.ceilings ? false : undefined })} />
                <ElementRow on={others.plans} icon={FloorPlan} title={t('Plans on the floors')} idle={!anyOther} flip={() => write({ plans: others.plans ? undefined : true })} />
              </>
            }
          />
        }
      />
      <SpreadRow levels={levels.length} spread={shown.spread} change={(spread, live) => write({ spread: spread ?? undefined }, live)} />
    </div>
  )
}
