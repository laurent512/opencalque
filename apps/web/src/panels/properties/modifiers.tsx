import { type Document, type Node, layersOf, levelModifier, levelsModifier, lookedAt, modifierKind, modifierKinds, modifierParams, resolveColor, viewLevels, type Modifier } from '@opencalque/core'
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { ChevronDown, Eye, EyeOff, GripVertical, Trash2 } from 'lucide-react'
import { addModifier, endModifierDrag, levelsSeen, MODIFIER_DRAG, offered, startModifierDrag } from '../../actions'
import { msg, t } from '../../i18n'
import { registry, useExtensions } from '../../extensions'
import { apply, useStore } from '../../store'
import { LayerMark } from '../../LayerChoice'
import { Field, FieldPair, IconButton, labelOf, Section, Switch, YesNo } from '../../ui'
import { Select } from '../../Select'
import { nameOf } from '../../FillChoice'
import { useRowDrag, type Drop } from '../../rowDrag'
import { CurrentLevelVisibility, OtherLevelsVisibility } from './building'

/* The Modifiers section: the modifiers of the selected object, in order, each with its parameters. */

/** Texts of the built-in modifier kinds, listed here so that they get translated like the rest. */
export const MODIFIER_TEXTS = [
  msg('Crop'),
  msg('Shows only the part inside a rectangle.'),
  msg('Hatch'),
  msg('Covers closed shapes with a pattern: lines, materials, floor boards or tiles.'),
  msg('Pattern'),
  msg('Spacing'),
  msg('Repeat'),
  msg('Draws copies at a steady step: in a row, or in rows and columns.'),
  msg('Across'),
  msg('Step across'),
  msg('Rows'),
  msg('Step down'),
  msg('Layers'),
  msg('Shows or hides layers in this view only; the others are shown as on the plan.'),
  msg('Visibility of the current level'),
  msg('What this view shows of the level it stands on: which elements, its ceilings and roofs, its plan laid on its floor.'),
  msg('Visibility of other levels'),
  msg('Which other levels of the building this view shows, solid or seen through, what they show of what they hold, and how far apart.'),
]

/** What a view on a page without levels calls what it shows of its plan. */
const VISIBILITY = msg('Visibility')

/** What a modifier is called on `node`: the Visibility of a 3D view of a plan with no levels has no other level to tell it from. */
function modifierLabel(doc: Document, node: Node, type: string, label: string): string {
  if (type === levelModifier.type && levelsSeen(doc, node).length === 0) return t(VISIBILITY)
  return t(label)
}

/** A click on a row of a view's layers or levels, its name or its mark, does what its eye does; the eye does it itself. */
const besideEye = (toggle: () => void) => (e: ReactMouseEvent) => {
  if (!(e.target as Element).closest('button')) toggle()
}

/**
 * The other levels of an elevation or a section (its Visibility of other levels), each with the eye
 * of whether the view shows it; only those shown are stored, true, as a 3D view names them
 * (`viewLevels`): one not named, a level added later among them, is not shown.
 */
