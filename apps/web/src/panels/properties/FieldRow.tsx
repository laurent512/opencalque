import { applyOps, circuitsOf, depthPatch, rootOf, dividerLength, floorMaterialOf, type Document, lengthOf, newId, type Node, type NodeOf, resolveColor, DEFAULT_INK, type Op, type Pattern, type Remark, wallEndsOf, wallLength, turnToOps } from '@opencalque/core'
import { createContext, Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Pipette, Link2, Undo2, SquareSplitHorizontal, TriangleAlert } from 'lucide-react'
import { circuitTitle, editLevelHeight, newCircuitFor, onCircuitOps, pickMaterialTool } from '../../actions'
import { Tip } from '../../Tip'
import { msg, t } from '../../i18n'
import { registry } from '../../extensions'
import { usePrefs } from '../../prefs'
import { apply, setTool, useStore } from '../../store'
import { ColorChoice, colorState, type LayerOption } from '../../ColorChoice'
import { StrokeChoice } from '../../StrokeChoice'
import { penOf } from '../../strokes'
import { FillChoice, type FillChange } from '../../FillChoice'
import { MaterialChoice, type MaterialOption } from '../../MaterialChoice'
import { materialChoices, materialInOps, unfilledPatch } from '../../materials'
import { showPanel } from '../../dock'
import { WeightChoice } from '../../WeightChoice'
import { DashPicker, Field, FieldPair, IconButton, OneOf, OpacitySlider, PercentField, PICTURE_LINE, PictureRow, ProportionLock, Section, YesNo } from '../../ui'
import { formatAngle, formatLength, formatNumber } from '../../units'
import { FONTS, GEOMETRY, LOOK, LOOK_SECTIONS, rowName, rowsOf, type FieldSpec, type Option } from './fields'
import { ListField } from './ListField'
import { ObjectPicture } from './objectPicture'
import { StackField } from './StackField'
import { WallEdges } from './walls'
import { Select } from '../../Select'
import { FontChoice } from '../../FontChoice'

/* One field of the Properties panel, for one object or several, and the sections fields are shown in. */

/** The choice of the Circuit field that makes a new circuit rather than picking one. */
const NEW_CIRCUIT = '+new'

export function read(node: object, path: string): unknown {
  return path.split('.').reduce<any>((value, key) => value?.[key], node)
}

/** What a field shows for a node: the property at its path, or what its own reading (`get`) says. */
export const valueOf = (field: FieldSpec, node: Node, doc: Document): unknown => (field.get ? field.get(node, doc) : read(node, field.path))

/**
 * The patch that sets `path` to `value`, replacing the top-level property it lives in.
 * An undefined value unsets the property, and removes its parent object once that is empty.
 */
export function patchFor(node: Node, path: string, value: unknown): Record<string, unknown> {
  const [head, key] = path.split('.')
  if (!key) return { [head]: value ?? null }
  const next: Record<string, unknown> = { ...(node as any)[head], [key]: value }
  if (value === undefined) delete next[key]
  return { [head]: value === undefined && Object.keys(next).length === 0 ? null : next }
}

/** The patch that changes a node's fill: each key of `change` set in its style, or taken away when undefined. */
export function fillPatch(node: Node, change: FillChange): Record<string, unknown> {
  const style: Record<string, unknown> = { ...node.style }
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) delete style[key]
    else style[key] = value
  }
  return { style: Object.keys(style).length === 0 ? null : style }
}

export type Update = (patch: (node: Node) => Record<string, unknown>) => void

/** Properties that are sizes, or a height above the floor, which dragging must not take below zero. */
const SIZES = /(^|\.)(width|height|thickness|rx|ry|size|markerSize|extensionGap|strokeWidth|opacity|decimals|z)$/

