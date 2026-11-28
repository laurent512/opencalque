import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, Copy, FileInput, Plus, Trash2 } from 'lucide-react'
import {
  BOND_OFFSETS,
  FAMILY_STARTS,
  familyOf,
  familyPattern,
  familyToCopy,
  hatchStrokes,
  HATCH_PATTERNS,
  HATCH_WEIGHT,
  nodePrimitives,
  patternOps,
  PATTERNS,
  primitiveOutlines,
  readPat,
  removePatternOps,
  SCATTER_SHAPES,
  shapesFamily,
  type Document,
  type DrawingPattern,
  type FamilyPattern,
  type MillimetreLines,
  type PatternFamily,
} from '@opencalque/core'
import { registry } from '../extensions'
import { nameOf, PatternPicture } from '../FillChoice'
import { msg, t } from '../i18n'
import { MoreMenu } from '../MoreMenu'
import { PanelActions, PanelSearch, SearchToggle } from '../panelHead'
import { platform } from '../platform'
import { Select } from '../Select'
import { apply, useSettledDoc, useStore } from '../store'
import { Field, IconButton, YesNo } from '../ui'
import { formatAngle, formatLength, formatNumber, parseLength } from '../units'
import { ask, toast } from '../windows'
import { addPattern, openPattern, searchable, useDrill, type PatFile } from './drill'
import { WeightChoice } from '../WeightChoice'

/*
 * The Patterns panel: the patterns a fill can be hatched with, the drawing's own first, then those
 * that ship, in one list. A click on one shows its settings in the panel, in place of the list: those of the
 * drawing are made of a family with its sizes (bricks, herringbone, a scatter of stones…), of
 * shapes drawn on the plan (Object › Make into a pattern), or of the lines of a .pat file of CAD
 * programs, each change applied at once; one that ships is shown, to be copied and changed. Under
 * the settings, the pattern as it will be drawn, with the tile it repeats and its two steps.
 */

/** The families offered, by what they make. 'shapes' is offered only for a pattern made of shapes. */
const FAMILIES: [type: PatternFamily['type'], name: string][] = [
  ['bond', msg('Bricks, tiles or planks')],
  ['herringbone', msg('Herringbone')],
  ['basketweave', msg('Basketweave')],
  ['hexagons', msg('Hexagons')],
  ['lines', msg('Lines')],
  ['scatter', msg('Scattered stones or dots')],
  ['lineset', msg('Lines of a .pat file')],
  ['shapes', msg('Shapes from the plan')],
]

const OFFSETS: [offset: number, name: string][] = [
  [BOND_OFFSETS[1], msg('Half')],
  [BOND_OFFSETS[2], msg('A third')],
  [BOND_OFFSETS[3], msg('A quarter')],
  [BOND_OFFSETS[0], msg('None (stacked)')],
]

const SHAPES: Record<(typeof SCATTER_SHAPES)[number], string> = {
  stones: msg('Stones'),
  pebbles: msg('Pebbles'),
  concrete: msg('Stones and specks'),
  dots: msg('Dots'),
}

const INCH = 25.4

/** How many fills and materials of the drawing are hatched with a pattern. */
function usesOf(doc: Document, id: string): number {
  let uses = 0
  for (const node of Object.values(doc.nodes)) if (node.style?.pattern?.kind === id) uses++
  for (const material of Object.values(doc.materials ?? {})) if (material.pattern?.kind === id) uses++
  return uses
}

/**
 * Makes a pattern of what is selected: its lines and shapes, one tile being the box round them,
 * laid in rows as they are; then shows it in the Patterns panel, where each row may be moved along.
 */
export function patternFromSelection(): void {
  const { doc, selection } = useStore.getState()
  const ctx = { doc, registry, depth: 0 }
  const family = shapesFamily(primitiveOutlines(selection.flatMap((id) => (doc.nodes[id] ? nodePrimitives(doc.nodes[id], ctx) : []))))
  if (!family) return toast(t('Select lines or shapes to make a pattern of them'))
  openPattern(addPattern(family, t('Pattern from the plan')))
}

