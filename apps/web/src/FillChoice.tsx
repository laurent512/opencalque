import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Layers, Link2, Pencil, Plus } from 'lucide-react'
import { finestOf, HATCH_INK, HATCH_PATTERNS, HATCH_WEIGHT, LAYER_COLOR, patternDefinition, patternStrokes, previewOf, resolveColor, type PatternDefinition, type Pattern } from '@opencalque/core'
import { openPatternEditor } from './PatternEditor'
import { Select, type SelectItem, type SelectOption } from './Select'
import { ColorChoice, ColorPanel, colorState, lastColor, swatch, type LayerOption } from './ColorChoice'
import { FLOATING, useFloating } from './floating'
import { msg, t } from './i18n'
import { useStore } from './store'
import { OpacitySlider, Tabs } from './ui'

/**
 * The name each pattern is offered under: what it looks like, not the material it is usually drawn
 * for, which is a material's name (`SHIPPED_MATERIALS`): the two were confused (the owner's
 * choice). The name it is stored under stays as it was, so that drawings keep it.
 */
const NAMES: Record<string, string> = {
  Lines: msg('Lines'),
  Cross: msg('Cross-hatch'),
  Concrete: msg('Stones and specks'),
  Aggregate: msg('Angular stones'),
  Gravel: msg('Pebbles'),
  Sand: msg('Speckle'),
  Earth: msg('Triple dashes'),
  Stone: msg('Lines and dashes'),
  Steel: msg('Double lines'),
  Glass: msg('Glints'),
  Wood: msg('Grain'),
  Zigzag: msg('Zigzag'),
  Dots: msg('Dots'),
  Planks: msg('Planks'),
  Tiles: msg('Grid'),
  Bricks: msg('Running bond'),
  Herringbone: msg('Herringbone'),
  Basketweave: msg('Basketweave'),
  Hexagons: msg('Hexagons'),
  Grass: msg('Tufts'),
}

/** The patterns of the drawing's own, by id. */
const ownPatterns = () => useStore.getState().doc.patterns

/**
 * The name of a pattern in the user's language: one of the drawing's own by the name it was given,
 * one this version does not know by the name it is stored under.
 */
export function nameOf(kind: string): string {
  const own = ownPatterns()
  if (own && Object.hasOwn(own, kind)) return own[kind].name
  return t(Object.hasOwn(NAMES, kind) ? NAMES[kind] : kind)
}

const PICTURE = { width: 28, height: 18 }
const pictures = new WeakMap<PatternDefinition, string>()

/** A small picture of a pattern, 28 by 18, drawn with the strokes the drawing draws: a path to stroke. */
function pictureOf(kind: string): string {
  const definition = patternDefinition(kind, ownPatterns())
  if (!definition) return ''
  const known = pictures.get(definition)
  if (known !== undefined) return known
  const width = previewOf(definition) * definition.spacing
  const height = (width * PICTURE.height) / PICTURE.width
  const scale = PICTURE.width / width
  const at = (p: { x: number; y: number }) => `${Math.round(p.x * scale * 100) / 100} ${Math.round(p.y * scale * 100) / 100}`
  const box = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ]
  const picture = patternStrokes(box, { kind }, undefined, ownPatterns())
    .map(([a, b]) => `M${at(a)}L${at(b)}`)
    .join('')
  pictures.set(definition, picture)
  return picture
}

/** A small picture of a pattern, in the colour of the text around it. */
export function PatternPicture({ kind }: { kind: string }) {
  return (
    <svg className="pattern-picture" width="28" height="18" viewBox="0 0 28 18" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" aria-hidden>
      <path d={pictureOf(kind)} />
    </svg>
  )
}

/** What a solid fill starts as when it had no colour and none was picked lately: a light grey that shows on paper. */
const SOLID_START = '#d9d9d9'

/** A pattern with one of its settings changed, or taken away when `value` is undefined. */
function withSetting<K extends keyof Pattern>(pattern: Pattern, key: K, value: Pattern[K] | undefined): Pattern {
  const next = { ...pattern }
  if (value === undefined) delete next[key]
  else next[key] = value
  return next
}

/** The choice in the list of patterns that makes a new one. */
const NEW_PATTERN = '+new'

/**
 * The settings of a pattern, as rows: which it is, from a list showing each by its picture and its
 * name (the drawing's own, then those that ship, then a new one, made and shown in the Patterns
 * panel, after `close` has closed the window this is in), and the colour and opacity of its
 * strokes. Its sizes, angle and weight are the pattern's own, set in the Patterns panel (the
 * owner's choice): a fill or a material only gives it colours. The Hatch page of the fill window,
 * and the pattern of a material, which may have none (`none`): the other rows are then left out.
 */