export function FieldRow({ node, nodes, field, update }: { node: Node; nodes: Node[]; field: FieldSpec; update: Update }) {
  const doc = useStore((s) => s.doc)
  // With several objects selected, a property they do not all agree on is shown as mixed, with no
  // value of its own; setting it gives them all the same.
  const seen = (n: Node) => JSON.stringify(valueOf(field, n, doc) ?? field.fallback ?? null)
  const mixed = nodes.some((n) => seen(n) !== seen(node))
  const stored = mixed ? undefined : valueOf(field, node, doc)
  const held = (of: unknown) => (field.max !== undefined && typeof of === 'number' ? Math.min(field.max, Math.max(0, of)) : of)
  const value = mixed ? undefined : (stored ?? field.fallback)
  const commit = (typed: unknown) => {
    const next = held(typed)
    // An angle turns each object about its own middle, as the knob above a box does, not about
    // the point its position is measured from. Read afresh: dragging the number writes many times.
    const now = useStore.getState().doc
    if (field.set) return apply(nodes.flatMap((n) => (now.nodes[n.id] ? field.set!(now.nodes[n.id], next, now) : [])))
    if (field.path === 'rotation' && typeof next === 'number' && now.nodes[node.id]) {
      return apply(turnToOps(now, nodes.map((n) => now.nodes[n.id]).filter(Boolean), next, registry))
    }
    // An elevation given another depth keeps its face where it is: its line moves (`depthPatch`).
    if (field.path === 'depth') return update((n) => (n.type === 'elevation' ? depthPatch(now, n, typeof next === 'number' ? next : undefined) : patchFor(n, field.path, next)))
    update((n) => patchFor(n, field.path, next))
  }
  // A list's rows, which a change sets as a whole on every object selected.
  // Rows that stand one over the other (a unit's sections) as a picture of them; any other list as rows of fields.
  if (field.type === 'list') return field.list?.upward ? <StackField node={node} doc={doc} field={field} mixed={mixed} commit={commit} /> : <ListField node={node} doc={doc} field={field} mixed={mixed} commit={commit} />
  if (field.type === 'string' && field.options && field.segmented) {
    return (
      <div className="field">
        <span>{t(field.label)}</span>
        <OneOf label={t(field.label)} value={(mixed ? '' : String(value ?? '')) as string} onChange={commit} options={field.options.map((option) => ({ value: option.value, word: t(option.label), title: t(option.label) }))} />
      </div>
    )
  }
  if (field.type === 'string' && field.options && field.pictured && node.type === 'parametric') {
    // Each choice as the object would be with it: what it stands for is seen before it is chosen.
    // Under a heading that says what it is (a base unit's Fronts), it has no name of its own; with
    // more than a few, its pictures go under its name, the width of the panel.
    const { view, props, crossed } = field.pictured
    return (
      <div className={`field pictured-field${field.options.length > 3 ? ' wide' : ''}`}>
        {field.label !== field.section && <span>{t(field.label)}</span>}
        <PictureRow
          className={`object-picker ${view}`}
          label={t(field.label)}
          value={mixed ? undefined : (value as string | undefined)}
          onPick={commit}
          choices={field.options
            .filter((option) => !option.disabled)
            .map((option) => ({ value: option.value, name: t(option.label), picture: <ObjectPicture node={node} view={view} props={props(option.value)} crossed={option.value === crossed} /> }))}
        />
      </div>
    )
  }
  if (field.type === 'number' && field.percent) {
    return <PercentField label={t(field.label)} value={typeof value === 'number' ? value : mixed ? undefined : Number(value) || 0} onChange={commit} />
  }
  if (field.type === 'number' || (field.type === 'string' && !field.options && !field.material && !field.circuit)) {
    // What an empty field stands for, when every object selected takes the same (walls of one level).
    const implied = field.implied && !mixed ? field.implied(node, doc) : undefined
    const same = implied !== undefined && nodes.every((n) => field.implied!(n, doc) === implied)
    const faint = same ? (field.length ? formatNumber(implied) : String(implied)) : undefined
    // Following its level (Auto): the number it takes written as plainly as one typed, and said on
    // hovering it; with a number of its own, a button after it to follow again (the owner's choice:
    // nothing to read while it follows, the exception alone marked).
    const automatic = !!field.auto && !mixed && nodes.every((n) => valueOf(field, n, doc) === undefined)
    const auto = field.auto && !field.readOnly?.(node, doc) ? field.auto : undefined
    const autoSaid = auto && <AutoSaid node={node} value={same ? implied : undefined} auto={auto} />
    return (
      <Field
        label={t(field.label)}
        placeholder={mixed || (implied !== undefined && !same) ? t('Mixed') : (faint ?? (field.empty && t(field.empty)))}
        note={field.note && t(field.note)}
        tip={auto && automatic ? (close) => <AutoCard said={autoSaid} close={close} title={t('Auto')} more={t('Type a value, or hold Alt and drag sideways, to set one of its own.')} /> : undefined}
        follows={!!auto && automatic && !!faint}
        from={same ? implied : field.empty && !mixed ? 0 : undefined}
        multiline={field.multiline}
        numeric={field.type === 'number'}
        length={field.length}
        prefix={field.prefix}
        suffix={field.suffix ?? (field.angle || field.path === 'rotation' ? '°' : undefined)}
        optional={field.optional}
        readOnly={field.readOnly?.(node, doc)}
        step={field.path === 'opacity' || field.path === 'bend' ? 0.01 : field.path.endsWith('strokeWidth') ? 0.1 : undefined}
        min={field.max !== undefined || SIZES.test(field.path) || (field.length && field.path.startsWith('props.')) ? 0 : undefined}
        value={(value as string | number | undefined) ?? ''}
        after={auto && !automatic && <FollowAgain said={autoSaid} put={() => commit(undefined)} />}
        onCommit={commit}
      />
    )
  }
  if (field.type === 'dash') {
    return (
      <div className="field">
        <span>{t(field.label)}</span>
        <DashPicker value={stored ?? field.fallback} none={mixed} onPick={(pattern) => commit(pattern ?? undefined)} />
      </div>
    )
  }
  if (field.type === 'fill') {
    // A fill is a colour and a pattern: set together, and mixed when either differs.
    const both = (n: Node) => JSON.stringify([read(n, 'style.fill') ?? null, read(n, 'style.pattern') ?? null])
    const several = nodes.some((n) => both(n) !== both(node))
    // Under a heading that says it is the fill, the row has no name of its own, and the field takes its width.
    return (
      <div className="field fill-field">
        {field.label !== field.section && <span>{t(field.label)}</span>}
        <FillChoice
          key={node.id}
          fill={several ? undefined : (read(node, 'style.fill') as string | undefined)}
          pattern={several ? undefined : (read(node, 'style.pattern') as Pattern | undefined)}
          inherited={field.inherited}
          fallback={String(field.fallback ?? 'none')}
          unset={field.unset}
          filled={field.filled}
          mixed={several}
          layer={layerChoice(doc, nodes, field)}
          title={t(field.label)}
          commit={(change) => update((n) => fillPatch(n, change))}
        />
      </div>
    )
  }
  if (field.material) {
    // A floor's material, picked by its swatch; a new one is made of the floors selected. Its look is
    // then the material's, as a wall's is: a fill the floor had of its own goes.
    const made = (id: string | null, before: Op[] = []) => apply([...before, ...(id ? materialInOps(doc, id) : []), ...nodes.map((n): Op => ({ op: 'update_node', id: n.id, patch: { material: id, ...(id ? unfilledPatch(n) : {}) } }))])
    const options: MaterialOption[] = materialChoices(doc, 'floors')
    const create = (name: string) => {
      const id = newId('material')
      const count = Object.keys(doc.materials ?? {}).length
      made(id, [{ op: 'add_material', material: { id, name: name || t('Material {n}', { n: count + 1 }), fill: '#e7e5e4' } }])
      showPanel('materials')
    }
    // Not a label: a label would hand every click to the button inside, opening its list again.
    return (
      <div className="field">
        <span>{t(field.label)}</span>
        <span className="material-field">
          <MaterialChoice label={t(field.label)} value={mixed ? undefined : (floorMaterialOf(doc, { material: value as string | undefined }) ?? '')} mixed={mixed} options={options} pick={(id) => made(id || null)} create={create} />
          <IconButton title={t('Take the material of another wall or floor: click it on the drawing')} onClick={pickMaterialTool}>
            <Pipette size={13} />
          </IconButton>
        </span>
      </div>
    )
  }
  if (field.circuit) return <CircuitChoice label={t(field.label)} ids={nodes.map((n) => n.id)} value={mixed ? undefined : ((value as string | undefined) ?? '')} />
  if (field.ends) {
    // Not a label: a label would hand every click to the first button in it.
    return (
      <div className="field">
        <span>{t(field.label)}</span>
        <EndPicker side={field.ends} options={field.options!} value={mixed ? undefined : (value as string | undefined)} onPick={commit} />
      </div>
    )
  }
  // A colour's row, or a weight's, is not a label: a label hands every click on it to the button
  // inside, which would open its window again just as a click there closed it.
  const Row = field.type === 'color' || field.type === 'weight' || field.type === 'opacity' || field.type === 'boolean' ? 'div' : 'label'
  return (
    <Row className="field">
      <span>{t(field.label)}</span>
      {field.type === 'boolean' && <YesNo value={mixed ? undefined : value === true} label={t(field.label)} onChange={commit} />}
      {field.type === 'opacity' && (
        // Fully opaque is said by saying nothing.
        <OpacitySlider value={mixed ? undefined : (value as number)} onChange={(next) => commit(next >= 1 ? undefined : next)} />
      )}
      {field.type === 'weight' && (
        // Chosen as what it prints at; kept in the drawing as pixels of screen.
        <WeightChoice key={node.id} value={mixed ? undefined : (value as number)} mixed={mixed} label={t(field.label)} none={field.unset && t(field.unset)} placeholder={field.unset && t(field.unset)} onPick={(pixels) => commit(pixels ?? undefined)} />
      )}
      {field.type === 'string' && field.options === FONTS && (
        // A style that defines the plain font says so as "sans-serif", which is what no font means here.
        <FontChoice named value={mixed ? 'mixed' : value === 'sans-serif' ? '' : ((value as string | undefined) ?? '')} placeholder={mixed ? t('Mixed') : undefined} aria-label={t(field.label)} onChange={(chosen) => commit(chosen || undefined)} />
      )}
      {field.type === 'string' && field.options !== FONTS && (
        // A style that defines the plain font says so as "sans-serif", which is what no font means here.
        <Select
          value={mixed ? 'mixed' : value === 'sans-serif' && !field.options!.some((option) => option.value === value) ? '' : ((value as string | undefined) ?? '')}
          placeholder={mixed ? t('Mixed') : undefined}
          onChange={(chosen) => commit(chosen || undefined)}
          options={field.options!.map((option) => ({ value: option.value, label: t(option.label), disabled: option.disabled }))}
        />
      )}
      {field.type === 'color' && (
        <ColorChoice
          key={node.id}
          stored={stored as string | undefined}
          fallback={(value as string | undefined) ?? '#ffffff'}
          unset={mixed ? msg('Mixed') : field.unset}
          commit={commit}
          layer={layerChoice(doc, nodes, field)}
        />
      )}
    </Row>
  )
}

