import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Minus, Plus } from 'lucide-react'
import { FLOATING, useFloating } from './floating'
import { t } from './i18n'
import { HEAVIEST_PEN, LIGHTEST_PEN, penOf, pensAround, pixelsOf, stepPen, typedPen } from './strokes'

/** How thick a sample is drawn, in pixels: thicker than on the drawing, in proportion, so that the thin pens can be told apart. */
export const sampleWidth = (mm: number) => Math.max(0.6, mm * 5)

/** A short line as thick as a weight, beside its number; empty for no weight. */
function Sample({ mm }: { mm: number | undefined }) {
  return (
    <svg className="weight-sample" width="24" height="12" viewBox="0 0 24 12" aria-hidden>
      {mm !== undefined && <line x1="1" y1="6" x2="23" y2="6" stroke="currentColor" strokeWidth={sampleWidth(mm)} />}
    </svg>
  )
}

/**
 * A line weight, chosen as what it prints at: − and + on either side of it (and the arrow keys on
 * it) go to the pen of technical drawing before or after, with no end to the series; its list
 * shows it among the three pens either side, each with a sample of its thickness beside its
 * number, and any other weight is typed at its foot. Weights are kept in pixels of screen; this
 * shows and gives them as such.
 */
export function WeightChoice(props: {
  /** In pixels, as kept; undefined for none. */
  value: number | undefined
  onPick: (pixels: number | null) => void
  /** Offered first, to have no weight of its own: what that option is called. Without it, a weight must be chosen. */
  none?: string
  /** What the field says when there is no weight. */
  placeholder?: string
  mixed?: boolean
  /** The weight is taken from elsewhere (a wall's type, the wall for one of its lines): shown lighter. */
  faint?: boolean
  label?: string
  /** Small, in the bar above the tools. */
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  // Under the field, ending where it ends, or above it when there is no room below; placed once, as it opens.
  const { closing, style, placed } = useFloating(open, () => setOpen(false), box, menu)
  const mm = props.mixed || props.value === undefined ? undefined : penOf(props.value)
  // With no weight, the list is around the one a line has by default.
  const pens = pensAround(mm ?? 0.25)
  const lighter = mm === undefined ? undefined : stepPen(mm, -1)
  const heavier = mm === undefined ? undefined : stepPen(mm, 1)
  const [typed, setTyped] = useState('')
  useEffect(() => {
    if (open) setTyped(mm === undefined ? '' : String(mm))
  }, [open])

  // The chosen one has the keyboard, so the arrows go on from it.
  useEffect(() => {
    if (open && placed) (menu.current?.querySelector<HTMLButtonElement>('.weight-option.active') ?? menu.current?.querySelector<HTMLButtonElement>('.weight-option'))?.focus()
  }, [open, placed])

  const pick = (value: number | null) => {
    props.onPick(value)
    setOpen(false)
    box.current?.querySelector<HTMLButtonElement>('.weight-now')?.focus()
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      setOpen(false)
      box.current?.querySelector<HTMLButtonElement>('.weight-now')?.focus()
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    // The typed weight is last: down from the last pen goes to it, up from it to the last pen.
    const options = [...(menu.current?.querySelectorAll<HTMLElement>('.weight-option, .weight-typed input') ?? [])]
    const at = options.indexOf(document.activeElement as HTMLElement)
    options[Math.max(0, Math.min(options.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }
  /** The arrows on the field go to the pen before or after, as − and + do, rather than nudge the selection. */
  const onFieldKey = (e: React.KeyboardEvent) => {
    const by = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0
    if (by === 0 || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    e.stopPropagation()
    const pen = by > 0 ? heavier : lighter
    if (pen !== undefined && !props.mixed) props.onPick(pixelsOf(pen))
  }
  const typedWeight = typedPen(typed)
  const takeTyped = () => {
    if (typedWeight === undefined) return
    if (typedWeight !== mm) pick(pixelsOf(typedWeight))
    else {
      setOpen(false)
      box.current?.querySelector<HTMLButtonElement>('.weight-now')?.focus()
    }
  }

  return (
    // Not a span: a field's own name is the span in its row.
    <div className={`weight-choice${props.compact ? ' compact' : ''}`} ref={box}>
      <button type="button" className="icon-button weight-step" title={t('Lighter')} aria-label={t('Lighter')} disabled={props.mixed || lighter === undefined} onClick={() => lighter !== undefined && props.onPick(pixelsOf(lighter))}>
        <Minus size={12} />
      </button>
      <button
        type="button"
        className={`weight-now${props.faint ? ' faint' : ''}`}
        onKeyDown={onFieldKey}
        title={props.label}
        aria-label={props.label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (closing.current) return
          setOpen(!open)
        }}
      >
        <Sample mm={mm} />
        {props.mixed ? <em className="faint">{t('Mixed')}</em> : mm === undefined ? <em className="faint">{props.placeholder ?? ''}</em> : <span>{mm} mm</span>}
      </button>
      <button type="button" className="icon-button weight-step" title={t('Heavier')} aria-label={t('Heavier')} disabled={props.mixed || heavier === undefined} onClick={() => heavier !== undefined && props.onPick(pixelsOf(heavier))}>
        <Plus size={12} />
      </button>
      {open &&
        // At the top of the page, not inside the field: a bar moved into place with a transform would take the list along.
        createPortal(
          <div className={`weight-menu ${FLOATING}`} role="listbox" aria-label={props.label} ref={menu} style={style} onKeyDown={onKeyDown}>
            {props.none !== undefined && (
              <button type="button" role="option" aria-selected={props.value === undefined && !props.mixed} className={`weight-option${props.value === undefined && !props.mixed ? ' active' : ''}`} onClick={() => pick(null)}>
                <Sample mm={undefined} />
                <span>{props.none}</span>
                {props.value === undefined && !props.mixed && <Check size={12} />}
              </button>
            )}
            {pens.map((pen) => (
              <button key={pen} type="button" role="option" aria-selected={pen === mm} className={`weight-option${pen === mm ? ' active' : ''}`} onClick={() => pick(pixelsOf(pen))}>
                <Sample mm={pen} />
                <span>{pen} mm</span>
                {pen === mm && <Check size={12} />}
              </button>
            ))}
            {/* Any other weight, typed: taken with Enter, or the tick beside it. */}
            <div className="weight-typed">
              <span>{t('Other')}</span>
              <input
                value={typed}
                inputMode="decimal"
                aria-label={t('Other weight, in mm')}
                title={t('From {min} to {max} mm', { min: LIGHTEST_PEN, max: HEAVIEST_PEN })}
                aria-invalid={typed.trim() !== '' && typedWeight === undefined}
                onChange={(e) => setTyped(e.target.value)}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  takeTyped()
                }}
              />
              <span>mm</span>
              <button type="button" className="icon-button" title={t('Apply')} aria-label={t('Apply')} disabled={typedWeight === undefined} onClick={takeTyped}>
                <Check size={12} />
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