function ViewLevels({ node, modifier, change }: { node: Node; modifier: Modifier; change: (patch: Partial<Modifier>) => void }) {
  const doc = useStore((s) => s.doc)
  const set = (modifier.params?.levels ?? {}) as Record<string, unknown>
  const shownOf = viewLevels({ modifiers: [{ ...modifier, enabled: true }] })
  const own = lookedAt(doc, node)
  return (
    <div className="view-layers">
      {levelsSeen(doc, node).filter((level) => level.id !== own).map((level) => {
        const shown = shownOf.has(level.id)
        const toggle = () => {
          const { [level.id]: _, ...rest } = set
          change({ params: { ...modifier.params, levels: shown ? rest : { ...rest, [level.id]: true } } })
        }
        return (
          <div key={level.id} className={`field view-layer${shown ? '' : ' off'}`} onClick={besideEye(toggle)}>
            <span>{labelOf(doc, level)}</span>
            <IconButton title={shown ? t('Hide in this view') : t('Show in this view')} onClick={toggle}>
              {shown ? <Eye size={13} /> : <EyeOff size={13} />}
            </IconButton>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The layers of a view (a Layers modifier): each with the eye of how the view shows it, as on the
 * plan until it is set otherwise here. A plan view also fades one (light grey under what it shows
 * whole): its eye goes from shown to faded to hidden. Set back to what the plan does, it is no
 * longer stored.
 */
function ViewLayers({ modifier, change, fades }: { modifier: Modifier; change: (patch: Partial<Modifier>) => void; fades: boolean }) {
  const doc = useStore((s) => s.doc)
  const set = (modifier.params?.layers ?? {}) as Record<string, unknown>
  return (
    <div className="view-layers">
      {layersOf(doc).map((layer) => {
        const onPlan = layer.visible !== false
        const value = set[layer.id]
        const own = typeof value === 'boolean' || (value === 'faded' && fades) ? value : undefined
        const state = own === 'faded' ? 'faded' : (own ?? onPlan) ? 'shown' : 'hidden'
        const next = state === 'shown' ? (fades ? 'faded' : 'hidden') : state === 'faded' ? 'hidden' : 'shown'
        const toggle = () => {
          const { [layer.id]: _, ...rest } = set
          // Only what differs from the plan is kept.
          const stored = next === 'faded' ? 'faded' : next === 'shown'
          const layers = stored === onPlan ? rest : { ...rest, [layer.id]: stored }
          change({ params: { ...modifier.params, layers } })
        }
        const title = next === 'faded' ? t('Fade in this view') : next === 'hidden' ? t('Hide in this view') : t('Show in this view')
        return (
          <div key={layer.id} className={`field view-layer${own === undefined ? '' : ' own'}${state === 'hidden' ? ' off' : ''}${state === 'faded' ? ' faded' : ''}`} onClick={besideEye(toggle)}>
            <LayerMark color={resolveColor(doc, layer.color)} />
            <span title={own === undefined ? t('As on the plan') : state === 'faded' ? t('Faded in this view') : t('Set in this view')}>{layer.name}</span>
            <IconButton title={title} onClick={toggle}>
              {state === 'hidden' ? <EyeOff size={13} /> : <Eye size={13} className={state === 'faded' ? 'eye-faded' : undefined} />}
            </IconButton>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The modifiers of the selected object: changes to how it is drawn that leave the object itself
 * alone. They apply from the top of the list down, each to the result of the one above. Each folds
 * under its name, one open at a time (the owner's choice): the first, until another is opened; one
 * just added opens.
 */
export function ModifierStack({ node }: { node: Node }) {
  // Read so the kinds on offer follow extensions being installed or removed.
  useExtensions((s) => s.version)
  const doc = useStore((s) => s.doc)
  const list = node.modifiers ?? []
  // Which one is open, for the object it was opened on: another object selected opens its first.
  const [opened, setOpened] = useState<{ node: string; index: number | null }>({ node: node.id, index: 0 })
  const open = opened.node === node.id ? opened.index : 0
  const openAt = (index: number | null) => setOpened({ node: node.id, index })
  // One added to the same object opens: the first whose kind is not where it was (a view's go at the head of the list), else the last.
  // The section opens too, folded or not, to show it.
  const types = list.map((m) => m.type)
  const was = useRef({ node: node.id, types })
  const [added, setAdded] = useState(0)
  useEffect(() => {
    const before = was.current
    if (before.node === node.id && types.length > before.types.length) {
      const at = types.findIndex((type, i) => type !== before.types[i])
      setOpened({ node: node.id, index: at < 0 ? types.length - 1 : at })
      setAdded((n) => n + 1)
    }
    was.current = { node: node.id, types }
  })
  const set = (next: Modifier[]) => apply([{ op: 'update_node', id: node.id, patch: { modifiers: next.length > 0 ? next : null } }])
  const change = (index: number, patch: Partial<Modifier>) => set(list.map((m, i) => (i === index ? { ...m, ...patch } : m)))
  /** The `from`-th put at `place` (counted in the list as it is), the open one going with it where it was moved. */
  const move = (from: number, place: number) => {
    const to = place > from ? place - 1 : place
    if (to === from) return
    const next = list.filter((_, i) => i !== from)
    next.splice(to, 0, list[from])
    set(next)
    if (open !== null) openAt(open === from ? to : open > from && open <= to ? open - 1 : open < from && open >= to ? open + 1 : open)
  }
  const remove = (index: number) => {
    set(list.filter((_, i) => i !== index))
    if (open !== null && index <= open) openAt(index === open ? null : open - 1)
  }
  return (
    <Section
      title={t('Modifiers')}
      reveal={added}
      action={
        <Select
          className="section-add"
          aria-label={t('Add a modifier')}
          value=""
          placeholder={t('Add…')}
          onChange={addModifier}
          options={modifierKinds(registry)
            // One of each of a view's to a view, and only those it can use; not for a plan view the levels (it is of one plan).
            .filter((kind) => (kind.views ? offered(doc, node, kind.type) && !list.some((m) => m.type === kind.type) : true))
            .map((kind) => ({ value: kind.type, label: modifierLabel(doc, node, kind.type, kind.label), title: kind.description && t(kind.description) }))}
        />
      }
    >
      {list.map((modifier, index) => {
        const kind = modifierKind(registry, modifier.type)
        const params = kind ? modifierParams(kind, modifier.params) : {}
        const frame = modifier.frame ?? { x: 0, y: 0 }
        const on = modifier.enabled !== false
        const unfolded = open === index
        const label = kind ? modifierLabel(doc, node, kind.type, kind.label) : modifier.type
        return (
          <ModifierRow key={index} node={node.id} index={index} count={list.length} move={move} className={`modifier${on ? '' : ' off'}${unfolded ? ' open' : ''}`}>
            {/* Clicked, it has the focus: Ctrl+C then copies it alone (`focusedModifier`), to paste on other objects. */}
            <div className="field modifier-head" tabIndex={-1} data-modifier={`${node.id}:${index}`}>
              {/* Where it is taken to drag it, on the left as in Structure; its name drags it as well: among the others, or onto another object to give it to it too. */}
              <div className="modifier-grip" title={t('Drag to move it, or onto another object to give it to it too')} aria-hidden>
                <GripVertical size={13} />
              </div>
              {/* On one line, cut short with "…" when the panel is narrow (the owner's choice): its whole name in its tip. */}
              <button type="button" className="modifier-fold" aria-expanded={unfolded} title={[label, kind?.description && t(kind.description)].filter(Boolean).join(' · ')} onClick={() => openAt(unfolded ? null : index)}>
                <span className="modifier-name">{label}</span>
              </button>
              <Switch on={on} title={on ? t('Switch off') : t('Switch on')} onChange={(enabled) => change(index, { enabled })} />
              <IconButton title={t('Remove')} onClick={() => remove(index)}>
                <Trash2 size={13} />
              </IconButton>
              {/* The arrow that folds it, on the right (the owner's choice); the name folds it too, for the keyboard. */}
              <button type="button" className="modifier-arrow" tabIndex={-1} aria-hidden onClick={() => openAt(unfolded ? null : index)}>
                <ChevronDown size={12} className="icon-bold" />
              </button>
            </div>
            {/* Slid open and shut (`grid-template-rows`); shut, nothing in it can be reached. */}
            <div className="modifier-body" inert={!unfolded}>
              <div>
                {!kind && <p className="hint">{t('This kind of modifier is not installed, so it is skipped. It stays in the drawing.')}</p>}
                {kind?.type === levelModifier.type && node.type === 'camera' && <CurrentLevelVisibility camera={node} modifier={modifier} index={index} />}
                {kind?.type === levelsModifier.type && (node.type === 'camera' ? <OtherLevelsVisibility camera={node} modifier={modifier} index={index} /> : <ViewLevels node={node} modifier={modifier} change={(patch) => change(index, patch)} />)}
                {kind?.views && kind.type !== levelsModifier.type && kind.type !== levelModifier.type && <ViewLayers modifier={modifier} fades={node.type === 'planview'} change={(patch) => change(index, patch)} />}
                {kind && !kind.views && (
                  <>
                    <FieldPair label={t('X, Y')}>
                      <Field label={t('X')} numeric length value={frame.x} onCommit={(x) => change(index, { frame: { ...frame, x } })} />
                      <Field label={t('Y')} numeric length value={frame.y} onCommit={(y) => change(index, { frame: { ...frame, y } })} />
                    </FieldPair>
                    {kind.params.map((p) =>
                      p.type === 'number' ? (
                        <Field
                          key={p.key}
                          label={t(p.label)}
                          numeric
                          length={p.unit === 'length'}
                          suffix={p.unit === 'angle' ? '°' : undefined}
                          min={p.unit === 'length' ? 1 : undefined}
                          value={params[p.key]}
                          onCommit={(value) => change(index, { params: { ...modifier.params, [p.key]: value } })}
                        />
                      ) : p.options ? (
                        <label key={p.key} className="field">
                          <span>{t(p.label)}</span>
                          <Select value={String(params[p.key])} onChange={(chosen) => change(index, { params: { ...modifier.params, [p.key]: chosen } })} options={p.options.map((option) => ({ value: option, label: p.key === 'pattern' && modifier.type === 'hatch' ? nameOf(option) : t(option) }))} />
                        </label>
                      ) : p.type === 'boolean' ? (
                        <div key={p.key} className="field">
                          <span>{t(p.label)}</span>
                          <YesNo value={params[p.key] === true} label={t(p.label)} onChange={(on) => change(index, { params: { ...modifier.params, [p.key]: on } })} />
                        </div>
                      ) : null,
                    )}
                  </>
                )}
              </div>
            </div>
          </ModifierRow>
        )
      })}
      {list.length > 1 && <p className="hint">{t('Applied from the top down: each works on the result of the one above it. Drag one by its name to change the order.')}</p>}
      {list.length > 0 && <p className="hint">{t('To give one to other objects too, drag it by its name onto them, or click its name, copy it and paste it on them.')}</p>}
    </Section>
  )
}

/**
 * A modifier in the list, dragged by its name to another place as the rows of Structure are
 * (`useRowDrag`), and only while pressed on its name, so that its fields stay to type and pick in:
 * dropped on its upper half, it goes before it, on its lower half after it. Every one of them, a
 * view's own (layers, levels) too (the owner's choice), though those are read before anything is
 * drawn wherever they are.
 */
function ModifierRow({ node, index, count, move, className, children }: { node: string; index: number; count: number; move: (from: number, place: number) => void; className: string; children: ReactNode }) {
  const list = `modifiers:${node}`
  const [held, setHeld] = useState(false)
  const placeOf = (where: Drop) => (where === 'above' ? index : index + 1)
  const { drop, lifted, handlers } = useRowDrag({
    list,
    id: String(index),
    draggable: held,
    take: () => [String(index)],
    place: ([from], where) => move(Number(from), placeOf(where)),
    // Next to where it is, it would stay.
    still: ([from], where) => {
      const place = placeOf(where)
      return place === Number(from) || place === Number(from) + 1 || place > count
    },
  })
  return (
    <div
      className={`${className}${lifted ? ' dragged' : ''}${drop ? ` drop-${drop}` : ''}`}
      {...handlers}
      onPointerDown={(e) => setHeld(!!(e.target as Element).closest('.modifier-head'))}
      onPointerUp={() => setHeld(false)}
      // Carried as a modifier too, to be dropped on another object (`dropModifier`), where it is copied.
      onDragStart={(e) => {
        handlers.onDragStart(e)
        startModifierDrag(node, index)
        e.dataTransfer.setData(MODIFIER_DRAG, `${node}:${index}`)
        e.dataTransfer.effectAllowed = 'copyMove'
      }}
      onDragEnd={() => {
        handlers.onDragEnd()
        endModifierDrag()
        setHeld(false)
      }}
    >
      {children}
    </div>
  )
}