export function HatchRows({ value, onChange, layer, close, none }: { value: Pattern | undefined; onChange: (next: Pattern | undefined) => void; layer?: LayerOption; close?: () => void; none?: boolean }) {
  const own = useStore((s) => s.doc.patterns)
  const kind = value && value.kind !== 'None' ? value.kind : undefined
  // Its own spacing and angle suit each pattern; choosing another starts from those again.
  const choose = (next: string) => onChange(withSetting(withSetting(withSetting({ ...(value ?? {}), kind: next }, 'spacing', undefined), 'angle', undefined), 'strokeWidth', undefined))
  const option = (one: string): SelectOption => ({ value: one, label: nameOf(one), picture: <PatternPicture kind={one} /> })
  const ownKinds = Object.keys(own ?? {})
  const options: SelectItem[] = [
    ...(none ? [{ value: 'None', label: t('None') }] : []),
    ...ownKinds.map(option),
    ...HATCH_PATTERNS.map(option),
    { value: NEW_PATTERN, label: t('New pattern'), picture: <Plus size={14} /> },
  ]
  const pick = (next: string) => {
    if (next === 'None') return onChange(undefined)
    if (next !== NEW_PATTERN) return choose(next)
    close?.()
    openPatternEditor({ onSaved: choose })
  }
  return (
    <div className="pattern-rows">
      <label className="field">
        <span>{t('Pattern')}</span>
        <Select className="pattern-choice" aria-label={t('Pattern')} named value={kind ?? 'None'} options={options} onChange={pick} search={t('Find a pattern')} />
      </label>
      {kind && patternDefinition(kind, own) && (
        <div className="field">
          <span />
          <button
            type="button"
            className="text-button pattern-edit"
            onClick={() => {
              close?.()
              // One of the drawing's is changed; one that ships, never: a copy of it is made, and taken.
              openPatternEditor(own && Object.hasOwn(own, kind) ? { id: kind } : { copyOf: kind, onSaved: choose })
            }}
          >
            <Pencil size={12} /> {t('Edit pattern')}
          </button>
        </div>
      )}
      {value && kind && (
        <>
      <div className="field">
        <span>{t('Color')}</span>
        <ColorChoice stored={value.stroke} fallback={HATCH_INK} unset={msg('default')} layer={layer && { ...layer, byDefault: false }} commit={(stroke) => onChange(withSetting(value, 'stroke', stroke as string | undefined))} />
      </div>
      <div className="field">
        <span>{t('Opacity')}</span>
        {/* Fully opaque is said by saying nothing. */}
        <OpacitySlider value={value.opacity ?? 1} onChange={(opacity) => onChange(withSetting(value, 'opacity', opacity >= 1 ? undefined : opacity))} />
      </div>
      {/* A drawing made before patterns carried their sizes may still give a fill its own: said, and taken off by one click. */}
      {(value.spacing !== undefined || value.angle !== undefined || value.strokeWidth !== undefined) && (
        <p className="hint pattern-own-size">
          {t('Drawn at a size, an angle or a weight of its own, not its pattern’s.')}{' '}
          <button type="button" className="text-button" onClick={() => onChange(withSetting(withSetting(withSetting(value, 'spacing', undefined), 'angle', undefined), 'strokeWidth', undefined))}>
            {t('Draw it as its pattern')}
          </button>
        </p>
      )}
        </>
      )}
    </div>
  )
}

/** The colour a pattern's strokes are painted in, as the drawing paints them. */
function inkOf(pattern: Pattern, layer: LayerOption | undefined): string {
  const doc = useStore.getState().doc
  return resolveColor(doc, pattern.stroke, layer?.color) ?? HATCH_INK
}

/**
 * A pattern as it lies over its fill, drawn with the strokes the drawing draws, on a stretch as
 * wide as sixteen of its usual spacings: a spacing made finer or coarser shows as such.
 */