/**
 * The circuit of the consumer unit an object is on: the drawing's circuits by their numbers, none,
 * or a new one made for what is selected (its use from what it is: lights, sockets, an appliance).
 */
function CircuitChoice({ label, ids, value }: { label: string; ids: string[]; value: string | undefined }) {
  const networks = useStore((s) => s.doc.networks)
  const choices = useMemo(() => circuitsOf({ networks } as Document).map((circuit, i) => ({ value: circuit.id, label: circuitTitle(i + 1, circuit) })), [networks])
  const pick = (chosen: string) => {
    if (chosen === NEW_CIRCUIT) return void newCircuitFor(ids)
    apply(onCircuitOps(useStore.getState().doc, ids, chosen || null))
  }
  return (
    <div className="field">
      <span>{label}</span>
      <Select aria-label={label} value={value ?? 'mixed'} placeholder={value === undefined ? t('Mixed') : undefined} onChange={pick} options={[{ value: '', label: t('None') }, ...choices, { value: NEW_CIRCUIT, label: t('New circuit') }]} />
    </div>
  )
}

/**
 * The layer a colour property can follow (`LAYER_COLOR`), when every object it is set for is on a
 * layer: its colour, whether they are on different layers, and whether no colour already means it,
 * as for a stroke, whose "from layer" is having none.
 */