/** The name a pattern of a .pat file is given: its own, in lower case after the first letter. */
const patName = (name: string) => name.charAt(0) + name.slice(1).toLowerCase().replace(/[_-]+/g, ' ')

/** The lines of the pattern taken from a .pat file, in mm. */
function linesOf(file: PatFile): MillimetreLines[] {
  const scale = file.unit === 'inch' ? INCH : 1
  return file.patterns[file.picked].lines.map((line) => ({
    angle: line.angle,
    gap: line.gap * scale,
    ...(line.origin ? { origin: [line.origin[0] * scale, line.origin[1] * scale] } : {}),
    ...(line.shift ? { shift: line.shift * scale } : {}),
    ...(line.dashes ? { dashes: line.dashes.map((length) => length * scale) } : {}),
  }))
}

/** Reads a .pat file the user picks: its patterns, the first taken, in the unit it says. Null when none was picked or none found. */
async function pickPat(): Promise<PatFile | null> {
  const opened = await platform.open(['pat'])
  if (!opened) return null
  const { patterns, unit } = readPat(opened.content)
  if (patterns.length === 0) {
    toast(t('No pattern found in {name}', { name: opened.name }))
    return null
  }
  return { patterns, picked: 0, unit: unit ?? 'mm' }
}

/** Adds a pattern taken from a .pat file and shows it, with the other patterns of the file to choose from. */
async function importPat(): Promise<void> {
  const file = await pickPat()
  if (file) openPattern(addPattern({ type: 'lineset', angle: 0, lines: linesOf(file) }, patName(file.patterns[0].name)), file)
}

export function Patterns() {
  const shown = useDrill((s) => s.pattern)
  const own = useStore((s) => s.doc.patterns)
  if (shown && own && Object.hasOwn(own, shown)) return <PatternSettings key={shown} pattern={own[shown]} />
  if (shown && Object.hasOwn(PATTERNS, shown)) return <ShippedPattern key={shown} kind={shown} />
  return <PatternList />
}

/** A pattern on one row: its picture and its name, and for one of the drawing's, how much is hatched with it. A click shows its settings. */
function PatternRow({ kind, uses, onDelete }: { kind: string; uses?: number; onDelete?: () => void }) {
  return (
    <div className="row pattern-row" role="button" tabIndex={0} onClick={(e) => !(e.target instanceof Element && e.target.closest('button')) && openPattern(kind)} onKeyDown={(e) => e.key === 'Enter' && openPattern(kind)}>
      <PatternPicture kind={kind} />
      <span className="pattern-row-name">{nameOf(kind)}</span>
      {uses !== undefined && (
        <span className="faint uses" title={t('Fills and materials hatched with it')}>
          {uses}
        </span>
      )}
      {onDelete && (
        <IconButton title={t('Delete this pattern')} onClick={onDelete}>
          <Trash2 size={13} />
        </IconButton>
      )}
    </div>
  )
}

/** Takes a pattern of the drawing away, asking first when something is hatched with it. */
function remove(doc: Document, pattern: DrawingPattern, then?: () => void): void {
  const run = () => {
    apply(removePatternOps(useStore.getState().doc, pattern.id))
    then?.()
  }
  if (usesOf(doc, pattern.id) === 0) return run()
  ask({ title: t('Delete the pattern {name}?', { name: pattern.name }), message: t('What is hatched with it keeps its colour, without a pattern.'), action: t('Delete'), run })
}

