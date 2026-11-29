import { useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileUp, Image as ImageIcon, Layers, Link2 } from 'lucide-react'
import { assetUrl, fadeColor, familyOfFill, fillDefinition, pictureOfFill, pictureRows, finestOf, ownPattern as isOwnPattern, patternConcept, patternDefinition, hatchStrokes, HATCH_INK, HATCH_PATTERNS, HATCH_WEIGHT, LAYER_COLOR, patternStrokes, previewOf, resolveColor, type PatternDefinition, type Pattern, type PatternFamily } from '@opencalque/core'
import { HatchFamily, OFFSETS, openPat, ownName, patFamily, sizeStep, type PatFile } from './HatchFamily'
import { LAID_EXTENSIONS, laidPicture } from './floorplan'
import { platform } from './platform'
import { toast } from './windows'
import { WeightChoice } from './WeightChoice'
import { Select, type SelectItem, type SelectOption } from './Select'
import { ColorChoice, ColorPanel, colorState, lastColor, swatch, type LayerOption } from './ColorChoice'
import { FLOATING, useFloating } from './floating'
import { msg, t } from './i18n'
import { apply, useStore } from './store'
import { Field, OpacitySlider, Tabs } from './ui'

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
  // Planks and a grid are shown as the pattern they are with other sizes (`patternConcept`).
  Bricks: msg('Staggered rows'),
  Herringbone: msg('Herringbone'),
  Basketweave: msg('Basketweave'),
  Hexagons: msg('Hexagons'),
  Grass: msg('Tufts'),
  Marble: msg('Veins'),
}

/** The name of a fill's pattern: that of the preset it names, whatever its sizes, or of a pattern of its own (a .pat file, shapes of the plan). */
export function hatchName(pattern: Pattern): string {
  if (pictureOfFill(pattern)) return t('Picture')
  const family = isOwnPattern(pattern) ? familyOfFill(pattern) : null
  return family ? ownName(family) : nameOf(pattern.kind)
}

/** The name of a preset pattern in the user's language; one this version does not know, by the name it is stored under. */
export function nameOf(kind: string): string {
  const shown = patternConcept(kind)
  return t(Object.hasOwn(NAMES, shown) ? NAMES[shown] : shown)
}

const PICTURE = { width: 28, height: 18 }
const pictures = new WeakMap<PatternDefinition, string>()

/** A small picture of what a pattern draws, 28 by 18, drawn with the strokes the drawing draws: a path to stroke. */
function pictureOf(pattern: Pattern): string {
  const definition = fillDefinition(pattern)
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
  const picture = hatchStrokes(box, definition, { spacing: definition.spacing, angle: definition.angle ?? 0 }, { x: 0, y: 0 })
    .map(([a, b]) => `M${at(a)}L${at(b)}`)
    .join('')
  pictures.set(definition, picture)
  return picture
}

/** The picture a pattern is, as a data: URL, when it is one the drawing has. */
function laidHref(pattern: Pattern | undefined): string | undefined {
  const picture = pictureOfFill(pattern)
  const asset = picture ? useStore.getState().doc.assets?.[picture.asset] : undefined
  return asset && assetUrl(asset)
}