function layerChoice(doc: Document, nodes: Node[], field: FieldSpec): LayerOption | undefined {
  const layers = nodes.map((n) => (n.layer === undefined ? undefined : doc.layers[n.layer]))
  if (layers.length === 0 || layers.some((layer) => !layer)) return undefined
  return { color: resolveColor(doc, layers[0]!.color) ?? DEFAULT_INK, several: layers.some((layer) => layer !== layers[0]), byDefault: field.unset === 'from layer' }
}

/**
 * A property row that knows about dimension styles. For a dimension whose style defines the
 * property, the row shows that value with a small link, as something the dimension takes rather
 * than has. It may still be given a value of its own: the row is then marked as an exception, with
 * a button that gives the property back to the style.
 */
function TypedRow(props: { node: Node; nodes: Node[]; field: FieldSpec; update: Update }) {
  const { node, nodes, field, update } = props
  const styles = useStore((s) => s.doc.dimensionStyles)
  // Each of its parts says for itself what it takes from the style, in its window.
  if (field.type === 'stroke') return <StrokeRow {...props} />
  const style = nodes.length === 1 && node.type === 'dimension' && node.dimensionStyle ? styles?.[node.dimensionStyle] : undefined
  const fromStyle = style ? read(style, field.path) : undefined
  if (field.link) return <LinkedRow link={field.link} {...props} />
  if (field.twoLines) return <div className="two-line-name"><FieldRow {...props} /></div>
  if (fromStyle === undefined) return <FieldRow {...props} />
  const own = read(node, field.path) !== undefined
  // Giving it back: by having no value of its own.
  const giveBack = () => update((n) => patchFor(n, field.path, undefined))
  return (
    <div className={`typed-row${own ? ' own' : ''}`}>
      <FieldRow {...props} field={own ? field : { ...field, fallback: fromStyle as FieldSpec['fallback'], unset: msg('from its style') }} />
      {own ? (
        <IconButton title={t('Differs from its dimension style. Click to take the style’s value again')} onClick={giveBack}>
          <Undo2 size={12} />
        </IconButton>
      ) : (
        <i className="typed-mark" title={t('From its dimension style: change it there, or set a value here to make an exception')}>
          <Link2 size={11} />
        </i>
      )}
    </div>
  )
}

/** The field of an object being typed in, among those that say how they go together (`FieldSpec.link`), for the others to show that they will change. */
const Typing = createContext<{ moves: string[]; start: (moves: string[]) => void; end: (moves: string[]) => void }>({ moves: [], start: () => {}, end: () => {} })
/** For a field that changes no other. */
const NONE: string[] = []

/** How long a field changed by another stays lit, in ms, and how long after one is left what it changes in itself is its own doing. */
const LIT = 700
const OWN = 200

/**
 * A field that goes with others of its object (a stair's, whose steps share its height and its
 * length: the owner found a flat list of them did not say so). Its row looks as any other's does
 * (signs in the margin and a line over a total read as parts of the panel: the owner's finding).
 * While it is typed in, those it will change are outlined in dashes, and a card beside the panel says what changes and what stays, moving nothing in it; once it is, each
 * that did lights up a moment, as when the stair is pulled on the plan.
 */
function LinkedRow({ link, ...props }: { link: NonNullable<FieldSpec['link']>; node: Node; nodes: Node[]; field: FieldSpec; update: Update }) {
  const { node, nodes, field } = props
  const doc = useStore((s) => s.doc)
  const typing = useContext(Typing)
  const moves = link.moves ?? NONE
  const row = useRef<HTMLDivElement>(null)
  const left = useRef(-Infinity)
  const [inside, setInside] = useState(false)
  const [lit, setLit] = useState(false)
  const [onMark, setOnMark] = useState(false)
  const remarks = nodes.length === 1 ? (field.warn?.(node, doc) ?? []) : []
  const value = nodes.length === 1 ? (valueOf(field, node, doc) ?? field.implied?.(node, doc) ?? field.fallback) : undefined
  const was = useRef({ id: node.id, value })
  useEffect(() => {
    const before = was.current
    was.current = { id: node.id, value }
    // Another object selected is not a change, nor what was just typed in this very field.
    if (before.id !== node.id || before.value === undefined || before.value === value) return
    if (row.current?.contains(document.activeElement) || performance.now() - left.current < OWN) return
    setLit(true)
  }, [node.id, value])
  useEffect(() => {
    if (!lit) return
    const done = setTimeout(() => setLit(false), LIT)
    return () => clearTimeout(done)
  }, [lit, value])
  // Left, or gone while typed in (another object selected): the others have nothing more to wait for.
  useEffect(() => (inside ? () => typing.end(moves) : undefined), [inside])
  return (
    <div
      ref={row}
      className={`linked-row${field.twoLines ? ' two-line-name' : ''}${typing.moves.includes(link.key) ? ' will-change' : ''}${lit ? ' changed' : ''}${remarks.length ? ' warned' : ''}`}
      onFocus={(e) => {
        // The mark beside it is not the field.
        if (!(e.target instanceof HTMLInputElement)) return
        setInside(true)
        typing.start(moves)
      }}
      onBlur={() => {
        left.current = performance.now()
        setInside(false)
      }}
    >
      <FieldRow {...props} />
      {/* Beside its field, not in it: in its label, it was read with its name, and coming and going it made the field anew under a drag. */}
      {remarks.length > 0 && (
        <span className="field-mark" onPointerEnter={() => setOnMark(true)} onPointerLeave={() => setOnMark(false)}>
          <Warned remarks={remarks} />
        </span>
      )}
      {/* One card at a time: that of the mark, while the pointer is on it. */}
      {inside && link.moved && !(onMark && remarks.length > 0) && <Beside row={row}>{t(link.moved)}</Beside>}
    </div>
  )
}

