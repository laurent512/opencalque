import { useState } from 'react'
import { Minus, Spline, Waypoints } from 'lucide-react'
import { DEFAULT_INK, PAPER_SERIES, resolveColor, slabThickness, type ParamDef, type PaperSeries } from '@opencalque/core'
import { drawing } from './canvas/drawing'
import { filletReach } from './canvas/gestures/fit'
import { AREA_HATCH } from './canvas/shapes'
import { ColorChoice, colorState } from './ColorChoice'
import { FillChoice } from './FillChoice'
import { msg, t } from './i18n'
import { setPrefs, usePrefs } from './prefs'
import { keepToolPlacing, placesObject, setTool, useStore } from './store'
import { ICONS, itemOf, type ButtonTool } from './toolbar'
import { buttonOfMode, PLACE_MODES, pickMode, placeModeOf, type PlaceMode } from './placeModes'
import { registry } from './extensions'
import { type Tool } from './tools'
import { WallToolMaterial } from './panels/properties/walls'
import { WallToolPresets } from './panels/properties/presets'
import { chooseOpeningMode, openingModeOf } from './panels/properties/breakthrough'
import { DoorWays, useWaysToOpen } from './DoorWays'
import { DashPicker, JustifyPicker, OneOf, scrub, YesNo } from './ui'
import { formatNumber, parseLength, parseNumber, unit, unitSuffix } from './units'
import { Select } from './Select'
import { StrokeChoice } from './StrokeChoice'
import { penOf } from './strokes'
import { WeightChoice } from './WeightChoice'

/** Where the clicked points can lie on a wall, as it is drawn: they are its corners, and the line it keeps. */
const JUSTIFY = {
  left: msg('Points along the left face of the wall'),
  center: msg('Points along the middle of the wall'),
  right: msg('Points along the right face of the wall'),
}

type Kind = 'length' | 'angle' | 'percent'
type Size = { which: 'a' | 'b'; label: string; kind: Kind }
const box: Size[] = [
  { which: 'a', label: msg('Width'), kind: 'length' },
  { which: 'b', label: msg('Height'), kind: 'length' },
]
const run: Size[] = [
  { which: 'a', label: msg('Length'), kind: 'length' },
  { which: 'b', label: msg('Angle'), kind: 'angle' },
]
/** A curve and an arc are not going the way their points lie: of those, only how far apart they are can be typed. */
const span: Size[] = [run[0]]
/** What can be typed once an arc has its two ends, for a circle, and for the corner a fillet rounds. */
const bend: Size[] = [{ which: 'a', label: msg('Radius'), kind: 'length' }]
/** The sizes each tool lets you type: lengths, an angle, or for resizing a percentage. */
const SIZES: Partial<Record<Tool, Size[]>> = {
  rect: box,
  ellipse: box,
  circle: bend,
  fillet: bend,
  paper: box,
  line: run,
  curve: span,
  offset: [{ which: 'a', label: msg('Distance'), kind: 'length' }],
  arc: span,
  wall: run,
  railing: run,
  slab: run,
  hole: run,
  divider: run,
  gridline: run,
  rotate: [{ which: 'b', label: msg('Angle'), kind: 'angle' }],
  move: run,
  copy: run,
  // Nothing to type: the bar holds the choice of drawing dimensions one by one or in a chain.
  dimension: [],
  // Nothing to type: the bar holds the fill a click gives the area.
  fill: [],
}
/**
 * The tools whose shapes take the colour of lines chosen in the bar, and of those the ones that
 * make closed shapes, which take its fill too (the line tool closes a polygon). Line weights and
 * kinds of line are set afterwards, in the properties.
 */
const INKED: Tool[] = ['rect', 'ellipse', 'circle', 'line', 'curve', 'arc', 'wall', 'railing', 'gridline']
/** The tools that draw as the wall tool does (a wall, a railing): thickness, reference line, material and saved settings in the bar. */
const WALL_LIKE: Tool[] = ['wall', 'railing']
const FILLED: Tool[] = ['rect', 'ellipse', 'circle', 'line', 'curve', 'fill']

/**
 * One size of the shape being drawn. It follows the pointer until a value is typed into it; a
 * typed value then holds, and Enter finishes the shape with it. Lengths are typed in the unit set
 * in Preferences (or with a unit written after them) and kept in millimetres.
 */
