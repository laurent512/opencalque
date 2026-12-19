import { arcPoints, type ParametricKind, type Primitive, type Vec2 } from '@opencalque/core'
import { Info } from 'lucide-react'
import type { ReactNode } from 'react'
import { registry } from '../../extensions'
import { t } from '../../i18n'
import { Tip } from '../../Tip'

/*
 * What the sizes of a stair measure, drawn: a flight from the side, its step height, the depth of a
 * step, its nosing and its height, and under it the stair from above, its width and what only its
 * kind has (asked for by the owner, December 2026). It explains what each field is, on a stair of
 * four steps whatever the one selected, and says no figure of that one: with them, it read as a
 * drawing of it (the owner's choice). Each size is called as its field in Properties is. Steps are
 * counted as people count them, one for each rise, the last up to the upper floor, and a step is shown
 * as that: what one climbs, the upright, in a thick line with its name (the owner's choice: named under
 * what one steps on, the last looked like a piece of the slab). A step's depth is from edge to edge, the nosing not counted in it, as its field sets it.
 */

/** The example from the side, in pixels: how high and how deep a step is, its nosing, where its first edge and its floor are. */
const RISE = 38
const TREAD = 72
const NOSE = 9
const EDGE = 284
const FLOOR = 190
/** Its steps, the last the upper floor: one more than it has treads. */
const STEPS = 4
const TREADS = STEPS - 1
const TOP = FLOOR - STEPS * RISE
const BACK = EDGE - TREADS * TREAD
/** Where the slabs start, the plan (under the side view), and how wide the whole is. */
const START = 4
const PLAN = FLOOR + 32
const WIDE = 420

/** A measured length, an arrow at each end. */
function Measure({ from, to, kind }: { from: Vec2; to: Vec2; kind: string }) {
  const long = Math.hypot(to.x - from.x, to.y - from.y)
  const [ux, uy] = [(to.x - from.x) / long, (to.y - from.y) / long]
  const size = Math.min(5, long / 3)
  const head = (at: Vec2, way: number) =>
    `M${at.x + way * ux * size - uy * size * 0.6} ${at.y + way * uy * size + ux * size * 0.6}L${at.x} ${at.y}L${at.x + way * ux * size + uy * size * 0.6} ${at.y + way * uy * size - ux * size * 0.6}`
  return <path className={`measure ${kind}`} d={`M${from.x} ${from.y}L${to.x} ${to.y}${head(from, 1)}${head(to, -1)}`} />
}

const points = (ring: Vec2[]) => ring.map((p) => `${p.x},${p.y}`).join(' ')
const path = (line: Vec2[]) => `M${line.map((p) => `${p.x} ${p.y}`).join('L')}`

/** An example of the stair from above, as its kind draws it, climbing to the left as in the side view; `at` is where its own origin is. */
function Plan({ prims, at }: { prims: Primitive[]; at: Vec2 }) {
  const place = (p: Vec2) => ({ x: at.x + p.y, y: at.y - p.x })
  return (
    <>
      {prims.map((p, i) => {
        if (p.kind === 'path') return p.closed ? <polygon key={i} className="body" points={points(p.points.map(place))} /> : <polyline key={i} className="edge" points={points(p.points.map(place))} />
        if (p.kind !== 'ellipse') return null
        const centre = place({ x: p.cx, y: p.cy })
        return <ellipse key={i} className="edge" cx={centre.x} cy={centre.y} rx={p.ry} ry={p.rx} />
      })}
    </>
  )
}