/** What is said beside a heading of a number that has no row under it (how high the steps of a stair are). */
function Aside({ node, field }: { node: Node; field: FieldSpec }) {
  const doc = useStore((s) => s.doc)
  usePrefs((prefs) => prefs.unit)
  const value = Number(valueOf(field, node, doc))
  return (
    <span className="section-aside" title={t(field.label)}>
      {t(field.aside!, { value: field.length ? formatLength(value) : String(value) })}
    </span>
  )
}

/** A line said beside the panel, level with a row of it, where there is room: what the row does, without moving the rows under it. */
function Beside({ row, children }: { row: RefObject<HTMLElement | null>; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const panel = row.current?.closest('[data-panel]')?.getBoundingClientRect()
      const own = row.current?.getBoundingClientRect()
      const size = card.current?.getBoundingClientRect()
      if (!panel || !own || !size) return
      const left = [panel.left - 6 - size.width, panel.right + 6].find((x) => x >= 6 && x + size.width <= window.innerWidth - 6)
      setAt(left === undefined || own.bottom < panel.top || own.top > panel.bottom ? null : { left, top: own.top + (own.height - size.height) / 2 })
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [])
  return createPortal(
    <div ref={card} className="tip-card tip-plain" role="status" style={at ?? { left: -9999, top: -9999 }}>
      {children}
    </div>,
    document.body,
  )
}

/**
 * Fields on one row (`rowsOf`): X, Y and Z, a width, depth and height. A size can keep its
 * proportions: the others of the row then change by as much, each object in its own proportions.
 * What has no size yet has none to keep.
 */
function GroupRow({ fields, ...props }: { node: Node; nodes: Node[]; fields: FieldSpec[]; update: Update }) {
  const row = rowName(fields)
  const kept = usePrefs((prefs) => prefs.keepProportions) && row.size
  const others = (own: FieldSpec) => fields.filter((field) => field !== own)
  // A property of the node: the others are set in the same patch, each in its own place.
  const along = (own: FieldSpec): Update => (patch) =>
    props.update((n) => {
      const next = patch(n)
      const [was, to] = [read(n, own.path), read({ ...n, ...next }, own.path)]
      if (typeof was !== 'number' || typeof to !== 'number' || !(was > 0) || !(to > 0)) return next
      let merged = { ...n, ...next } as Node
      let out = next
      for (const other of others(own)) {
        const far = read(n, other.path)
        if (typeof far !== 'number' || other.set) continue
        const more = patchFor(merged, other.path, tidy((far * to) / was))
        merged = { ...merged, ...more } as Node
        out = { ...out, ...more }
      }
      return out
    })
  // What its own reading and setting gives (`get`, `set`): the others by theirs, each set on what the
  // one before made, as two of them may set one property (a view's frame, its width and its height).
  const setAlong = (own: FieldSpec): FieldSpec => ({
    ...own,
    set: (n, value, now) => {
      const was = valueOf(own, n, now)
      let ops = own.set!(n, value, now)
      if (typeof was !== 'number' || typeof value !== 'number' || !(was > 0) || !(value > 0)) return ops
      let doc = applyOps(now, ops)
      for (const other of others(own)) {
        const far = valueOf(other, n, now)
        const at = doc.nodes[n.id]
        if (typeof far !== 'number' || !other.set || !at) continue
        const more = other.set(at, tidy((far * value) / was), doc)
        doc = applyOps(doc, more)
        ops = [...ops, ...more]
      }
      return ops
    },
  })
  return (
    <FieldPair label={t(row.label)} lock={row.size && <ProportionLock />} three={fields.length === 3}>
      {fields.map((field) => (
        <TypedRow key={field.path} {...props} field={kept && field.set ? setAlong(field) : field} update={kept && !field.set ? along(field) : props.update} />
      ))}
    </FieldPair>
  )
}

/**
 * A line's colour, weight and kind of line in one row (`parts`): a swatch of its colour, a sample
 * of the line as thick and as dashed as it is, and its weight, opening a window they are set in,
 * each on its row as before (`TypedRow`: what a dimension takes from its style still says so).
 */