/** `suggest`: what follows the pointer is only offered, faint, as the most it can be (a fillet's radius: none typed is a sharp corner). */
function SizeField({ which, label, kind, bare, suggest }: Size & { bare?: boolean; suggest?: boolean }) {
  const angle = kind === 'angle'
  const locked = useStore((s) => s.drawLocks[which])
  const live = useStore((s) => s.drawLive?.[which])
  /** What is being typed, or null while the field just reflects the drawing. */
  const [typed, setTyped] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const value = locked ?? live
  const setLock = (next: number | undefined) => {
    const { [which]: _, ...rest } = useStore.getState().drawLocks
    useStore.setState({ drawLocks: next === undefined ? rest : { ...rest, [which]: next } })
    drawing.refresh?.()
  }
  const written = (n: number | undefined) => (n === undefined ? '' : kind === 'length' ? formatNumber(n) : String(Math.round(n * 10) / 10))
  const shown = suggest && locked === undefined ? '' : written(value)
  const offered = suggest && locked === undefined && live !== undefined ? t('max {value}', { value: written(live) }) : shown
  return (
    <label className={`quick-field quick-size${locked !== undefined ? ' locked' : ''}`} title={t('Type a value to fix it, then press Enter to draw. Esc lets it follow the pointer again.')}>
      <span>{label}</span>
      <input
        inputMode="decimal"
        // A focused field that still follows the pointer is left empty, with the moving value
        // behind it as a hint: whatever is typed then starts from nothing, never added to a
        // number that changed under the caret.
        value={typed ?? (focused && locked === undefined ? '' : shown)}
        placeholder={offered}
        onFocus={(e) => {
          setFocused(true)
          e.target.select()
        }}
        onChange={(e) => {
          setTyped(e.target.value)
          // A length must be positive, a percentage too and no more than 100; an angle can be anything.
          const n = kind === 'length' ? parseLength(e.target.value) : parseNumber(e.target.value)
          setLock(n !== null && Number.isFinite(n) && (angle || n > 0) ? (kind === 'percent' ? Math.min(n, 100) : n) : undefined)
        }}
        onBlur={() => {
          setFocused(false)
          setTyped(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            drawing.commit?.()
            setTyped(null)
            e.currentTarget.select()
          } else if (e.key === 'Escape') {
            setLock(undefined)
            setTyped(null)
            e.currentTarget.blur()
          }
        }}
      />
      {!bare && <em>{kind === 'angle' ? '°' : kind === 'percent' ? '%' : unitSuffix()}</em>}
    </label>
  )
}

/**
 * The radius of Fillet: by default a share of the largest radius that fits at each corner, so 100%
 * rounds it as much as it can be whatever its size, or a length. Switching from one to the other
 * turns what was typed into the other, at the corner last pointed at; with none yet, it is left out.
 */
function FilletRadius() {
  const percent = usePrefs((prefs) => prefs.filletPercent)
  usePrefs((prefs) => prefs.unit)
  const switchTo = (next: boolean) => {
    const { drawLocks } = useStore.getState()
    const { a, ...rest } = drawLocks
    const reach = filletReach()
    setPrefs({ filletPercent: next })
    const turned = a === undefined || reach === null || !(reach > 0) ? undefined : next ? Math.min(100, Math.round((a / reach) * 1000) / 10) : Math.round((Math.min(a, 100) / 100) * reach)
    useStore.setState({ drawLocks: turned === undefined || !(turned > 0) ? rest : { ...rest, a: turned } })
    drawing.refresh?.()
  }
  return (
    <>
      <SizeField which="a" label={t('Radius')} kind={percent ? 'percent' : 'length'} bare suggest />
      <YesNo
        label={t('Radius in')}
        value={percent}
        onChange={switchTo}
        words={['%', unitSuffix() || unit()]}
        titles={[t('In percent of the largest radius that fits at each corner'), t('As a length')]}
      />
    </>
  )
}

/**
 * The lines of the shapes drawn next, as a stroke of the Properties panel is set: their colour (the
 * layer's unless another is chosen), their weight and their kind of line, in one window.
 */
