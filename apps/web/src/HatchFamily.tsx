import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { BOND_OFFSETS, readPat, SCATTER_SHAPES, type MillimetreLines, type PatFilePattern, type PatternFamily } from '@opencalque/core'
import { msg, t } from './i18n'
import { platform } from './platform'
import { Select } from './Select'
import { Field } from './ui'
import { formatAngle, formatNumber, parseLength } from './units'
import { toast } from './windows'

/*
 * The sizes of a hatch, under the pattern chosen: a pattern is what it draws (bricks, a
 * herringbone, pebbles), and its sizes are its parameters (the owner's choice), each in a field of
 * its own. A pattern that ships fills them in; changed, they are the material's or the fill's own
 * (`family`). A .pat file gives a pattern of its own, its families of lines one per row.
 */

/** What a pattern of its own is called, by what it is made of: those that ship go by their own names. */
const OWN_NAMES: Record<PatternFamily['type'], string> = {
  lineset: msg('Pattern of a .pat file'),
  shapes: msg('Shapes from the plan'),
  scatter: msg('Scattered stones or dots'),
  bond: msg('Bricks, tiles or planks'),
  herringbone: msg('Herringbone'),
  basketweave: msg('Basketweave'),
  hexagons: msg('Hexagons'),
  lines: msg('Lines'),
}

/** The name of a pattern of a fill's own (`ownPattern`): that of the .pat pattern it was read from, else by what it is made of. */
export function ownName(family: PatternFamily): string {
  return family.type === 'lineset' && family.name ? family.name : t(OWN_NAMES[family.type] ?? OWN_NAMES.lines)
}

export const OFFSETS: [offset: number, name: string][] = [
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
export interface PatFile {
  patterns: PatFilePattern[]
  picked: number
  unit: 'mm' | 'inch'
}

/** The pattern taken from a .pat file, its lines in mm, under its name. */
export function patFamily(file: PatFile, angle = 0): PatternFamily {
  const scale = file.unit === 'inch' ? INCH : 1
  const picked = file.patterns[file.picked]
  const lines: MillimetreLines[] = picked.lines.map((line) => ({
    angle: line.angle,
    gap: line.gap * scale,
    ...(line.origin ? { origin: [line.origin[0] * scale, line.origin[1] * scale] } : {}),
    ...(line.shift ? { shift: line.shift * scale } : {}),
    ...(line.dashes ? { dashes: line.dashes.map((length) => length * scale) } : {}),
  }))
  return { type: 'lineset', angle, lines, ...(picked.name ? { name: picked.name } : {}) }
}

/** Asks for a .pat file and reads it: its patterns, the first taken. Nothing when none is chosen or found. */
export async function openPat(): Promise<PatFile | null> {
  const opened = await platform.open(['pat'])
  if (!opened) return null
  const { patterns, unit } = readPat(opened.content)
  if (patterns.length === 0) {
    toast(t('No pattern found in {name}', { name: opened.name }))
    return null
  }
  return { patterns, picked: 0, unit: unit ?? 'mm' }
}

/**
 * The sizes of a hatch drawn from a family, its angle, and, for one just read from a .pat file
 * (`file`), which of its patterns and the unit it is in. Each change is given at once to `onChange`.
 */
export function HatchFamily({ family, onChange, file, take }: { family: PatternFamily; onChange: (family: PatternFamily) => void; file: PatFile | null; take: (file: PatFile) => void }) {
  const set = (patch: Partial<PatternFamily>) => onChange({ ...family, ...patch } as PatternFamily)
  return (
    <div className="hatch-family">
      {file && family.type === 'lineset' && (
        <>
          <label className="field">
            <span>{t('In the file')}</span>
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
    </div>
  )
}

/**
 * How many mm a size of a hatch changes by for each pixel it is dragged with Alt: a fortieth of it,
 * from a tenth of a mm to a centimetre, so that a fine gap is not run down to nothing in a few pixels.
 */
export const sizeStep = (value: number): number => Math.min(10, Math.max(0.1, Math.round(value / 4) / 10))

/** The sizes of a family, each in a field of its own. */
function FamilyFields({ family, set }: { family: PatternFamily; set: (patch: Partial<PatternFamily>) => void }) {
  const length = (label: string, value: number, key: string) => (
    <Field key={key} label={t(label)} numeric length min={0.5} step={sizeStep(value)} value={value} onCommit={(next: number) => next > 0 && set({ [key]: next } as Partial<PatternFamily>)} />
  )
  switch (family.type) {
    // Lines and cross-hatch are two patterns, and stay so: nothing here makes the one the other (the owner's choice).
    case 'lines':
      return length(msg('Gap'), family.gap, 'gap')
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