function StrokeRow({ node, nodes, field, update }: { node: Node; nodes: Node[]; field: FieldSpec; update: Update }) {
  const doc = useStore((s) => s.doc)
  const [colorPart, weightPart, dashPart] = field.parts!
  // What a node has: its own, else its dimension style's; an extension line with none has the dimension line's.
  const had = (n: Node, path: string): unknown => {
    const of = n.type === 'dimension' && n.dimensionStyle ? doc.dimensionStyles?.[n.dimensionStyle] : undefined
    return read(n, path) ?? (of ? read(of, path) : undefined)
  }
  const has = (n: Node, part: FieldSpec): unknown => had(n, part.path) ?? (part.path.startsWith('extension.') ? had(n, part.path.replace('extension.', 'style.')) : undefined)
  /** A part's value for the objects selected, `mixed` when they differ. */
  const value = (part: FieldSpec) => {
    const seen = nodes.map((n) => JSON.stringify(has(n, part) ?? null))
    return seen.some((one) => one !== seen[0]) ? { mixed: true as const } : { mixed: false as const, value: has(node, part) }
  }
  const [color, weight, dash] = [value(colorPart), value(weightPart), value(dashPart)]
  const layer = layerChoice(doc, nodes, { ...colorPart, unset: 'from layer' })
  const { linked, followsLayer, shown } = colorState(doc, color.mixed ? undefined : (color.value as string | undefined), '#1f1f1f', layer)
  const pixels = weight.mixed ? undefined : ((weight.value as number | undefined) ?? 1)
  return (
    // Not a label: a label would hand every click to the button inside, opening its window again.
    <div className="field stroke-field">
      <span>{t(field.label)}</span>
      <StrokeChoice
        label={t(field.label)}
        color={color.mixed ? undefined : shown}
        linked={!!linked}
        followsLayer={followsLayer}
        mm={pixels === undefined ? undefined : penOf(pixels)}
        dash={dash.mixed ? undefined : ((dash.value as number[] | undefined) ?? null)}
      >
        {field.parts!.map((part) => (
          <TypedRow key={part.path} node={node} nodes={nodes} field={part} update={update} />
        ))}
      </StrokeChoice>
    </div>
  )
}

/** What each symbol of a line's end looks like, drawn at the right-hand end of a short line. */
const END_SHAPES: Record<string, React.ReactNode> = {
  none: null,
  arrow: <path d="M22 9 14 5.5v7z" fill="currentColor" stroke="none" />,
  'open-arrow': <path d="M14.5 5 22 9l-7.5 4" fill="none" />,
  dot: <circle cx="19.5" cy="9" r="2.6" fill="currentColor" stroke="none" />,
  tick: <path d="M16.5 13.5 22.5 4.5" />,
}

/**
 * The symbols a line can end in, as a row of small pictures to pick from: each shows the end of
 * a line with that symbol on it, turned the way that end of the line points.
 */
function EndPicker(props: { side: 'start' | 'end'; options: Option[]; value: string | undefined; onPick: (value: string) => void }) {
  return (
    <PictureRow
      className="line-end-picker"
      value={props.value}
      onPick={props.onPick}
      choices={props.options.map((option) => ({
        value: option.value,
        name: t(option.label),
        picture: (
          <svg width="26" height="18" viewBox="0 0 26 18" fill="none" stroke="currentColor" strokeWidth={PICTURE_LINE} strokeLinecap="round" strokeLinejoin="round" style={props.side === 'start' ? { transform: 'scaleX(-1)' } : undefined}>
            <path d={option.value === 'arrow' ? 'M3 9h12' : option.value === 'dot' ? 'M3 9h14' : 'M3 9h19'} />
            {END_SHAPES[option.value]}
          </svg>
        ),
      }))}
    />
  )
}

/**
 * What a section shows besides its fields, under its title (untranslated, as a field's `section`):
 * before them or after them. A wall's material, its ends, a group's contents, what a placement is of.
 */
export interface SectionExtra {
  title: string
  before?: ReactNode
  after?: ReactNode
}

/**
 * Fields grouped under their section headings, in the order the sections first appear. A section
 * only `extras` have comes after Geometry (first, when there is none), in the order they give, so
 * that every object reads alike: where it is, then what is its own, then its look.
 */
export function Sections({ node, nodes = [node], fields, update, pick, extras = [] }: { node: Node; nodes?: Node[]; fields: FieldSpec[]; update: Update; pick?: boolean; extras?: SectionExtra[] }) {
  // A field that does not apply to every object selected is left out.
  const doc = useStore((s) => s.doc)
  const shown = fields.filter((f) => !f.when || nodes.every((n) => f.when!(n, doc)))
  const titles = [...new Set(shown.map((f) => f.section ?? GEOMETRY))]
  let at = titles.includes(GEOMETRY) ? titles.indexOf(GEOMETRY) + 1 : 0
  // Each part that is not one of the fields' goes after the one before it in the list: after Geometry, or after a part of the fields it follows.
  for (const { title } of extras) {
    if (titles.includes(title)) {
      if (title !== GEOMETRY) at = titles.indexOf(title) + 1
      continue
    }
    if (title === GEOMETRY) titles.unshift(title)
    else titles.splice(at, 0, title)
    at++
  }
  // A single wall can have its lines styled one by one; the view follows what the wall says, and the button opens it.
  const wall = nodes.length === 1 && node.type === 'wall' ? node : null
  const [byEdge, setByEdge] = useState(false)
  const split = !!wall && (byEdge || !!wall.edges)
  const [moves, setMoves] = useState<string[]>(NONE)
  // Left for another field, which has said its own by then, it ends nothing.
  const typing = useMemo(() => ({ moves, start: setMoves, end: (own: string[]) => setMoves((now) => (now === own ? NONE : now)) }), [moves])
  const asideOf = (title: string) => {
    const field = nodes.length === 1 ? shown.find((f) => f.aside && (f.section ?? GEOMETRY) === title) : undefined
    return field && <Aside node={node} field={field} />
  }
  return (
    <Typing.Provider value={typing}>
      {titles.map((title) => (
        <Section
          key={title}
          title={t(title)}
          // Where the look of the selection is changed is where it can be taken from another object.
          action={
            pick && title === titles.find((other) => LOOK_SECTIONS.includes(other) && shown.some((f) => (f.section ?? GEOMETRY) === other && (f.type === 'stroke' || f.type === 'fill'))) ? (
              <span className="section-actions">
                {wall && (
                  <IconButton
                    title={split ? t('One look for the whole wall: its lines lose the looks of their own') : t('A look for each line of the wall: its faces and its ends')}
                    active={split}
                    onClick={() => {
                      if (split && wall.edges) apply([{ op: 'update_node', id: wall.id, patch: { edges: null } }])
                      setByEdge(!split)
                    }}
                  >
                    <SquareSplitHorizontal size={13} />
                  </IconButton>
                )}
                <IconButton title={t('Copy the look of another object: click it on the drawing')} onClick={() => setTool('eyedropper')}>
                  <Pipette size={13} />
                </IconButton>
              </span>
            ) : asideOf(title)
          }
        >
          {extras.map((extra, i) => extra.title === title && <Fragment key={`before ${i}`}>{extra.before}</Fragment>)}
          {nests(rowsOf(shown.filter((f) => !f.aside && (f.section ?? GEOMETRY) === title))).map((rows) => {
            const drawn = rows.map((row) =>
              row.length > 1 ? <GroupRow key={row[0].path} node={node} nodes={nodes} fields={row} update={update} /> : <TypedRow key={row[0].path} node={node} nodes={nodes} field={row[0]} update={update} />,
            )
            // What changes with the choice over it, set in under it.
            return rows[0][0].nested ? (
              <div key={rows[0][0].path} className="field-nest">
                {drawn}
              </div>
            ) : (
              drawn
            )
          })}
          {title === LOOK && wall && split && <WallEdges wall={wall} />}
          {/* A view's a-b is the line on the plan it looks at, not a length of its own to set. */}
          {title === GEOMETRY && nodes.length === 1 && 'a' in node && node.type !== 'elevation' && node.type !== 'camera' && <LengthRow node={node} />}
          {title === GEOMETRY && nodes.length === 1 && (node.type === 'wall' || node.type === 'line') && <AngleRow node={node} />}
          {extras.map((extra, i) => extra.title === title && <Fragment key={`after ${i}`}>{extra.after}</Fragment>)}
        </Section>
      ))}
    </Typing.Provider>
  )
}

