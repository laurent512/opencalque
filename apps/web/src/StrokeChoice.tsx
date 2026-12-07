import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Layers, Link2 } from 'lucide-react'
import { swatch } from './ColorChoice'
import { FLOATING, useFloating } from './floating'
import { t } from './i18n'
import { sampleWidth } from './WeightChoice'

/**
 * A line's look said at once: a swatch of its colour, and a sample of the line as thick and as
 * dashed as it is, with its weight (or, in the bar above the tools, what it is for); a click opens
 * a window with its colour, its weight and its kind of line on rows of their own (`children`). The
 * stroke of a selection in Properties (`StrokeRow`), and of the shapes drawn next in the bar.
 */
export function StrokeChoice(props: {
  /** What it is, said to a screen reader and as the window's name. */
  label: string
  /** The colour painted; undefined when the objects it is for differ. */
  color: string | undefined
  linked?: boolean
  followsLayer?: boolean
  /** Its weight as printed, in mm; undefined when they differ. */
  mm: number | undefined
  /** Its dashes; null for a solid line, undefined when they differ. */
  dash: number[] | null | undefined
  /** In the bar above the tools: small, with this word beside it in place of its weight. */
  caption?: string
  /** Not drawn at all: said so in place of its sample and its weight. */
  hidden?: boolean
  /** Taken from elsewhere (a wall's line from the wall): lighter than one of its own. */
  faint?: boolean
  title?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const { closing, style } = useFloating(open, () => setOpen(false), box, menu)
  const { color, mm, dash, caption } = props
  return (
    // A click in the chooser is about the line, not about the row it may sit in.
    <span className={`color-choice stroke-choice${caption ? ' compact captioned' : ''}`} ref={box} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={`color-now stroke-now${props.faint ? ' faint' : ''}`}
        aria-label={props.label}
        title={props.title ?? t('Its colour, its weight and its kind of line')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          // The end of the press that closed it.
          if (closing.current) return
          setOpen(!open)
        }}
      >
        <span className="swatch-box">
          {color === undefined ? <i className="none" /> : <i style={swatch(color)} />}
          {props.linked ? <Link2 size={9} /> : props.followsLayer && <Layers size={9} />}
        </span>
        <svg className="stroke-sample" width="28" height="12" viewBox="0 0 28 12" aria-hidden>
          {!props.hidden && mm !== undefined && dash !== undefined && <line x1="1" y1="6" x2="27" y2="6" stroke="currentColor" strokeWidth={sampleWidth(mm)} strokeDasharray={dash?.map((length) => length * 0.6).join(' ')} />}
        </svg>
        {caption ? <span>{caption}</span> : props.hidden ? <em className="faint">{t('no line')}</em> : mm === undefined || color === undefined || dash === undefined ? <em className="faint">{t('Mixed')}</em> : <span>{mm} mm</span>}
      </button>
      {open &&
        // At the top of the page, as the colour window is: a bar moved into place would take it along.
        createPortal(
          <div className={`color-menu stroke-menu ${FLOATING}`} ref={menu} style={style} role="dialog" aria-label={props.label} onClick={(e) => e.stopPropagation()}>
            {props.children}
          </div>,
          document.body,
        )}
    </span>
  )
}