function PatternList() {
  const doc = useSettledDoc()
  const search = useDrill((s) => s.patternSearch)
  const searching = useDrill((s) => s.patternSearching)
  const setSearch = (patternSearch: string) => useDrill.setState({ patternSearch })
  const setSearching = (patternSearching: boolean) => useDrill.setState({ patternSearching, ...(patternSearching ? {} : { patternSearch: '' }) })
  const own = Object.values(doc.patterns ?? {})
  const add = () => openPattern(addPattern())
  const wanted = searchable(search.trim())
  const shown = (kind: string) => wanted === '' || searchable(nameOf(kind)).includes(wanted)
  const ownShown = own.filter((pattern) => shown(pattern.id))
  const shippedShown = HATCH_PATTERNS.filter(shown)
  return (
    <section className="section untitled patterns-panel">
      <PanelActions>
        <span className="section-actions">
          <SearchToggle open={searching} onToggle={setSearching} label={t('Search the patterns…')} />
          <IconButton title={t('New pattern')} onClick={add}>
            <Plus size={14} />
          </IconButton>
          <MoreMenu title={t('More actions')} actions={[{ label: t('Import .pat…'), icon: <FileInput size={14} />, run: importPat }]} />
        </span>
      </PanelActions>
      <PanelSearch open={searching} value={search} onChange={setSearch} onClose={() => setSearching(false)} placeholder={t('Search the patterns…')} />
      {ownShown.length + shippedShown.length === 0 && <p className="hint">{t('Nothing matches.')}</p>}
      {/* One list, not told apart (the owner's choice): those made in this drawing first, as they are the ones being worked on. */}
      {ownShown.map((pattern) => (
        <PatternRow key={pattern.id} kind={pattern.id} uses={usesOf(doc, pattern.id)} onDelete={() => remove(doc, pattern)} />
      ))}
      {shippedShown.map((kind) => (
        <PatternRow key={kind} kind={kind} />
      ))}
    </section>
  )
}

/** The row at the top of a pattern's settings: back to the list, and the pattern's name. */
function Back({ title }: { title: string }) {
  return (
    <div className="drill-head">
      <button className="drill-back" title={t('Back to the list')} aria-label={t('Back to the list')} onClick={() => useDrill.setState({ pattern: null, file: null })}>
        <ChevronLeft size={15} />
      </button>
      <span className="drill-title">{title}</span>
    </div>
  )
}

/** A pattern that ships: shown as it is drawn, and copied into the drawing to be changed. */
function ShippedPattern({ kind }: { kind: string }) {
  const definition = PATTERNS[kind]
  const family = familyToCopy(kind, definition)
  const copy = () => family && openPattern(addPattern(family, t('{name} (copy)', { name: nameOf(kind) })))
  return (
    <section className="section untitled pattern-settings">
      <Back title={nameOf(kind)} />
      <PatternPreview made={{ ...definition, angle: definition.angle ?? 0 }} />
      <p className="hint">{t('Make a copy of this pattern to change its sizes.')}</p>
      {family && (
        <button className="text-button drill-action" onClick={copy}>
          <Copy size={13} /> {t('Make a copy')}
        </button>
      )}
    </section>
  )
}

/** How often, at most, a size dragged with Alt is given to the drawing, in ms: what it hatches is drawn again each time. */
const DRAWN_EVERY = 120

/**
 * A family being changed: shown at once (the fields, the preview), and given to the drawing (`write`)
 * at once too, but no more than every `DRAWN_EVERY` ms while it keeps changing, as a size dragged
 * with Alt does at every pixel: a pattern hatching large floors takes longer to draw again than a
 * frame, and the preview would wait for it. The last value is always given, and before the drag is
 * let go, so that the drag stays one step to undo.
 */
function useDraft(stored: PatternFamily, write: (family: PatternFamily, name?: string) => void) {
  const [draft, setDraft] = useState<PatternFamily | null>(null)
  const waiting = useRef<{ family: PatternFamily; name?: string } | null>(null)
  const timer = useRef<number | null>(null)
  const writeRef = useRef(write)
  writeRef.current = write
  const flush = () => {
    const next = waiting.current
    waiting.current = null
    if (next) writeRef.current(next.family, next.name)
  }
  const tick = () => {
    if (waiting.current) {
      flush()
      timer.current = window.setTimeout(tick, DRAWN_EVERY)
    } else {
      timer.current = null
      setDraft(null)
    }
  }
  useEffect(() => {
    // Given before the drag that made it ends (the field lets go of the gesture on pointerup).
    window.addEventListener('pointerup', flush, true)
    return () => {
      window.removeEventListener('pointerup', flush, true)
      if (timer.current !== null) window.clearTimeout(timer.current)
      flush()
    }
  }, [])
  const commit = (family: PatternFamily, name?: string) => {
    setDraft(family)
    waiting.current = { family, name }
    if (timer.current === null) tick()
  }
  return { family: draft ?? stored, commit }
}

