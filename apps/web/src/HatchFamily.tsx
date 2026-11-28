import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { BOND_OFFSETS, FAMILY_STARTS, readPat, SCATTER_SHAPES, type MillimetreLines, type PatFilePattern, type PatternFamily } from '@opencalque/core'
import { msg, t } from './i18n'
import { platform } from './platform'
import { Select } from './Select'
import { Field, YesNo } from './ui'
import { formatAngle, formatNumber, parseLength } from './units'
import { toast } from './windows'

/*
 * The settings of what a hatch draws, with its sizes: a family of pattern (bricks, herringbone, a
 * scatter of stones, the lines of a .pat file…) and its sizes in mm, each in a field of its own.
 * Shown where a hatch is set, under its pattern: a material's settings and the fill window. A
 * pattern that ships fills them in; changed, they are the material's or the fill's own (`family`).
 */

/** The families offered, by what they make. 'shapes' is offered only for a hatch already made of shapes (one that ships, or shapes of the plan). */
const FAMILIES: [type: PatternFamily['type'], name: string][] = [
  ['bond', msg('Bricks, tiles or planks')],
  ['herringbone', msg('Herringbone')],
  ['basketweave', msg('Basketweave')],
  ['hexagons', msg('Hexagons')],
  ['lines', msg('Lines')],
  ['scatter', msg('Scattered stones or dots')],
  ['lineset', msg('Families of lines')],
  ['shapes', msg('Shapes in a tile')],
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
 * What a hatch draws: the family it is made of, its sizes and its angle, and a .pat file to take
 * one from (another of its patterns may then be taken, and the unit it is in said). Each change is
 * given at once to `onChange`.
 */
export function HatchFamily({ family, onChange }: { family: PatternFamily; onChange: (family: PatternFamily) => void }) {
  const [file, setFile] = useState<PatFile | null>(null)
  const set = (patch: Partial<PatternFamily>) => onChange({ ...family, ...patch } as PatternFamily)
  const take = (next: PatFile) => {
    setFile(next)
    onChange({ type: 'lineset', angle: family.angle, lines: linesOf(next) })
  }
  const importPat = async () => {
    const opened = await platform.open(['pat'])
    if (!opened) return
    const { patterns, unit } = readPat(opened.content)
    if (patterns.length === 0) return toast(t('No pattern found in {name}', { name: opened.name }))
    take({ patterns, picked: 0, unit: unit ?? 'mm' })
  }
  return (
    <div className="hatch-family">
      <label className="field">
        <span>{t('Made of')}</span>
        <Select
          aria-label={t('Made of')}
          value={family.type}
          options={FAMILIES.filter(([type]) => type !== 'shapes' || family.type === 'shapes').map(([type, label]) => ({ value: type, label: t(label) }))}
          onChange={(type) => {
            setFile(null)
            onChange({ ...(FAMILY_STARTS as Record<string, PatternFamily>)[type], angle: family.angle } as PatternFamily)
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
        <span />
        <button type="button" className="text-button pattern-import" onClick={importPat}>
          {t('Import .pat…')}
        </button>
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