function DrawStroke({ color, width, dash, layerInk, doc }: { color: string | null; width: number | null; dash: number[] | null; layerInk: string; doc: Parameters<typeof colorState>[0] }) {
  const layer = { color: layerInk, several: false, byDefault: true }
  const { linked, followsLayer, shown } = colorState(doc, color ?? undefined, layerInk, layer)
  // With no weight chosen, a shape is drawn with the weight a style has by default.
  const pixels = width ?? 1
  return (
    <StrokeChoice label={t('Lines of the next shapes')} title={t('Colour, weight and kind of line of the next shapes')} caption={t('Line')} color={shown} linked={!!linked} followsLayer={followsLayer} mm={penOf(pixels)} dash={dash}>
      <div className="field">
        <span>{t('Color')}</span>
        <ColorChoice stored={color ?? undefined} fallback={layerInk} unset={msg('from layer')} layer={layer} commit={(next) => useStore.setState({ drawColor: (next as string | undefined) ?? null })} />
      </div>
      <div className="field">
        <span>{t('Weight')}</span>
        <WeightChoice value={pixels} label={t('Weight')} onPick={(next) => useStore.setState({ drawWidth: next })} />
      </div>
      <div className="field">
        <span>{t('Line')}</span>
        <DashPicker value={dash} label={t('Line')} onPick={(pattern) => useStore.setState({ drawDash: pattern })} />
      </div>
    </StrokeChoice>
  )
}

/**
 * A size the slab tool draws the next slabs with, in the unit of the drawing: their thickness (`least`
 * 1 mm), or the height of their top (any). A thickness left empty is the slab of their level, written
 * faint (`implied`), which they follow as it changes.
 */
