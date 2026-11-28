import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  BOND_OFFSETS,
  FAMILY_STARTS,
  familyOf,
  familyPattern,
  familyToCopy,
  hatchStrokes,
  HATCH_WEIGHT,
  newId,
  nodePrimitives,
  patternOps,
  PATTERNS,
  primitiveOutlines,
  readPat,
  removePatternOps,
  SCATTER_SHAPES,
  shapesFamily,
  type FamilyPattern,
  type MillimetreLines,
  type PatFilePattern,
  type PatternFamily,
} from '@opencalque/core'
import { registry } from './extensions'
import { nameOf } from './FillChoice'
import { msg, t } from './i18n'
import { platform } from './platform'
import { Select } from './Select'
import { apply, useStore } from './store'
import { Field, YesNo } from './ui'
import { formatAngle, formatLength, formatNumber, parseLength } from './units'
import { WeightChoice } from './WeightChoice'
import { ask, toast, useWindows, type PatternEditorStart } from './windows'

/*
 * The pattern editor: a window over the editor where a pattern of the drawing is made or changed,
 * opened from the list of patterns of a fill or a material (New pattern, Edit pattern) and from
 * Object › Make into a pattern. A pattern is made of a family with its sizes (bricks, herringbone,
 * a scatter of stones…), of shapes drawn on the plan, or of the lines of a .pat file of CAD
 * programs. On the right, the pattern as it will be drawn, with the tile it repeats and the two
 * steps it repeats by. A pattern that ships is not changed: editing one makes a copy of it. Nothing
 * is given to the drawing before Save, in one step to undo.
 */

const close = () => useWindows.setState({ patternEditor: null })

/** Opens the pattern editor. */
export const openPatternEditor = (start: PatternEditorStart) => useWindows.setState({ patternEditor: start })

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

/** A .pat file read: its patterns, the one taken, and the unit its numbers are in. */
interface PatFile {
  patterns: PatFilePattern[]
  picked: number
  unit: 'mm' | 'inch'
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

/**
 * Opens the editor on a pattern of what is selected: its lines and shapes, one tile being the box
 * round them, to be laid in rows as they are or each row moved along.
 */
export function patternFromSelection(): void {
  const { doc, selection } = useStore.getState()
  const ctx = { doc, registry, depth: 0 }
  const family = shapesFamily(primitiveOutlines(selection.flatMap((id) => (doc.nodes[id] ? nodePrimitives(doc.nodes[id], ctx) : []))))
  if (!family) return toast(t('Select lines or shapes to make a pattern of them'))
  openPatternEditor({ family, name: t('Pattern from the plan') })
}

export function PatternEditor() {
  const start = useWindows((s) => s.patternEditor)
  if (!start) return null
  return <EditorWindow key={start.id ?? start.copyOf ?? 'new'} start={start} />
}

function EditorWindow({ start }: { start: PatternEditorStart }) {
  const doc = useStore((s) => s.doc)
  const existing = start.id ? doc.patterns?.[start.id] : undefined
  const shipped = start.copyOf && Object.hasOwn(PATTERNS, start.copyOf) ? start.copyOf : undefined
  const [name, setName] = useState(() => existing?.name ?? start.name ?? (shipped ? t('{name} (copy)', { name: nameOf(shipped) }) : t('New pattern')))
  const [family, setFamily] = useState<PatternFamily>(() => start.family ?? (existing ? familyOf(existing) : shipped ? (familyToCopy(shipped, PATTERNS[shipped]) ?? FAMILY_STARTS.bond) : FAMILY_STARTS.bond))
  const [weight, setWeight] = useState<number | undefined>(existing?.strokeWidth)
  const [file, setFile] = useState<PatFile | null>(null)
  const made = useMemo(() => familyPattern(family), [family])
  const set = (patch: Partial<PatternFamily>) => setFamily({ ...family, ...patch } as PatternFamily)

  const take = (next: PatFile) => {
    setFile(next)
    setFamily({ type: 'lineset', angle: family.angle, lines: linesOf(next) })
    setName(patName(next.patterns[next.picked].name))
  }
  const importPat = async () => {
    const opened = await platform.open(['pat'])
    if (!opened) return
    const { patterns, unit } = readPat(opened.content)
    if (patterns.length === 0) return toast(t('No pattern found in {name}', { name: opened.name }))
    take({ patterns, picked: 0, unit: unit ?? 'mm' })
  }

  const save = () => {
    const id = existing?.id ?? newId('pattern')
    const now = useStore.getState().doc
    const ops = patternOps(now, name.trim() || t('New pattern'), family, id)
    // Its weight, set with the rest: given, or taken away when back to the usual one.
    const weighed = ops.map((op) => (op.op === 'add_pattern' ? { ...op, pattern: { ...op.pattern, ...(weight ? { strokeWidth: weight } : {}) } } : op.op === 'update_pattern' ? { ...op, patch: { ...op.patch, strokeWidth: weight ?? null } } : op))
    apply(weighed)
    close()
    start.onSaved?.(id)
  }

  const remove = () =>
    existing &&
    ask({
      title: t('Delete the pattern {name}?', { name: existing.name }),
      message: t('What is hatched with it keeps its colour, without a pattern.'),
      action: t('Delete'),
      run: () => {
        apply(removePatternOps(useStore.getState().doc, existing.id))
        close()
      },
    })

  const title = existing ? t('Edit pattern') : shipped ? t('Edit a copy of {name}', { name: nameOf(shipped) }) : t('New pattern')
  return (
    <div
      className="palette-backdrop"
      onMouseDown={close}
      onKeyDown={(e) => {
        // Keys go no further than the window: not to the drawing behind it.
        e.stopPropagation()
        if (e.key === 'Escape') close()
      }}
    >
      <div className="dialog pattern-editor" role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <header>
          <h2>{title}</h2>
        </header>
        <div className="pattern-editor-body">
          <div className="pattern-editor-settings">
            <Field label={t('Name')} value={name} onCommit={(value: string) => setName(value)} />
            <label className="field">
              <span>{t('Made of')}</span>
              <Select
                aria-label={t('Made of')}
                value={family.type}
                options={FAMILIES.filter(([type]) => type !== 'shapes' || family.type === 'shapes').map(([type, label]) => ({ value: type, label: t(label) }))}
                onChange={(type) => {
                  setFile(null)
                  setFamily({ ...(FAMILY_STARTS as Record<string, PatternFamily>)[type], angle: family.angle } as PatternFamily)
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
              <WeightChoice value={weight ?? HATCH_WEIGHT} label={t('Weight of the strokes, as printed')} onPick={(pixels) => setWeight(pixels === null || pixels === HATCH_WEIGHT ? undefined : pixels)} />
            </div>
          </div>
          <PatternPreview made={made} />
        </div>
        <footer>
          <button className="pill" onClick={importPat}>
            {t('Import .pat…')}
          </button>
          {existing && (
            <button className="pill" onClick={remove}>
              <Trash2 size={13} /> {t('Delete')}
            </button>
          )}
          <span className="grow" />
          <button className="pill" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="pill active" onClick={save} disabled={!made.lines?.length && !made.tile?.strokes.length}>
            {existing ? t('Save') : t('Add pattern')}
          </button>
        </footer>
      </div>
    </div>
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

const VIEW = { width: 440, height: 320 }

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