export function HatchPreview({ pattern, background, layer }: { pattern: Pattern | undefined; background: string; layer?: LayerOption }) {
  const own = useStore((s) => s.doc.patterns)
  const definition = pattern && patternDefinition(pattern.kind, own)
  const usual = definition ?? { spacing: 100, angle: 0 }
  // As wide as sixteen of its units as it is drawn: a spacing asked finer than the pattern can be is drawn at its finest.
  const width = Math.max(definition ? finestOf(definition) : 0, pattern?.spacing ?? usual.spacing) * 16
  const height = width * 0.3
  const strokes = !pattern ? [] : patternStrokes(
    [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ],
    pattern,
    undefined,
    own,
  )
  return (
    // With no colour under it, the strokes are shown on paper: a checkerboard would be read as part of the pattern.
    <div className="hatch-preview" style={swatch(background === 'none' ? '#ffffff' : (resolveColor(useStore.getState().doc, background, layer?.color) ?? background))}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
        {strokes.map(([a, b], i) => (
          <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={inkOf(pattern!, layer)} strokeOpacity={pattern!.opacity ?? 1} strokeWidth={Math.max(0.6, (pattern!.strokeWidth ?? HATCH_WEIGHT) * 1.5)} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </div>
  )
}

/** A fill as a small square, or `wide` a thumbnail: its colour, with the strokes of its hatch over it, as the drawing paints them. */
export function FillSwatch({ fill, pattern, layer, wide }: { fill: string; pattern?: Pattern; layer?: LayerOption; wide?: boolean }) {
  const doc = useStore((s) => s.doc)
  const hatch = pattern && pattern.kind !== 'None' ? pattern : undefined
  const picture = hatch && pictureOf(hatch.kind)
  // Wide, it is a thumbnail of what it fills: as large as the pictures of the patterns, the whole of one shown.
  return (
    <i className={wide ? 'fill-swatch wide' : 'fill-swatch'} style={swatch(fill === 'none' ? 'transparent' : (resolveColor(doc, fill, layer?.color) ?? fill))}>
      {picture && (
        <svg viewBox={wide ? '0 0 28 18' : '2 0 24 18'} preserveAspectRatio="xMidYMid slice" fill="none" stroke={inkOf(hatch!, layer)} strokeOpacity={hatch!.opacity ?? 1} strokeWidth={wide ? 1.1 : 1.6} strokeLinecap="round" aria-hidden>
          <path d={picture} />
        </svg>
      )}
    </i>
  )
}

/** A change of fill: each key given is set, or taken away when given as undefined. */
export type FillChange = { fill?: string | undefined; pattern?: Pattern | undefined }

type Page = 'none' | 'solid' | 'hatch'

/** What the three kinds of fill are called on their tabs. */
const PAGES: [page: Page, name: string][] = [
  ['none', msg('None')],
  ['solid', msg('Solid colour')],
  ['hatch', msg('Hatch')],
]

/**
 * What covers the inside of a shape, and the window to change it in: no fill, a solid colour, or
 * a hatch (a pattern of strokes over a colour), each on a tab of its own. Choosing a tab changes
 * the fill at once, as the kind of fill it names. A fill is two properties of a style, `fill` and
 * `pattern`, and the window sets them together.
 */
export function FillChoice(props: {
  /** The fill's own colour and pattern; undefined where it has none of its own. */
  fill: string | undefined
  pattern: Pattern | undefined
  /** What it takes from elsewhere (a wall's type) where it has none of its own. */
  inherited?: { fill?: string; pattern?: Pattern }
  /** What is drawn when nothing says otherwise: a colour, or 'none' for no fill. */
  fallback: string
  /** What having no fill of its own is called ("default", "from its material"). */
  unset?: string
  /** No fill at all may not be chosen: a wall must hide the lines inside its joints. */
  filled?: boolean
  mixed?: boolean
  layer?: LayerOption
  /** The swatch alone, in the bar above the tools, with a word said beside it. */
  compact?: boolean
  caption?: string
  title?: string
  commit: (change: FillChange) => void
}) {
  const { fill, pattern, inherited, fallback, unset, filled, mixed, layer, compact, caption, title, commit } = props
  const doc = useStore((s) => s.doc)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const close = () => setOpen(false)
  const { closing, style } = useFloating(open, close, box, menu)
  /** The pattern last shown, given back when Hatch is chosen again after another kind. */
  const lastPattern = useRef<Pattern | undefined>(undefined)

  const color = fill ?? inherited?.fill
  const shownFill = color ?? fallback
  const ownPattern = pattern ?? inherited?.pattern
  const hatch = !mixed && ownPattern && ownPattern.kind !== 'None' ? ownPattern : undefined
  if (hatch) lastPattern.current = hatch
  const kind: Page | undefined = mixed ? undefined : hatch ? 'hatch' : shownFill === 'none' ? 'none' : 'solid'
  const page = kind ?? 'solid'
  // Without a pattern of its own where its material has one, it says so with a pattern of kind None.
  const noPattern = inherited?.pattern && inherited.pattern.kind !== 'None' ? { kind: 'None' } : undefined
  // No fill is having none, where that is what having none means; otherwise it is said outright.
  const noFill = fallback === 'none' && inherited?.fill === undefined ? undefined : 'none'
  /** What the solid colour is, read as a colour: none at all reads as white, for the picker to start from. */
  const solid = shownFill === 'none' ? '#ffffff' : shownFill

  const choose = (next: Page) => {
    if (next === kind) return
    if (next === 'none') commit({ fill: noFill, pattern: noPattern })
    // A solid fill needs a colour: a hatch over nothing, or no fill, starts from the colour picked last.
    else if (next === 'solid') commit({ pattern: noPattern, ...(shownFill === 'none' || mixed ? { fill: lastColor() ?? SOLID_START } : {}) })
    else commit({ pattern: lastPattern.current ?? { kind: 'Lines' } })
  }

  const own = fill !== undefined || pattern !== undefined
  const { linked, shared, followsLayer } = colorState(doc, color, solid, layer)
  const patternName = hatch && nameOf(hatch.kind)
  const swatchOf = () => (mixed || kind === 'none' ? <i className="none" /> : <FillSwatch fill={shownFill} pattern={hatch} layer={layer} />)
  const said = mixed ? (
    <em className="faint">{t('Mixed')}</em>
  ) : kind === 'hatch' ? (
    own ? <span>{patternName}</span> : <em className="faint">{patternName}</em>
  ) : kind === 'none' ? (
    own ? <span>{t('None')}</span> : <em className="faint">{t('None')}</em>
  ) : color === LAYER_COLOR ? (
    <>
      <Layers size={12} />
      <span>{t('Layer')}</span>
    </>
  ) : linked ? (
    <>
      <Link2 size={12} />
      <span>{shared?.name ?? t('Missing colour')}</span>
    </>
  ) : fill === undefined ? (
    <em className="faint">{unset && t(unset)}</em>
  ) : (
    <span>{resolveColor(doc, fill) ?? fill}</span>
  )

  return (
    // A click in the chooser is about the fill, not about the row it may sit in.
    <span className={`color-choice fill-choice${compact ? ' compact' : ''}${caption ? ' captioned' : ''}`} ref={box} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={`color-now fill-now${linked && kind === 'solid' ? ' linked' : ''}`}
        title={title ?? t('Choose a fill')}
        aria-label={title ?? t('Choose a fill')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (closing.current) return
          setOpen(!open)
        }}
      >
        {compact ? (
          <>
            <span className="swatch-box">
              {swatchOf()}
              {kind === 'solid' && (linked ? <Link2 size={9} /> : followsLayer && <Layers size={9} />)}
            </span>
            {caption && <span>{caption}</span>}
          </>
        ) : (
          <>
            {swatchOf()}
            {said}
          </>
        )}
      </button>
      {open &&
        // At the top of the page, as the colour window is: a bar moved into place would take it along.
        createPortal(
          <div className={`color-menu fill-menu ${FLOATING}`} ref={menu} style={style} role="dialog" aria-label={t('Fill')} onClick={(e) => e.stopPropagation()}>
            <Tabs
              className="fill-tabs"
              label={t('Kind of fill')}
              value={kind}
              options={PAGES.filter(([which]) => which !== 'none' || !filled).map(([which, name]) => ({ value: which, label: t(name) }))}
              onChange={choose}
            />
            {page === 'none' && <p className="hint">{t('No fill: what lies under it shows through.')}</p>}
            {/* Where having no fill of its own is having no fill, the None tab above is the way back to it. */}
            {page === 'solid' && <ColorPanel stored={fill} fallback={solid} unset={unset} layer={layer} close={close} noReset={noFill === undefined} commit={(next) => commit({ fill: next as string | undefined })} />}
            {page === 'hatch' && hatch && (
              <>
                <HatchPreview pattern={hatch} background={shownFill} layer={layer} />
                <HatchRows value={hatch} layer={layer} close={close} onChange={(next) => commit({ pattern: next })} />
                <div className="field">
                  <span>{t('Background')}</span>
                  <ColorChoice
                    stored={fill === 'none' ? undefined : fill}
                    fallback={inherited?.fill ?? (fallback === 'none' ? '#ffffff' : fallback)}
                    unset={fill === 'none' || (fill === undefined && shownFill === 'none') ? msg('none') : unset}
                    layer={layer && { ...layer, byDefault: false }}
                    commit={(next) => commit({ fill: next as string | undefined })}
                  />
                </div>
              </>
            )}
          </div>,
          document.body,
        )}
    </span>
  )
}