function SlabSize({ which, label, title, least, implied }: { which: 'slabThickness' | 'slabHeight'; label: string; title?: string; least?: number; implied?: number }) {
  const value = useStore((s) => s[which])
  const set = (text: string) => {
    if (implied !== undefined && text.trim() === '') return useStore.setState({ [which]: null })
    const mm = parseLength(text)
    if (mm !== null && Number.isFinite(mm) && (least === undefined || mm >= least)) useStore.setState({ [which]: mm })
  }
  return (
    <label className="quick-field locked" title={title}>
      <span>{label}</span>
      <input
        inputMode="decimal"
        defaultValue={value === null ? '' : formatNumber(value)}
        placeholder={implied !== undefined ? formatNumber(implied) : undefined}
        key={String(value)}
        {...scrub(() => value ?? implied ?? 0, (mm) => useStore.setState({ [which]: mm }), 10, least ?? -Infinity)}
        onBlur={(e) => set(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <em>{unitSuffix()}</em>
    </label>
  )
}

/**
 * A size of the object about to be placed, in the bar above the tools: a wall opening's width, its
 * height or how high above the floor it starts, a stair's width. Set on what the tool places
 * (`placing.props`), so the next one placed is alike, and the click that places it uses the value
 * typed; kept by the Opening tool for the next time it is chosen.
 */
function PlacingLength({ field, label, least }: { field: string; label: string; least?: number }) {
  const placing = useStore((s) => s.placing)
  const kind = placing?.type === 'parametric' ? registry.parametric.get(placing.kind) : undefined
  const props = kind && placing?.type === 'parametric' ? registry.resolveProps(kind, placing.props ?? {}) : {}
  const value = kind ? Number(props[field]) || 0 : 0
  const set = (mm: number) => {
    const now = useStore.getState().placing
    if (now?.type === 'parametric') keepToolPlacing({ ...now, props: { ...now.props, [field]: mm } })
  }
  if (!kind) return null
  return (
    <label className="quick-field locked">
      <span>{label}</span>
      <input
        inputMode="decimal"
        defaultValue={formatNumber(value)}
        key={value}
        title={t('Hold Alt and drag sideways to change the value')}
        {...scrub(() => value, (mm) => set(mm), 10, least ?? 0)}
        onBlur={(e) => {
          const mm = parseLength(e.target.value)
          if (mm !== null && Number.isFinite(mm) && (least === undefined || mm >= least)) set(mm)
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <em>{unitSuffix()}</em>
    </label>
  )
}

/**
 * A choice of the object about to be placed, in the bar above the tools, named and offered as its
 * parameter is, in the words of its kind (which way a stair turns, goes). `shown` offers it in the
 * words of another parameter, a yes and no said as two of its options: whether a spiral turns
 * clockwise as which way a stair turns, Right being clockwise as one climbs.
 */
function PlacingChoice({ param, shown }: { param: ParamDef; shown?: ParamDef }) {
  const placing = useStore((s) => s.placing)
  if (placing?.type !== 'parametric') return null
  const kind = registry.parametric.get(placing.kind)
  if (!kind) return null
  const value = registry.resolveProps(kind, placing.props ?? {})[param.key]
  const set = (next: string | boolean) => {
    const now = useStore.getState().placing
    if (now?.type === 'parametric') keepToolPlacing({ ...now, props: { ...now.props, [param.key]: next } })
  }
  const words = shown ?? param
  const options = words.options ?? []
  const current = shown ? (value === true ? options[0] : options[1]) : String(value)
  return (
    <div className="quick-choice">
      <span>{t(words.label)}</span>
      <OneOf label={t(words.label)} value={current ?? ''} onChange={(option) => set(shown ? option === options[0] : option)} options={options.map((option) => ({ value: option, word: t(option), title: `${t(words.label)}: ${t(option)}` }))} />
    </div>
  )
}

/**
 * The main settings of a stair about to be placed, under its shape in the bar (the owner's choice):
 * how wide (a spiral, its radius), which way it turns (an L or a U; a spiral, clockwise or not, said
 * the same way) and whether it goes up or down from this floor. A straight stair, which does not
 * turn, keeps the place of the turn unseen, so that the bar stays as wide in every shape (#131).
 */
function StairSettings({ kind: id }: { kind: string }) {
  const kind = registry.parametric.get(id)
  if (!kind) return null
  const param = (key: string) => kind.params.find((one) => one.key === key)
  const size = param('width') ?? param('radius')
  // How an L turns: its words say a spiral's way too, and keep a straight stair's room for it.
  const turnWords = registry.parametric.get('arch.stair.l')?.params.find((one) => one.key === 'turn')
  const turn = param('turn')
  const clockwise = param('clockwise')
  const goes = param('goes')
  return (
    <div className="quick-group">
      {size && <PlacingLength field={size.key} label={t(size.label)} least={1} />}
      {turn && <PlacingChoice param={turn} />}
      {!turn && clockwise && turnWords && <PlacingChoice param={clockwise} shown={turnWords} />}
      {!turn && !clockwise && turnWords && (
        <div className="quick-choice reserved" aria-hidden>
          <span>{t(turnWords.label)}</span>
          <OneOf label={t(turnWords.label)} value={String(turnWords.default)} onChange={() => {}} options={(turnWords.options ?? []).map((option) => ({ value: option, word: t(option) }))} />
        </div>
      )}
      {goes && <PlacingChoice param={goes} />}
    </div>
  )
}

/**
 * Floats above the toolbar while a drawing tool is in use: the sizes of the shape being drawn,
 * which can be typed instead of dragged, and the colour of the lines and the fill the next shapes get.
 */
export function QuickBar() {
  const tool = useStore((s) => s.tool)
  const placingKind = useStore((s) => (placesObject(s.tool) && s.placing?.type === 'parametric' ? s.placing.kind : null))
  const openingMode = useStore((s) => (s.tool === 'breakthrough' || s.tool === 'slot' ? openingModeOf(s.placing) : null))
  const placeMode = useStore((s) => placeModeOf(s.tool, s.placing))
  const modeButton = buttonOfMode(placeMode)
  const color = useStore((s) => s.drawColor)
  const width = useStore((s) => s.drawWidth)
  const dash = useStore((s) => s.drawDash)
  const doc = useStore((s) => s.doc)
  const fill = useStore((s) => s.drawFill)
  const pattern = useStore((s) => s.drawPattern)
  // The colour of the layer drawn on, which lines take unless given another: shown as it is, not as black.
  const layerInk = useStore((s) => resolveColor(s.doc, s.doc.layers[s.activeLayer]?.color) ?? DEFAULT_INK)
  const wallThickness = useStore((s) => s.wallThickness)
  const railingThickness = useStore((s) => s.railingThickness)
  const railingHeight = useStore((s) => s.railingHeight)
  const railingStyle = useStore((s) => s.railingStyle)
  // How thick a slab of no thickness of its own is where it is drawn: its level's slab, else 20 cm.
  const tiedSlab = useStore((s) => slabThickness(s.doc, { parent: s.scope }))
  const wallJustify = useStore((s) => s.wallJustify)
  const paperScale = useStore((s) => s.paperScale)
  const paperSeries = usePrefs((p) => p.paperSeries)
  const dimensionMode = usePrefs((p) => p.dimensionMode)
  const dividerShape = usePrefs((p) => p.dividerShape)
  const curveKind = usePrefs((p) => p.curveKind)
  // The rotate tool takes an angle once its base line is set, at its second step.
  const started = useStore((s) => s.drawStep > (s.tool === 'rotate' ? 1 : 0))
  const bending = useStore((s) => s.tool === 'arc' && s.drawStep >= 2)
  // A curved divider is not going the way its points lie: as a curve, only how far apart they are can be typed.
  const sizes = bending ? bend : tool === 'divider' && dividerShape === 'curved' ? span : SIZES[tool]
  // A wall opening about to be placed has its sizes in the bar: width, height, underside height.
  const opening = placingKind === 'arch.wallopening'
  const door = useWaysToOpen()
  // The choice of modes of a tool that has some, first in the bar, in a group of its own (#131), its
  // widest mode first and the one it starts in (the owner's choice). The bar always takes the width
  // of that mode, centred so, and the choice stays where it is
  // whatever the mode: the fields of a mode that has them (Slab's thickness and material, an opening's
  // sizes in a wall) keep their place, unseen, in the modes that have none (`reserved`, the owner's choice).
  const hasModes = !!openingMode || tool === 'slab' || tool === 'hole' || tool === 'dimension' || tool === 'curve' || tool === 'divider' || !!modeButton
  const modes = (
    <>
      {openingMode && (
        <OneOf
          label={t(tool === 'slot' ? 'Slot' : 'Opening')}
          value={openingMode}
          onChange={chooseOpeningMode}
          options={
            // The mode with the most fields first, and the one the tool starts in: the bar is as wide as it from the start (#131).
            tool === 'slot'
              ? [
                  { value: 'wall', word: t('Wall'), title: t('Into the face of a wall, clicked beside it') },
                  { value: 'slab', word: t('Slab'), title: t('Into a ceiling or a floor, drawn by two corners: a slot, a channel or a pit') },
                ]
              : [
                  { value: 'wall', word: t('Wall'), title: t('Through a wall, clicked in it as a window is') },
                  { value: 'slab', word: t('Slab'), title: t('Through a ceiling, a floor or a foundation, drawn by two corners') },
                ]
          }
        />
      )}
      {(tool === 'slab' || tool === 'hole') && (
        <OneOf
          label={t('Slab')}
          value={tool}
          onChange={(mode) => setTool(mode)}
          options={[
            { value: 'slab', word: t('Slab'), title: t(ICONS.slab[0]) },
            { value: 'hole', word: t('Opening in the floor'), title: t(ICONS.hole[0]) },
          ]}
        />
      )}
      {tool === 'dimension' && (
        <OneOf
          label={t('Dimensions')}
          value={dimensionMode}
          onChange={(mode) => setPrefs({ dimensionMode: mode })}
          options={[
            { value: 'single', word: t('Single'), title: t('One dimension at a time: two points, then where its line goes') },
            { value: 'line', word: t('In line'), title: t('Each dimension starts where the last one ended, on the line of the first: a click for each point, until you click the last point again or press Esc') },
            { value: 'corners', word: t('Chain'), title: t('Each dimension starts where the last one ended: its end, then where its line goes, until you click the last point again or press Esc') },
          ]}
        />
      )}
      {tool === 'curve' && (
        <OneOf
          label={t('Curved line')}
          value={curveKind}
          onChange={(kind) => setPrefs({ curveKind: kind })}
          options={[
            { value: 'through', word: <Spline size={16} aria-hidden />, title: t('A curve through the points you click') },
            { value: 'pulled', word: <Waypoints size={16} aria-hidden />, title: t('A spline: a curve the points you click pull, as in CAD programs') },
          ]}
        />
      )}
      {tool === 'divider' && (
        <OneOf
          label={t('Room divider')}
          value={dividerShape}
          onChange={(shape) => setPrefs({ dividerShape: shape })}
          options={[
            // As the Line and Curved line tools are drawn; what each does is in its tip.
            { value: 'straight', word: <Minus size={16} aria-hidden />, title: t('Straight dividers, each starting where the last one ended, until you click the last point again or press Esc') },
            { value: 'curved', word: <Spline size={16} aria-hidden />, title: t('One divider curving through the points you click, until you click the last point again or press Esc') },
          ]}
        />
      )}
      {modeButton && (
        <OneOf
          label={t(itemOf(modeButton)?.title ?? modeButton)}
          value={placeMode ?? ''}
          onChange={pickMode}
          options={(PLACE_MODES[modeButton] as PlaceMode[])
            .filter((mode) => mode.tool || registry.parametric.has(mode.id))
            .map((mode) => ({ value: mode.id, word: t(mode.word), title: mode.tool ? t(ICONS[mode.tool as ButtonTool][0]) : t(registry.parametric.get(mode.id)?.label ?? mode.id) }))}
        />
      )}
    </>
  )
  const slabs = tool === 'slab' || tool === 'hole'
  if (!sizes && !opening && !hasModes && !door) return null
  // A length or an angle means nothing before there is a point to measure it from. A
  // width and a height do: typed first, they make a box that one click places. So does the
  // distance of an offset, which a click then places a copy at, the radius of a circle, which a
  // click places by its centre, and that of a fillet, which stays for the corners made next.
  const upfront = sizes === box || tool === 'offset' || tool === 'circle' || tool === 'fillet'
  // What is measured from a point clicked (the length and angle of the side being drawn, an arc's
  // radius) comes on a row of its own over the tool's settings, only while it is drawn: the row of
  // settings, what was there when the tool was chosen, does not change at the first click (#131, the
  // owner's choice). What can be typed before any click (a box's sizes, a distance, a radius) is a setting.
  const live = !upfront && started && !!sizes && sizes.length > 0
  return (
    <div className="quickbar">
      {live && (
        <div className="quick-row">
          <div className="quick-group">
            {sizes.map((size) => (
              <SizeField key={size.which} {...size} label={t(size.label)} />
            ))}
          </div>
        </div>
      )}
      <div className="quick-row">
        {hasModes && <div className="quick-group">{modes}</div>}
        {modeButton === 'stair' && placingKind && <StairSettings kind={placingKind} />}
        {door && <DoorWays {...door} />}
        {(opening || tool === 'breakthrough') && (
          <div className={opening ? 'quick-group' : 'quick-group reserved'} aria-hidden={!opening || undefined}>
            <PlacingLength field="width" label={t('Width')} least={1} />
            <PlacingLength field="height" label={t('Height')} least={1} />
            <PlacingLength field="sillHeight" label={t('Underside height')} least={0} />
          </div>
        )}
        <div className="quick-group">
          {upfront && sizes && tool !== 'fillet' && sizes.map((size) => <SizeField key={size.which} {...size} label={t(size.label)} />)}
          {tool === 'fillet' && <FilletRadius />}
          {WALL_LIKE.includes(tool) && (
            <label className="quick-field locked">
              <span>{t('Thickness')}</span>
              <input
                inputMode="decimal"
                defaultValue={formatNumber(tool === 'railing' ? railingThickness : wallThickness)}
                key={tool === 'railing' ? railingThickness : wallThickness}
                title={t('Hold Alt and drag sideways to change the value')}
                {...scrub(
                  () => (tool === 'railing' ? railingThickness : wallThickness),
                  (mm) => useStore.setState(tool === 'railing' ? { railingThickness: mm } : { wallThickness: mm }),
                  10,
                  10,
                )}
                onBlur={(e) => {
                  const mm = parseLength(e.target.value)
                  if (mm !== null && mm > 0) useStore.setState(tool === 'railing' ? { railingThickness: mm } : { wallThickness: mm })
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
              <em>{unitSuffix()}</em>
            </label>
          )}
          {tool === 'railing' && (
            <Select
              className="quick-select"
              aria-label={t('Railing style')}
              title={t('Railing style')}
              value={railingStyle}
              onChange={(value) => useStore.setState({ railingStyle: value === 'glass' ? 'glass' : value === 'posts' ? 'posts' : 'solid' })}
              options={[
                { value: 'solid', label: t('Solid panel') },
                { value: 'glass', label: t('Glass panel') },
                { value: 'posts', label: t('Posts') },
              ]}
            />
          )}
          {tool === 'railing' && (
            <label className="quick-field locked">
              <span>{t('Height')}</span>
              <input
                inputMode="decimal"
                defaultValue={formatNumber(railingHeight)}
                key={railingHeight}
                title={t('Hold Alt and drag sideways to change the value')}
                {...scrub(() => railingHeight, (mm) => useStore.setState({ railingHeight: mm }), 10, 10)}
                onBlur={(e) => {
                  const mm = parseLength(e.target.value)
                  if (mm !== null && mm > 0) useStore.setState({ railingHeight: mm })
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
              <em>{unitSuffix()}</em>
            </label>
          )}
          {WALL_LIKE.includes(tool) && (
            <JustifyPicker
              value={wallJustify}
              names={{ left: t(JUSTIFY.left), center: t(JUSTIFY.center), right: t(JUSTIFY.right) }}
              label={t('Where the points you click lie on the wall')}
              onPick={(value) => useStore.setState({ wallJustify: value })}
            />
          )}
          {tool === 'paper' && (
            <label className="quick-field locked" title={t('The drawing scale of the sheet. It sets how much of the drawing a standard format covers.')}>
              <span>{t('Scale')}</span>
              <input
                inputMode="decimal"
                defaultValue={`1:${paperScale}`}
                key={paperScale}
                onBlur={(e) => {
                  const scale = parseNumber(e.target.value.replace(/^\s*1\s*[:/]/, ''))
                  if (scale > 0) useStore.setState({ paperScale: scale })
                  else e.target.value = `1:${paperScale}`
                  drawing.refresh?.()
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
            </label>
          )}
          {tool === 'paper' && (
            <Select
              className="quick-select"
              aria-label={t('Sheet sizes')}
              title={t('The standard sheets a paper is drawn to: ISO (A4, A3…), or the ARCH and ANSI sizes used in the United States. Any of them can be given to a paper in its properties.')}
              value={paperSeries}
              onChange={(series) => {
                setPrefs({ paperSeries: series as PaperSeries })
                drawing.refresh?.()
              }}
              options={PAPER_SERIES.map((series) => ({ value: series, label: series }))}
            />
          )}
        </div>
        {slabs && (
          <div className={tool === 'slab' ? 'quick-group' : 'quick-group reserved'} aria-hidden={tool !== 'slab' || undefined}>
            <SlabSize which="slabThickness" label={t('Thickness')} least={1} implied={tiedSlab} title={t('Left empty, as thick as the slab of the level')} />
            <SlabSize which="slabHeight" label={t('Z')} title={t('How high the top of the next slabs is over the floor; 0 lays them under it')} />
          </div>
        )}
        <div className={tool === 'hole' ? 'quick-group reserved' : 'quick-group'} aria-hidden={tool === 'hole' || undefined} hidden={!INKED.includes(tool) && !FILLED.includes(tool) && !slabs}>
          {/* With no colour of their own, lines take the layer's: the swatch shows it, marked as the layer's. A fill area has no lines of its own. */}
          {INKED.includes(tool) && <DrawStroke color={color} width={width} dash={dash} layerInk={layerInk} doc={doc} />}
          {WALL_LIKE.includes(tool) && (
            <span className="quick-field locked">
              <span>{t('Material')}</span>
              <WallToolMaterial of={tool === 'railing' ? 'railingMaterial' : 'wallMaterial'} />
            </span>
          )}
          {/* The saved settings are the wall tool's: its thickness, material and layer, which a railing does not take. */}
          {tool === 'wall' && <WallToolPresets compact />}
          {slabs && (
            <span className="quick-field locked">
              <span>{t('Material')}</span>
              <WallToolMaterial of="slabMaterial" />
            </span>
          )}
          {FILLED.includes(tool) && (
            <FillChoice
              compact
              caption={t('Fill')}
              title={t('Fill of the next closed shapes')}
              fill={fill ?? undefined}
              // The Fill area tool hatches with lines when nothing is chosen, and says so.
              pattern={pattern ?? (tool === 'fill' && !fill ? AREA_HATCH : undefined)}
              fallback="none"
              unset={msg('none')}
              layer={{ color: layerInk, several: false, byDefault: false }}
              commit={(change) => useStore.setState({ ...('fill' in change ? { drawFill: change.fill ?? null } : {}), ...('pattern' in change ? { drawPattern: change.pattern ?? null } : {}) })}
            />
          )}
        </div>
      </div>
    </div>
  )
}