/** The rows of a section in runs: those set in under a choice (`nested`) together, each other one alone. */
function nests(rows: FieldSpec[][]): FieldSpec[][][] {
  const runs: FieldSpec[][][] = []
  for (const row of rows) {
    const last = runs.at(-1)
    if (row[0].nested && last?.[0][0].nested) last.push(row)
    else runs.push([row])
  }
  return runs
}

/** How far off level or upright, in degrees, a line is said to be nearly so: further, the angle is meant. */
const NEARLY = 1
/**
 * How far one end must be off the level or upright through the other, in mm, for the line to be
 * said not quite so: less is the noise of working points out, which drawing tidies to 0.001 mm.
 */
const DRIFT = 0.005

type Straight = Extract<Node, { a: unknown; b: unknown }>

/**
 * The end that stays where it is when a line or a wall is turned or made longer: its start, unless
 * only its start is free, so as not to move the walls that meet it at its end.
 */
function keptEnd(doc: Document, node: Straight): 'a' | 'b' {
  return node.type === 'wall' && wallEndsOf(doc, node, 'a').length === 1 && wallEndsOf(doc, node, 'b').length > 1 ? 'b' : 'a'
}

/** What else moves with the end of a line that moves: for a wall, the walls joined there. */
function endsMoving(doc: Document, node: Straight, end: 'a' | 'b') {
  return node.type === 'wall' ? wallEndsOf(doc, node, end) : [{ wall: node, end }]
}

const tidy = (n: number) => Math.round(n * 1e6) / 1e6

/**
 * The length of a wall or a line, round the curve for a curved wall. Typed, or dragged, it makes it
 * longer or shorter in its own direction, its kept end (`keptEnd`) where it is; a curved wall keeps
 * its shape, bowing out in proportion. The walls that meet the end that moves follow it. A curved
 * divider's is only shown: it goes no one way to grow in.
 */
function LengthRow({ node }: { node: Straight }) {
  const measure = (n: Straight) => (n.type === 'wall' ? wallLength(n) : n.type === 'divider' ? dividerLength(n) : lengthOf(n))
  const length = measure(node)
  // A line of no length has no direction to grow in.
  if (lengthOf(node) < 1e-6 || (node.type === 'divider' && node.through?.length)) {
    return (
      <label className="field">
        <span>{t('Length')}</span>
        <output>{formatLength(length)}</output>
      </label>
    )
  }
  const resize = (to: number) => {
    // Read afresh: dragging the number writes many times.
    const doc = useStore.getState().doc
    const now = doc.nodes[node.id] as Straight | undefined
    if (!now || !(to > 0)) return
    const k = to / measure(now)
    const kept = keptEnd(doc, now)
    const moving = kept === 'a' ? 'b' : 'a'
    const from = now[kept]
    const p = { x: tidy(from.x + (now[moving].x - from.x) * k), y: tidy(from.y + (now[moving].y - from.y) * k) }
    const bulge = now.type === 'wall' && now.bulge ? { bulge: tidy(now.bulge * k) } : {}
    apply(endsMoving(doc, now, moving).map(({ wall, end }): Op => ({ op: 'update_node', id: wall.id, patch: { [end]: p, ...(wall.id === now.id ? bulge : {}) } })))
  }
  return <Field label={t('Length')} numeric length min={1} value={length} onCommit={resize} />
}