function StairMeasures({ kind }: { kind: ParametricKind }) {
  const name = (key: string) => t((kind.params.find((p) => p.key === key) ?? kind.worked?.find((w) => w.key === key))?.label ?? key)
  const has = (key: string) => kind.params.some((p) => p.key === key)
  const example = (sizes: Record<string, unknown>) => kind.build(registry.resolveProps(kind, { ...sizes, goes: 'Up', numbered: false, cut: 0 }), {})
  const edge = (k: number) => EDGE - k * TREAD
  const level = (k: number) => FLOOR - k * RISE
  // Up its risers, each set back under the edge of its step by the nosing, the last up to the upper floor, as thick
  // here as a step is high so that it looks as the others do; then back under it, down and along the floor.
  const side: Vec2[] = []
  for (let k = 0; k < TREADS; k++)
    side.push({ x: edge(k) - NOSE, y: level(k) }, { x: edge(k) - NOSE, y: level(k + 1) + 5 }, { x: edge(k), y: level(k + 1) + 5 }, { x: edge(k), y: level(k + 1) })
  side.push({ x: BACK, y: level(TREADS) }, { x: BACK, y: TOP }, { x: START, y: TOP }, { x: START, y: level(TREADS) }, { x: BACK, y: level(TREADS) }, { x: BACK, y: FLOOR })
  const riser = (k: number) => (k === TREADS ? BACK : edge(k) - NOSE)

  // The same four steps from above: one before a landing and one after, the landing and the upper floor the two others.
  let high = 0
  let plan: ReactNode = null
  if (kind.kind === 'arch.stair') {
    const wide = 46
    high = wide + 36
    plan = (
      <>
        {Array.from({ length: STEPS }, (_, k) => (
          <path key={k} className="guide" d={`M${edge(k)} ${FLOOR}V${PLAN}`} />
        ))}
        <Plan prims={example({ width: wide, tread: TREAD, steps: TREADS })} at={{ x: EDGE, y: PLAN + wide }} />
        <Measure kind="width" from={{ x: EDGE + 14, y: PLAN }} to={{ x: EDGE + 14, y: PLAN + wide }} />
        <text className="width" x={EDGE + 22} y={PLAN + wide / 2 + 4}>
          {name('width')}
        </text>
        <Measure kind="length" from={{ x: BACK, y: PLAN + wide + 14 }} to={{ x: EDGE, y: PLAN + wide + 14 }} />
        <text className="length" x={(BACK + EDGE) / 2} y={PLAN + wide + 30} textAnchor="middle">
          {name('length')}
        </text>
      </>
    )
  } else if (kind.kind === 'arch.stair.l') {
    const [wide, deep] = [44, 44]
    const foot = { x: EDGE, y: PLAN + deep + wide }
    high = deep + wide + 34
    plan = (
      <>
        <Plan prims={example({ width: wide, tread: deep, steps: 2, before: 1, turn: 'Right' })} at={foot} />
        <Measure kind="width" from={{ x: foot.x + 14, y: foot.y - wide }} to={{ x: foot.x + 14, y: foot.y }} />
        <text className="width" x={foot.x + 22} y={foot.y - wide / 2 + 4}>
          {name('width')}
        </text>
        <Measure kind="length" from={{ x: foot.x - deep, y: foot.y + 12 }} to={{ x: foot.x, y: foot.y + 12 }} />
        <text className="length" x={foot.x - deep / 2} y={foot.y + 28} textAnchor="middle">
          {name('before')}
        </text>
      </>
    )
  } else if (kind.kind === 'arch.stair.u') {
    const [wide, deep, gap] = [38, 44, 16]
    const foot = { x: EDGE, y: PLAN + 2 * wide + gap }
    high = 2 * wide + gap + 10
    plan = (
      <>
        <Plan prims={example({ width: wide, tread: deep, steps: 2, gap, turn: 'Right' })} at={foot} />
        <Measure kind="length" from={{ x: foot.x + 14, y: foot.y - wide - gap }} to={{ x: foot.x + 14, y: foot.y - wide }} />
        <text className="length" x={foot.x + 22} y={foot.y - wide - gap / 2 + 4}>
          {name('gap')}
        </text>
        <Measure kind="width" from={{ x: foot.x + 14, y: foot.y - wide }} to={{ x: foot.x + 14, y: foot.y }} />
        <text className="width" x={foot.x + 22} y={foot.y - wide / 2 + 4}>
          {name('width')}
        </text>
      </>
    )
  } else if (kind.kind === 'arch.stair.spiral') {
    const [radius, inner, sweep] = [84, 16, 135]
    const centre = { x: 176, y: PLAN + 18 }
    high = radius + 36
    // Round the outside, from the foot by as much as it turns, on the sheet as `Plan` turns it.
    const round = arcPoints({ x: 0, y: 0 }, radius + 8, 90, 90 + sweep, 48).map((p) => ({ x: centre.x + p.y, y: centre.y - p.x }))
    const out = (r: number, degrees: number) => ({ x: centre.x + r * Math.cos((degrees * Math.PI) / 180), y: centre.y + r * Math.sin((degrees * Math.PI) / 180) })
    const end = round[round.length - 1]
    plan = (
      <>
        <Plan prims={example({ radius, inner, sweep, steps: TREADS, clockwise: true })} at={centre} />
        <path className="measure tread" d={path(round)} />
        <text className="tread" x={end.x - 6} y={end.y + 4} textAnchor="end">
          {name('sweep')}
        </text>
        <Measure kind="width" from={centre} to={out(radius, 22)} />
        <path className="guide" d={path([out(radius, 22), { x: 282, y: out(radius, 22).y }])} />
        <text className="width" x={286} y={out(radius, 22).y + 4}>
          {name('radius')}
        </text>
        <Measure kind="length" from={centre} to={out(inner, -40)} />
        <path className="guide" d={path([out(inner, -40), { x: 282, y: out(inner, -40).y }])} />
        <text className="length" x={286} y={out(inner, -40).y + 4}>
          {name('inner')}
        </text>
      </>
    )
  }

  return (
    <>
      <svg className="stair-measures" viewBox={`0 0 ${WIDE} ${PLAN + high}`} role="img" aria-label={t('What the sizes of a stair measure')}>
        <path className="guide" d={`M${BACK} ${TOP}H346M${EDGE} ${FLOOR}H346`} />
        <path className="ground" d={`M${START} ${FLOOR}H${EDGE + 20}`} />
        <polygon className="body" points={points(side)} />
        <text x={START} y={TOP - 7} className="faint">
          {t('Upper floor')}
        </text>
        <text x={EDGE + 8} y={FLOOR + 14} className="faint">
          {t('Lower floor')}
        </text>
        {Array.from({ length: STEPS }, (_, k) => (
          <g key={k}>
            <path className="rise thick" d={`M${riser(k)} ${level(k)}V${level(k + 1)}`} />
            <text className="rise strong" x={riser(k) - 7} y={(level(k) + level(k + 1)) / 2 + 4} textAnchor="end">
              {t('Step {n}', { n: k + 1 })}
            </text>
          </g>
        ))}

        <path className="nosing thick" d={`M${edge(2) - NOSE} ${level(3)}H${edge(2)}`} />
        <path className="nosing" d={`M${edge(2) - NOSE / 2} ${level(3) - 3}L${edge(2) + 12} ${level(3) - 16}`} />
        <text x={edge(2) + 16} y={level(3) - 14} className="nosing">
          {name('nosing')}
        </text>

        {has('tread') && (
          <>
            <path className="guide" d={`M${edge(2)} ${level(3) + 6}V${level(2)}M${edge(1)} ${level(2)}V${level(2) - 16}`} />
            <Measure kind="tread" from={{ x: edge(2), y: level(2) - 11 }} to={{ x: edge(1), y: level(2) - 11 }} />
            <text x={edge(1) + 8} y={level(2) - 7} className="tread">
              {name('tread')}
            </text>
          </>
        )}

        <path className="guide" d={`M${edge(1)} ${level(2)}H${edge(1) + 18}`} />
        <Measure kind="rise" from={{ x: edge(1) + 12, y: level(1) }} to={{ x: edge(1) + 12, y: level(2) }} />
        <text x={edge(1) + 20} y={(level(1) + level(2)) / 2 + 4} className="rise">
          {name('rise')}
        </text>

        <Measure kind="height" from={{ x: 340, y: FLOOR }} to={{ x: 340, y: TOP }} />
        <text x={348} y={(FLOOR + TOP) / 2 + 4}>
          {name('height')}
        </text>

        {plan}
      </svg>
      <p>
        {has('turn')
          ? t('Each thick line is a step, one rise to climb: there are {n} here, the one onto the landing counted, the last up to the upper floor.', { n: STEPS })
          : t('Each thick line is a step, one rise to climb: there are {n} here, the last up to the upper floor.', { n: STEPS })}
      </p>
      <p>{t('Height = number of steps × step height')}</p>
      {name('length') !== 'length' && <p>{t('Length = (number of steps − 1) × tread depth')}</p>}
    </>
  )
}

/** Beside the heading of what is selected, for a stair: what its sizes measure, when the pointer rests on it. */
export function StairMeasuresTip({ kind }: { kind: ParametricKind }) {
  return (
    <Tip beside tip={() => <StairMeasures kind={kind} />}>
      <button type="button" className="icon-button" aria-label={t('What the sizes of a stair measure')}>
        <Info size={13} />
      </button>
    </Tip>
  )
}