/** A small picture of a pattern (a preset by its name, or one with sizes of its own), in the colour of the text around it; a picture laid as one, that picture. */
export function PatternPicture({ pattern }: { pattern: Pattern }) {
  const href = laidHref(pattern)
  if (href) {
    return (
      <svg className="pattern-picture" width="28" height="18" viewBox="0 0 28 18" aria-hidden>
        <image href={href} width="28" height="18" preserveAspectRatio="xMidYMid slice" />
      </svg>
    )
  }
  return (
    <svg className="pattern-picture" width="28" height="18" viewBox="0 0 28 18" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" aria-hidden>
      <path d={pictureOf(pattern)} />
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

/** The choice in the list of patterns that lays a picture as one. */
const LAY_PICTURE = '\u0000picture'

/** The choice in the list of patterns that reads one from a .pat file. */
const PAT = '\u0000pat'

/** The choice in the list of patterns that stands for a hatch with sizes of its own. */
const OWN = '\u0000own'

/**
 * The settings of a hatch, as rows, all of them its own (the owner's choice: a material or a fill
 * carries its hatch whole, and nothing is kept as a pattern apart): which pattern, from a list of
 * the presets that ship, each by its picture and its name; then its sizes, which are its parameters
 * and leave it that pattern (the owner's choice: pebbles larger or smaller are still pebbles), those
 * of its family (`HatchFamily`) or, for a pattern with none, one size for the whole of it and its
 * angle (`spacing`, `angle`); then the colour of its strokes, how see-through they are with it, and their weight. A .pat file gives
 * a pattern of its own, listed under its name, from the last choice of the list. The Hatch page of the fill window, and the hatch of a
 * material, which may have none (`none`): the other rows are then left out.
 */
export function HatchRows({ value, onChange, layer, none }: { value: Pattern | undefined; onChange: (next: Pattern | undefined) => void; layer?: LayerOption; close?: () => void; none?: boolean }) {
  // A .pat file just read: another of its patterns may be taken, or its unit said, while this is open.
  const [file, setFile] = useState<PatFile | null>(null)
  const kind = value && value.kind !== 'None' ? value.kind : undefined
  const laid = pictureOfFill(value)
  const own = !!value && (isOwnPattern(value) || !!laid)
  const family = value && kind ? familyOfFill(value) : null
  const definition = value && kind ? fillDefinition(value) : undefined
  const preset = kind ? patternDefinition(kind) : undefined
  // A preset is taken as it is: what was set of the one before goes, its colours stay.
  const choose = (next: string) => {
    setFile(null)
    onChange(withSetting(withSetting(withSetting({ ...(value ?? {}), kind: next }, 'spacing', undefined), 'angle', undefined), 'family', undefined))
  }
  const resize = (next: PatternFamily) => onChange(withSetting(withSetting({ ...(value ?? {}), kind: kind ?? 'Lines', family: next as unknown as Pattern['family'] }, 'spacing', undefined), 'angle', undefined))
  const take = (next: PatFile) => {
    setFile(next)
    resize(patFamily(next, family?.angle ?? 0))
  }
  const option = (one: string): SelectOption => ({ value: one, label: nameOf(one), picture: <PatternPicture pattern={{ kind: one }} /> })
  const options: SelectItem[] = [
    ...(none ? [{ value: 'None', label: t('None') }] : []),
    ...(own && value && laid ? [{ value: OWN, label: t('Picture'), picture: <PatternPicture pattern={value} /> }] : own && value && family ? [{ value: OWN, label: ownName(family), picture: <PatternPicture pattern={value} /> }] : []),
    ...HATCH_PATTERNS.map(option),
    // Last, a pattern read from a file: chosen, it asks for the file, and the pattern is what it read.
    { value: PAT, label: t('Import .pat…'), picture: <FileUp size={15} strokeWidth={1.6} aria-hidden /> },
    // And a picture laid in rows: a photograph of marble, of a carpet.
    { value: LAY_PICTURE, label: t('Picture…'), picture: <ImageIcon size={15} strokeWidth={1.6} aria-hidden /> },
  ]
  const importPicture = async () => {
    const file = await platform.openBytes(LAID_EXTENSIONS)
    if (!file) return
    try {
      const asset = await laidPicture(file.bytes)
      // A metre across, as tall as the picture is for that: changed below.
      const width = 1000
      const height = Math.round((width * (asset.height ?? 1)) / (asset.width ?? 1))
      apply([{ op: 'add_asset', asset }])
      setFile(null)
      const kept = value ? withSetting(withSetting(withSetting(value, 'spacing', undefined), 'angle', undefined), 'stroke', undefined) : {}
      onChange({ ...kept, kind: 'Picture', family: { type: 'picture', asset: asset.id, width, height, offset: 0, angle: 0 } as unknown as Pattern['family'] })
    } catch (error) {
      toast((error as Error).message)
    }
  }
  const relay = (patch: Partial<{ width: number; height: number; offset: number; angle: number }>) => value && laid && onChange({ ...value, family: { ...laid, ...patch } as unknown as Pattern['family'] })
  const importPat = async () => {
    const opened = await openPat()
    if (opened) take(opened)
  }
  // A pattern of no family is only made larger or smaller as a whole, and turned; what is its own default is not stored.
  const scale = (spacing: number) => value && preset && onChange(withSetting(value, 'spacing', Math.max(finestOf(preset), spacing) === preset.spacing ? undefined : Math.max(finestOf(preset), spacing)))
  const turn = (angle: number) => value && preset && onChange(withSetting(value, 'angle', angle === (preset.angle ?? 0) ? undefined : angle))
  return (
    <div className="pattern-rows">
      <label className="field">
        <span>{t('Pattern')}</span>
        <Select className="pattern-choice" aria-label={t('Pattern')} named value={own ? OWN : kind ? patternConcept(kind) : 'None'} options={options} onChange={(next) => (next === 'None' ? onChange(undefined) : next === PAT ? void importPat() : next === LAY_PICTURE ? void importPicture() : next !== OWN && choose(next))} search={t('Find a pattern')} />
      </label>
      {value && kind && definition?.alongWall && <p className="hint">{t('Laid across a wall, as thick as the wall is.')}</p>}
      {value && kind && family && !definition?.alongWall && <HatchFamily family={family} onChange={resize} file={file} take={take} />}
      {value && kind && !family && preset && !definition?.alongWall && (
        <>
          <Field label={t('Size')} numeric length min={finestOf(preset)} step={sizeStep(value.spacing ?? preset.spacing)} value={value.spacing ?? preset.spacing} onCommit={(spacing: number) => spacing > 0 && scale(spacing)} />
          <Field label={t('Angle')} numeric suffix="°" value={value.angle ?? preset.angle ?? 0} onCommit={turn} />
        </>
      )}
      {/* A picture: how large one is laid, its proportions kept, how far each row is moved along, its angle, and how see-through it is, a picture having no colour to say it. */}
      {value && laid && (
        <>
          <Field label={t('Width')} numeric length min={1} step={sizeStep(laid.width)} value={laid.width} onCommit={(width: number) => width > 0 && relay({ width, height: Math.round(((width * laid.height) / laid.width) * 10) / 10 })} />
          <Field label={t('Height')} numeric length min={1} step={sizeStep(laid.height)} value={laid.height} onCommit={(height: number) => height > 0 && relay({ height, width: Math.round(((height * laid.width) / laid.height) * 10) / 10 })} />
          <label className="field">
            <span>{t('Offset')}</span>
            <Select
              aria-label={t('Offset')}
              value={String(OFFSETS.find(([offset]) => Math.abs(offset - laid.offset) < 1e-6)?.[0] ?? laid.offset)}
              options={OFFSETS.map(([offset, name]) => ({ value: String(offset), label: t(name) }))}
              onChange={(offset) => relay({ offset: Number(offset) })}
            />
          </label>
          <Field label={t('Angle')} numeric suffix="°" value={laid.angle} onCommit={(angle: number) => relay({ angle })} />
          <div className="field">
            <span>{t('Opacity')}</span>
            <OpacitySlider value={value.opacity ?? 1} onChange={(opacity) => onChange(withSetting(value, 'opacity', opacity >= 1 ? undefined : opacity))} />
          </div>
        </>
      )}
      {value && kind && !laid && (
        <>
          {/* How see-through its strokes are is in their colour: an opacity apart said it twice. One a drawing made before gave is shown in the colour, and goes into it once it is changed. */}
          <div className="field">
            <span>{t('Color')}</span>
            <ColorChoice
              stored={value.opacity !== undefined && value.opacity < 1 && !value.stroke?.startsWith('var(') ? fadeColor(value.stroke ?? HATCH_INK, value.opacity) : value.stroke}
              fallback={HATCH_INK}
              unset={msg('default')}
              layer={layer && { ...layer, byDefault: false }}
              commit={(stroke) => onChange(withSetting(withSetting(value, 'stroke', stroke as string | undefined), 'opacity', undefined))}
            />
          </div>
          <div className="field">
            <span>{t('Weight')}</span>
            <WeightChoice value={value.strokeWidth ?? definition?.strokeWidth ?? HATCH_WEIGHT} label={t('Weight of the strokes, as printed')} onPick={(pixels) => onChange(withSetting(value, 'strokeWidth', pixels === null || pixels === HATCH_WEIGHT ? undefined : pixels))} />
          </div>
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
 * wide as sixteen units of the pattern as it ships: its sizes changed show larger or smaller, as
 * they will be drawn. A pattern of its own (a .pat file, shapes of the plan) shows sixteen of its units.
 */
export function HatchPreview({ pattern, background, layer }: { pattern: Pattern | undefined; background: string; layer?: LayerOption }) {
  const id = useId()
  const laid = pictureOfFill(pattern)
  const href = laidHref(pattern)
  if (laid && href) {
    // Four pictures across, as they are laid: in rows moved along, turned.
    const rows = pictureRows(laid.offset)
    const width = laid.width * 4
    const height = width * 0.3
    return (
      <div className="hatch-preview" style={swatch(background === 'none' ? '#ffffff' : (resolveColor(useStore.getState().doc, background, layer?.color) ?? background))}>
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
          <defs>
            <pattern id={id} patternUnits="userSpaceOnUse" width={laid.width} height={laid.height * rows} patternTransform={laid.angle ? `rotate(${laid.angle})` : undefined}>
              {Array.from({ length: rows }, (_, row) => {
                const along = (row * laid.offset - Math.floor(row * laid.offset)) * laid.width
                return [along, along > 0 ? along - laid.width : null].map((x, k) => x !== null && <image key={`${row}-${k}`} href={href} x={x} y={row * laid.height} width={laid.width} height={laid.height} preserveAspectRatio="none" />)
              })}
            </pattern>
          </defs>
          <rect width={width} height={height} fill={`url(#${id})`} opacity={pattern!.opacity ?? 1} />
        </svg>
      </div>
    )
  }
  const definition = pattern && fillDefinition(pattern)
  const shipped = pattern && !isOwnPattern(pattern) ? patternDefinition(pattern.kind) : undefined
  const usual = shipped ?? definition ?? { spacing: 100, angle: 0 }
  const width = Math.max(shipped ? finestOf(shipped) : definition ? finestOf(definition) : 0, usual.spacing) * 16
  const height = width * 0.3
  const strokes = !pattern
    ? []
    : patternStrokes(
        [
          { x: 0, y: 0 },
          { x: width, y: 0 },
          { x: width, y: height },
          { x: 0, y: height },
        ],
        pattern,
      )
  const weight = pattern ? (pattern.strokeWidth ?? definition?.strokeWidth ?? HATCH_WEIGHT) : HATCH_WEIGHT
  return (
    // With no colour under it, the strokes are shown on paper: a checkerboard would be read as part of the pattern.
    <div className="hatch-preview" style={swatch(background === 'none' ? '#ffffff' : (resolveColor(useStore.getState().doc, background, layer?.color) ?? background))}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
        {strokes.map(([a, b], i) => (
          <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={inkOf(pattern!, layer)} strokeOpacity={pattern!.opacity ?? 1} strokeWidth={Math.max(0.6, weight * 1.5)} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </div>
  )
}

/** A fill as a small square, or `wide` a thumbnail: its colour, with the strokes of its hatch over it, as the drawing paints them. */
export function FillSwatch({ fill, pattern, layer, wide }: { fill: string; pattern?: Pattern; layer?: LayerOption; wide?: boolean }) {
  const doc = useStore((s) => s.doc)
  const hatch = pattern && pattern.kind !== 'None' ? pattern : undefined
  const picture = hatch && pictureOf(hatch)
  const href = laidHref(hatch)
  // A picture laid as a pattern shows as that picture.
  if (href) return <i className={wide ? 'fill-swatch wide' : 'fill-swatch'} style={{ background: `center / cover no-repeat url("${href}")` }} />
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
  const patternName = hatch && hatchName(hatch)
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