/** An angle of a few hundred-thousandths of a degree written so that it shows, rather than as 0. */
const smallAngle = (degrees: number) => formatAngle(degrees, degrees >= 0.001 ? 3 : Math.min(8, 1 - Math.floor(Math.log10(degrees))))

/**
 * The direction of a wall or a line, counter-clockwise from the right as angles are drawn, to a
 * thousandth of a degree, so that one a hair off level shows it; when it is nearly but not quite
 * level or upright, a note says so with a button that sets it straight. Typed, or dragged with Alt
 * by whole degrees, it turns about its start, its length kept, unless only its start is free: then
 * about its end, so as not to move the walls that meet it there. The walls that meet the end that
 * moves follow it, as when that end is dragged.
 */
function AngleRow({ node }: { node: NodeOf<'wall'> | NodeOf<'line'> }) {
  const doc = useStore((s) => s.doc)
  const d = { x: node.b.x - node.a.x, y: node.b.y - node.a.y }
  const length = Math.hypot(d.x, d.y)
  if (length < 1e-6) return null
  const degrees = ((((Math.atan2(-d.y, d.x) * 180) / Math.PI) % 360) + 360) % 360
  const shown = (Math.round(degrees * 1000) / 1000) % 360
  const square = Math.round(degrees / 90) * 90
  const off = Math.abs(degrees - square)
  const kept = keptEnd(doc, node)
  const moving = kept === 'a' ? 'b' : 'a'
  const ends = endsMoving(doc, node, moving)
  const turn = (to: number) => {
    const angle = (to * Math.PI) / 180
    const along = { x: length * Math.cos(angle), y: -length * Math.sin(angle) }
    const from = node[kept]
    const sign = kept === 'a' ? 1 : -1
    // Level, the end takes the very y of the other; upright, its very x: tidied, it would be a hair off.
    const p = { x: Math.abs(along.x) < 1e-9 ? from.x : tidy(from.x + sign * along.x), y: Math.abs(along.y) < 1e-9 ? from.y : tidy(from.y + sign * along.y) }
    apply(ends.map(({ wall, end }): Op => ({ op: 'update_node', id: wall.id, patch: { [end]: p } })))
  }
  return (
    <>
      <Field label={t('Angle')} numeric suffix="°" value={shown} decimals={3} snap={1} onCommit={(to: number) => turn(to)} />
      {length * Math.sin((off * Math.PI) / 180) >= DRIFT && off < NEARLY && (
        <p className="hint warning">
          {square % 180 === 0 ? t('Not quite level: {angle}° off', { angle: smallAngle(off) }) : t('Not quite upright: {angle}° off', { angle: smallAngle(off) })}{' '}
          <button type="button" className="text-button" onClick={() => turn(square)}>
            {t('Straighten')}
          </button>
        </p>
      )}
    </>
  )
}

/**
 * What a number taken from its level when it has none of its own (`auto` of its field) follows,
 * and a button to the level, to change it there (Properties with nothing selected, on that field).
 */
function AutoSaid({ node, value, auto }: { node: Node; value: number | undefined; auto: NonNullable<FieldSpec['auto']> }) {
  const doc = useStore((s) => s.doc)
  const level = rootOf(doc, node.parent)
  const onLevel = level?.type === 'level' ? level : undefined
  const words = { level: onLevel?.name ?? '', value: value === undefined ? '' : formatLength(value) }
  const said = !onLevel ? auto.alone : auto.untied && !((onLevel[auto.field] ?? 0) > 0) ? auto.untied : auto.tied
  return (
    <>
      <p>{t(said, words)}</p>
      {onLevel && (
        <button type="button" className="tip-action" data-go-level onClick={() => editLevelHeight(onLevel.id, auto.field)}>
          {t(auto.go, words)}
        </button>
      )}
    </>
  )
}

/** The card of a number that follows its level, or of the button that makes it follow again. */
function AutoCard({ title, said, more, close }: { title: string; said: ReactNode; more: string; close: () => void }) {
  return (
    // Going to the level closes it, once gone there (on the way back up: React runs the capture apart).
    <div onClick={(e) => (e.target as HTMLElement).closest('[data-go-level]') && close()}>
      <p className="tip-title">{title}</p>
      {said}
      <p className="tip-faint">{more}</p>
    </div>
  )
}

/** After a number that is not right as it is (a stair whose steps are too high): a mark, and from it what is wrong and what would be better. */
function Warned({ remarks }: { remarks: Remark[] }) {
  usePrefs((prefs) => prefs.unit)
  const said = remarks.map(({ text, lengths, counts }) => t(text, { ...counts, ...Object.fromEntries(Object.entries(lengths ?? {}).map(([name, mm]) => [name, formatLength(mm)])) }))
  return (
    <Tip
      tip={() => (
        <div>
          {said.map((sentence) => (
            <p key={sentence}>{sentence}</p>
          ))}
        </div>
      )}
    >
      <button type="button" className="field-warning" aria-label={said.join(' ')}>
        <TriangleAlert size={13} />
      </button>
    </Tip>
  )
}

/** After a number of its own where it could follow its level: clicked, it follows it again. */
function FollowAgain({ said, put }: { said: ReactNode; put: () => void }) {
  return (
    <Tip tip={(close) => <AutoCard title={t('Your own value')} said={said} more={t('Click to follow it again.')} close={close} />}>
      <button type="button" className="follow-again" aria-label={t('Follow it again')} onClick={put}>
        <Undo2 size={12} />
      </button>
    </Tip>
  )
}