/** The settings of a pattern of the drawing, each change applied at once. */
function PatternSettings({ pattern }: { pattern: DrawingPattern }) {
  const file = useDrill((s) => s.file)
  const doc = useSettledDoc()
  const stored = useMemo(() => familyOf(pattern), [pattern])
  const { family, commit } = useDraft(stored, (next, name) => apply(patternOps(useStore.getState().doc, name ?? pattern.name, next, pattern.id)))
  const set = (patch: Partial<PatternFamily>) => commit({ ...family, ...patch } as PatternFamily)
  const take = (next: PatFile) => {
    useDrill.setState({ file: next })
    commit({ type: 'lineset', angle: family.angle, lines: linesOf(next) }, patName(next.patterns[next.picked].name))
  }
  return (
    <section className="section untitled pattern-settings">
      <Back title={pattern.name} />
      <Field label={t('Name')} value={pattern.name} onCommit={(name: string) => name.trim() && apply([{ op: 'update_pattern', id: pattern.id, patch: { name: name.trim() } }])} />
      <label className="field">
        <span>{t('Made of')}</span>
        <Select
          aria-label={t('Made of')}
          value={family.type}
          options={FAMILIES.filter(([type]) => type !== 'shapes' || family.type === 'shapes').map(([type, label]) => ({ value: type, label: t(label) }))}
          onChange={(type) => {
            useDrill.setState({ file: null })
            commit({ ...(FAMILY_STARTS as Record<string, PatternFamily>)[type], angle: family.angle } as PatternFamily)
          }}
        />
      </label>
      {file && family.type === 'lineset' && (
        <>
          <label className="field">
            <span>{t('Pattern')}</span>
            <Select
              aria-label={t('Pattern of the file')}
              value={String(file.picked)}
              search={file.patterns.length > 12 ? t('Find a pattern') : undefined}
              options={file.patterns.map((one, i) => ({ value: String(i), label: one.name, title: one.description || undefined }))}
              onChange={(picked) => take({ ...file, picked: Number(picked) })}
            />
          </label>
          <label className="field">
            <span>{t('File in')}</span>
            <Select
              aria-label={t('Unit of the file')}
              value={file.unit}
              options={[
                { value: 'mm', label: t('Millimetres') },
                { value: 'inch', label: t('Inches') },
              ]}
              onChange={(unit) => take({ ...file, unit: unit as 'mm' | 'inch' })}
            />
          </label>
        </>
      )}
      <FamilyFields family={family} set={set} />
      <Field label={t('Angle')} numeric suffix="°" value={family.angle} onCommit={(angle: number) => set({ angle })} />
      <div className="field">
        <span>{t('Weight')}</span>
        <WeightChoice
          value={pattern.strokeWidth ?? HATCH_WEIGHT}
          label={t('Weight of the strokes, as printed')}
          onPick={(pixels) => apply([{ op: 'update_pattern', id: pattern.id, patch: { strokeWidth: pixels === null || pixels === HATCH_WEIGHT ? null : pixels } }])}
        />
      </div>
      <PatternPreview made={familyPattern(family)} />
      <p className="hint pattern-uses">{t('Fills and materials hatched with it: {n}', { n: usesOf(doc, pattern.id) })}</p>
      <div className="drill-actions">
        <button className="text-button drill-action" onClick={() => remove(doc, pattern, () => useDrill.setState({ pattern: null, file: null }))}>
          <Trash2 size={13} /> {t('Delete')}
        </button>
      </div>
    </section>
  )
}

/** The sizes of a family, each in a field of its own. */
function FamilyFields({ family, set }: { family: PatternFamily; set: (patch: Partial<PatternFamily>) => void }) {
  const length = (label: string, value: number, key: string) => (
    <Field key={key} label={t(label)} numeric length min={0.5} value={value} onCommit={(next: number) => next > 0 && set({ [key]: next } as Partial<PatternFamily>)} />
  )
  switch (family.type) {
    case 'lines':
      return (
        <>
          {length(msg('Gap'), family.gap, 'gap')}
          <div className="field">
            <span>{t('Crossed')}</span>
            <YesNo label={t('Crossed')} value={!!family.crossed} onChange={(crossed) => set({ crossed })} />
          </div>
          <Field label={t('Dash')} numeric length optional value={family.dash ?? ''} placeholder={t('full line')} onCommit={(dash: number | undefined) => set({ dash: dash && dash > 0 ? dash : undefined, space: dash && dash > 0 ? (family.space ?? dash / 2) : undefined })} />
          {family.dash ? length(msg('Space'), family.space ?? family.dash / 2, 'space') : null}
        </>
      )
    case 'bond':
      return (
        <>
          {length(msg('Length'), family.length, 'length')}
          {length(msg('Course'), family.height, 'height')}
          <label className="field">
            <span>{t('Offset')}</span>
            <Select
              aria-label={t('Offset')}
              value={String(OFFSETS.find(([offset]) => Math.abs(offset - family.offset) < 1e-6)?.[0] ?? family.offset)}
              options={OFFSETS.map(([offset, name]) => ({ value: String(offset), label: t(name) }))}
              onChange={(offset) => set({ offset: Number(offset) })}
            />
          </label>
        </>
      )
    case 'herringbone':
      return (
        <>
          {length(msg('Length'), family.length, 'length')}
          {length(msg('Width'), family.width, 'width')}
        </>
      )
    case 'basketweave':
      return (
        <>
          {length(msg('Square'), family.size, 'size')}
          <Field label={t('Pieces')} numeric min={2} value={family.pieces} onCommit={(pieces: number) => set({ pieces: Math.min(8, Math.max(2, Math.round(pieces))) })} />
        </>
      )
    case 'hexagons':
      return length(msg('Side'), family.size, 'size')
    case 'scatter':
      return (
        <>
          <label className="field">
            <span>{t('Of')}</span>
            <Select aria-label={t('Of')} value={family.shape} options={SCATTER_SHAPES.map((shape) => ({ value: shape, label: t(SHAPES[shape]) }))} onChange={(shape) => set({ shape: shape as (typeof SCATTER_SHAPES)[number] })} />
          </label>
          {length(msg('Size'), family.size, 'size')}
          {length(msg('Gap'), family.gap, 'gap')}
          <Field label={t('Variant')} numeric min={1} value={family.seed} onCommit={(seed: number) => set({ seed: Math.max(1, Math.round(seed)) })} />
        </>
      )
    case 'shapes':
      return (
        <>
          {length(msg('Width'), family.width, 'width')}
          {length(msg('Height'), family.height, 'height')}
          <label className="field">
            <span>{t('Offset')}</span>
            <Select
              aria-label={t('Offset')}
              value={String(OFFSETS.find(([offset]) => Math.abs(offset - family.offset) < 1e-6)?.[0] ?? family.offset)}
              options={OFFSETS.map(([offset, name]) => ({ value: String(offset), label: t(name) }))}
              onChange={(offset) => set({ offset: Number(offset) })}
            />
          </label>
          <p className="hint">{t('One tile is the box round the shapes; each row is moved along by the offset.')}</p>
        </>
      )
    case 'lineset':
      return <LineRows lines={family.lines} onChange={(lines) => set({ lines })} />
  }
}

/** A length typed in the user's unit, kept in mm; what cannot be read is put back. */
function LengthCell({ value, label, onCommit, allowZero }: { value: number; label: string; onCommit: (mm: number) => void; allowZero?: boolean }) {
  const shown = formatNumber(value)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  return (
    <input
      aria-label={label}
      title={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const mm = parseLength(text)
        if (mm === null || !Number.isFinite(mm) || (!allowZero && mm <= 0)) setText(shown)
        else if (mm !== value) onCommit(mm)
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

/** The families of lines of a .pat pattern, one row each, as the file gives them: angle, a point, shift, gap and dashes. */
function LineRows({ lines, onChange }: { lines: MillimetreLines[]; onChange: (lines: MillimetreLines[]) => void }) {
  const change = (i: number, patch: Partial<MillimetreLines>) => onChange(lines.map((line, k) => (k === i ? { ...line, ...patch } : line)))
  return (
    <div className="pattern-line-rows">
      <div className="pattern-line-row head" aria-hidden>
        <span>{t('Angle')}</span>
        <span>X</span>
        <span>Y</span>
        <span>{t('Shift')}</span>
        <span>{t('Gap')}</span>
        <span>{t('Dashes')}</span>
        <span />
      </div>
      {lines.map((line, i) => (
        <div className="pattern-line-row" key={i}>
          <input
            aria-label={t('Angle')}
            defaultValue={formatAngle(line.angle)}
            key={`a${line.angle}`}
            onBlur={(e) => {
              const angle = Number(e.target.value.replace(',', '.'))
              if (Number.isFinite(angle)) change(i, { angle })
            }}
          />
          <LengthCell label="X" allowZero value={line.origin?.[0] ?? 0} onCommit={(x) => change(i, { origin: [x, line.origin?.[1] ?? 0] })} />
          <LengthCell label="Y" allowZero value={line.origin?.[1] ?? 0} onCommit={(y) => change(i, { origin: [line.origin?.[0] ?? 0, y] })} />
          <LengthCell label={t('Shift')} allowZero value={line.shift ?? 0} onCommit={(shift) => change(i, { shift })} />
          <LengthCell label={t('Gap')} value={line.gap} onCommit={(gap) => change(i, { gap })} />
          <input
            aria-label={t('Dashes')}
            title={t('Lengths drawn and left out in turn, those left out with a minus: 10; -5')}
            placeholder={t('full line')}
            key={`d${(line.dashes ?? []).join(',')}`}
            defaultValue={(line.dashes ?? []).map((length) => formatNumber(length)).join('; ')}
            onBlur={(e) => {
              const parts = e.target.value.split(/[;]/).map((part) => part.trim()).filter((part) => part !== '')
              const dashes = parts.map((part) => (part.startsWith('-') ? -(parseLength(part.slice(1)) ?? NaN) : (parseLength(part) ?? NaN)))
              if (dashes.every(Number.isFinite)) change(i, { dashes: dashes.length > 0 ? dashes.slice(0, 32) : undefined })
            }}
          />
          <button className="icon-button" title={t('Remove these lines')} aria-label={t('Remove these lines')} disabled={lines.length === 1} onClick={() => onChange(lines.filter((_, k) => k !== i))}>
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <button className="text-button" onClick={() => onChange([...lines, { angle: 0, gap: lines[lines.length - 1]?.gap ?? 100 }].slice(0, 64))}>
        <Plus size={13} /> {t('Add lines')}
      </button>
    </div>
  )
}

const VIEW = { width: 300, height: 210 }

/**
 * The pattern as it will be drawn, a few of its tiles across, with one tile outlined and the two
 * steps it repeats by, U along a row and V from one row to the next; for lines alone, the gap.
 */
function PatternPreview({ made }: { made: FamilyPattern }) {
  const { span, strokes, tile } = useMemo(() => {
    const unit = made.spacing
    // Three tiles across, or eight of the widest gap between lines.
    const reach = made.tile ? 3.2 * Math.max(Math.hypot(made.tile.u[0], made.tile.u[1]), Math.hypot(made.tile.v[0], made.tile.v[1])) : 8 * Math.max(...(made.lines ?? []).map((line) => line.gap), 1)
    const span = unit * Math.min(60, Math.max(3, reach))
    const height = (span * VIEW.height) / VIEW.width
    const box = [
      { x: -span / 2, y: -height / 2 },
      { x: span / 2, y: -height / 2 },
      { x: span / 2, y: height / 2 },
      { x: -span / 2, y: height / 2 },
    ]
    const strokes = hatchStrokes(box, made, { spacing: unit, angle: made.angle }, { x: 0, y: 0 })
    const turn = (made.angle * Math.PI) / 180
    const at = (u: number, v: number) => ({ x: (u * Math.cos(turn) - v * Math.sin(turn)) * unit, y: (u * Math.sin(turn) + v * Math.cos(turn)) * unit })
    const tile = made.tile ? { o: at(0, 0), u: at(made.tile.u[0], made.tile.u[1]), v: at(made.tile.v[0], made.tile.v[1]), uv: at(made.tile.u[0] + made.tile.v[0], made.tile.u[1] + made.tile.v[1]), size: { u: made.tile.u.map((n) => n * unit), v: made.tile.v.map((n) => n * unit) } } : null
    return { span, strokes, tile }
  }, [made])
  const scale = VIEW.width / span
  const px = (p: { x: number; y: number }) => ({ x: VIEW.width / 2 + p.x * scale, y: VIEW.height / 2 + p.y * scale })
  const path = strokes.map(([a, b]) => {
    const [p, q] = [px(a), px(b)]
    return `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${q.x.toFixed(1)} ${q.y.toFixed(1)}`
  })
  // A bar of a round length, about a fifth of the width, for the scale.
  const bar = roundLength(span / 5)
  return (
    <div className="pattern-creator-preview">
      <svg viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} role="img" aria-label={t('Preview')}>
        <defs>
          <marker id="pattern-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 8 4 0 8z" fill="var(--accent)" />
          </marker>
        </defs>
        <path d={path.join('')} fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
        {tile && (
          <g className="pattern-creator-tile">
            <polygon points={[tile.o, tile.u, tile.uv, tile.v].map(px).map((p) => `${p.x},${p.y}`).join(' ')} />
            <line x1={px(tile.o).x} y1={px(tile.o).y} x2={px(tile.u).x} y2={px(tile.u).y} markerEnd="url(#pattern-arrow)" />
            <line x1={px(tile.o).x} y1={px(tile.o).y} x2={px(tile.v).x} y2={px(tile.v).y} markerEnd="url(#pattern-arrow)" />
            {/* Each at the middle of its arrow, on the side away from the tile, where it stays in view. */}
            <ArrowLabel from={px(tile.o)} to={px(tile.u)} away={px(tile.v)} text={`U (${formatLength(tile.size.u[0])}, ${formatLength(tile.size.u[1])})`} />
            <ArrowLabel from={px(tile.o)} to={px(tile.v)} away={px(tile.u)} text={`V (${formatLength(tile.size.v[0])}, ${formatLength(tile.size.v[1])})`} />
          </g>
        )}
        <g className="pattern-creator-scale">
          <line x1={12} y1={VIEW.height - 14} x2={12 + bar * scale} y2={VIEW.height - 14} />
          <text x={12} y={VIEW.height - 20}>
            {formatLength(bar)}
          </text>
        </g>
      </svg>
    </div>
  )
}

/** What a step of the tile is, written at the middle of its arrow, beside it on the side away from `away`, kept inside the preview. */
function ArrowLabel({ from, to, away, text }: { from: { x: number; y: number }; to: { x: number; y: number }; away: { x: number; y: number }; text: string }) {
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1
  let normal = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length }
  if (normal.x * (away.x - from.x) + normal.y * (away.y - from.y) > 0) normal = { x: -normal.x, y: -normal.y }
  const at = { x: mid.x + normal.x * 14, y: mid.y + normal.y * 14 + 4 }
  const anchor = normal.x > 0.3 ? 'start' : normal.x < -0.3 ? 'end' : 'middle'
  const width = text.length * 6
  const x = anchor === 'start' ? Math.min(at.x, VIEW.width - 4 - width) : anchor === 'end' ? Math.max(at.x, 4 + width) : Math.min(Math.max(at.x, 4 + width / 2), VIEW.width - 4 - width / 2)
  return (
    <text x={x} y={Math.min(Math.max(at.y, 14), VIEW.height - 24)} textAnchor={anchor}>
      {text}
    </text>
  )
}

/** A length of 1, 2 or 5 times a power of ten, no more than `mm`. */
function roundLength(mm: number): number {
  const power = 10 ** Math.floor(Math.log10(mm))
  return [5, 2, 1].map((n) => n * power).find((n) => n <= mm) ?? power
}
