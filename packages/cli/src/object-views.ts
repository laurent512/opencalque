/**
 * Every view of a parametric object on one picture, to look it over before it ships: its plan, its
 * elevations from in front, from the side and from behind, and its solids in 3D, each row at one
 * set of parameters, all views of a row at the same scale. The plan and the elevations are drawn as
 * the app draws them (`toSVG`, elevations through `elevationPrimitives`); the 3D is a plain
 * axonometric of what a viewpoint is given (`massing`), shaded in grey, faces sorted far to near:
 * enough to judge a silhouette and its proportions, not the editor's three.js view.
 *
 *   pnpm objects out.tree                          defaults, then smaller, larger, tall and wide
 *   pnpm objects out.tree --props diameter=1500,height=6000 --props diameter=800,height=900
 *   pnpm objects --all                             every object that ships
 *
 * Writes one PNG per object and prints where; an agent reads them as pictures (`.claude/skills/objects`).
 * A tool for whoever draws objects: nothing of it ships.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyOps, boundsOf, buildScene, createDocument, elevationPrimitives, massing, toSVG, type Bounds, type Document, type NodeOf, type Op, type ParametricKind, type Solid, type Vec2 } from '@opencalque/core'
import { standardRegistry } from '@opencalque/warehouse'
import { renderPng } from './render'

const registry = standardRegistry()
const args = process.argv.slice(2)
const out = valueOf('--out') ?? join(tmpdir(), 'opencalque-objects')
const given = args.flatMap((arg, i) => (args[i - 1] === '--props' ? [arg] : []))
const kinds = args.includes('--all') ? [...registry.parametric.keys()] : args.filter((arg, i) => !arg.startsWith('--') && !['--props', '--out'].includes(args[i - 1]))

function valueOf(flag: string): string | undefined {
  const i = args.indexOf(flag)
  return i >= 0 ? args[i + 1] : undefined
}

if (kinds.length === 0) {
  console.error('pnpm objects <kind>… [--props key=value,…]… [--out folder] | --all\nKinds: ' + [...registry.parametric.keys()].join(' '))
  process.exit(1)
}

/** Gap round and between views, in mm of the drawing at the row's own size. */
const gapOf = (size: number) => Math.max(150, size * 0.15)

/** The sets of parameters a row each: those given, else the defaults and the same lengths smaller, larger, and stretched one way then the other. */
function rows(kind: ParametricKind): { name: string; props: Record<string, unknown> }[] {
  const defaults = Object.fromEntries(kind.params.map((p) => [p.key, p.default]))
  if (given.length > 0)
    return given.map((list) => {
      const props = { ...defaults }
      for (const pair of list.split(',')) {
        const [key, value] = pair.split('=')
        props[key] = value === 'true' ? true : value === 'false' ? false : Number.isFinite(Number(value)) ? Number(value) : value
      }
      return { name: list, props }
    })
  const lengths = kind.params.filter((p) => p.unit === 'length' && typeof p.default === 'number').map((p) => p.key)
  const scaled = (by: (key: string, i: number) => number) => ({ ...defaults, ...Object.fromEntries(lengths.map((key, i) => [key, Math.round((defaults[key] as number) * by(key, i))])) })
  const said = (props: Record<string, unknown>) => lengths.map((key) => `${key}=${props[key]}`).join(', ')
  const list = [{ name: 'defaults', props: defaults }]
  if (lengths.length === 0) return list
  list.push({ name: 'smaller', props: scaled(() => 0.4) }, { name: 'larger', props: scaled(() => 2) })
  if (lengths.length > 1) list.push({ name: 'first long, the rest short', props: scaled((_, i) => (i === 0 ? 2 : 0.4)) }, { name: 'first short, the rest long', props: scaled((_, i) => (i === 0 ? 0.4 : 2)) })
  return list.map((row) => ({ ...row, name: `${row.name}: ${said(row.props)}` }))
}

/** The object alone at the origin, and elevations looking at it from in front (its +Y), from its +X end, and from behind. */
function scene(kind: ParametricKind, props: Record<string, unknown>): { doc: Document; plan: Bounds } {
  const placed = applyOps(createDocument('Object'), [{ op: 'add_node', node: { type: 'parametric', id: 'o', parent: 'page_1', kind: kind.kind, props, x: 0, y: 0 } as never }])
  const plan = boundsOf(buildScene(placed, 'page_1', registry).find((item) => item.id === 'o')?.prims ?? []) ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 }
  const m = gapOf(Math.max(plan.maxX - plan.minX, plan.maxY - plan.minY))
  const deep = (from: number, to: number) => to - from + 2 * m
  // A view looks to the left of its line, a to b: these see the object's front, its +X end and its back.
  const views = [
    { id: 'front', a: { x: plan.minX - m, y: plan.maxY + m }, b: { x: plan.maxX + m, y: plan.maxY + m }, depth: deep(plan.minY, plan.maxY) },
    { id: 'side', a: { x: plan.maxX + m, y: plan.maxY + m }, b: { x: plan.maxX + m, y: plan.minY - m }, depth: deep(plan.minX, plan.maxX) },
    { id: 'back', a: { x: plan.maxX + m, y: plan.minY - m }, b: { x: plan.minX - m, y: plan.minY - m }, depth: deep(plan.minY, plan.maxY) },
  ]
  const doc = applyOps(
    placed,
    views.map((view, i): Op => ({ op: 'add_node', node: { type: 'elevation', parent: 'page_1', ...view, name: view.id, x: 0, y: 100000 * (i + 1) } as never })),
  )
  return { doc, plan }
}

// ---------------------------------------------------------------------------- 3D

/** From in front, a little from the left, and from above: the way an object is shown in a catalogue. */
const TURN = (30 * Math.PI) / 180
const TILT = (25 * Math.PI) / 180
type V3 = [number, number, number]
const toEye: V3 = [-Math.sin(TURN) * Math.cos(TILT), Math.cos(TURN) * Math.cos(TILT), Math.sin(TILT)]
const right: V3 = [Math.cos(TURN), Math.sin(TURN), 0]
const up: V3 = [Math.sin(TURN) * Math.sin(TILT), -Math.cos(TURN) * Math.sin(TILT), Math.cos(TILT)]
const LIGHT: V3 = norm3([-0.5, 0.6, 0.8])
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
function norm3(v: V3): V3 {
  const l = Math.hypot(...v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
/** A point of the plan at a height, on the picture: X across, Y down. */
const project = (p: V3): Vec2 => ({ x: dot(p, right), y: -dot(p, up) })

/** A face of a slab: its outline, the holes cut through it (a basin in its counter), and whether it faces into one of them. */
interface Face {
  points: V3[]
  holes?: V3[][]
  /** The middle of the hole it is a wall of: it faces towards it. */
  into?: V3
  finish?: string
}

/** The faces of a slab: its bottom, its top, a quad up each side, and up each side of each hole through it. */
function faces(solid: Solid): Face[] {
  const holes = (solid.holes ?? []).filter((hole) => hole.length >= 3)
  const ring = (points: Vec2[], z: number) => points.map((p): V3 => [p.x, p.y, z])
  const low = ring(solid.outline, solid.bottom)
  const high = ring(holes.length === 0 && solid.upper ? solid.upper : solid.outline, solid.top)
  const walls = (a: V3[], b: V3[]) => a.map((p, i) => [p, a[(i + 1) % a.length], b[(i + 1) % b.length], b[i]])
  const finish = solid.role === 'glass' ? 'glass' : solid.finish
  const inner = holes.flatMap((hole) => {
    const into = hole.reduce<V3>((s, p) => [s[0] + p.x / hole.length, s[1] + p.y / hole.length, (solid.bottom + solid.top) / 2], [0, 0, 0])
    return walls(ring(hole, solid.bottom), ring(hole, solid.top)).map((points) => ({ points, into, finish }))
  })
  return [
    { points: low, holes: holes.map((hole) => ring(hole, solid.bottom)), finish },
    { points: high, holes: holes.map((hole) => ring(hole, solid.top)), finish },
    ...walls(low, high).map((points) => ({ points, finish })),
    ...inner,
  ]
}

/** Newell's normal, turned to point away from the middle of its slab. */
function normal(points: V3[], centre: V3): V3 {
  const n: V3 = [0, 0, 0]
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]
    n[0] += (p[1] - q[1]) * (p[2] + q[2])
    n[1] += (p[2] - q[2]) * (p[0] + q[0])
    n[2] += (p[0] - q[0]) * (p[1] + q[1])
  })
  const mid = points.reduce<V3>((s, p) => [s[0] + p[0] / points.length, s[1] + p[1] / points.length, s[2] + p[2] / points.length], [0, 0, 0])
  const outward = dot(n, [mid[0] - centre[0], mid[1] - centre[1], mid[2] - centre[2]]) < 0 ? ([-n[0], -n[1], -n[2]] as V3) : n
  return norm3(outward)
}

function grey(level: number, finish?: string): string {
  const v = Math.round(255 * Math.min(1, Math.max(0, level)))
  if (finish === 'dark') return `rgb(${v * 0.3},${v * 0.3},${v * 0.33})`
  if (finish === 'metal') return `rgb(${v * 0.85},${v * 0.9},${v})`
  return `rgb(${v},${v},${v})`
}

/** The object's solids drawn from above and in front, as an SVG in millimetres; null when it has none. */
function axonometric(doc: Document): { svg: string; box: Bounds } | null {
  const solids = massing(doc, 'page_1', registry).filter((solid) => solid.node === 'o')
  const drawn = solids.flatMap((solid) => {
    const all = [...solid.outline.map((p) => [p.x, p.y, solid.bottom]), ...(solid.upper ?? solid.outline).map((p) => [p.x, p.y, solid.top])] as V3[]
    const centre = all.reduce<V3>((s, p) => [s[0] + p[0] / all.length, s[1] + p[1] / all.length, s[2] + p[2] / all.length], [0, 0, 0])
    const far = Math.min(...all.map((p) => dot(p, toEye)))
    return faces(solid).flatMap(({ points, holes, into, finish }) => {
      // A wall of a hole faces into it, away from the slab round it.
      const away = normal(points, into ?? centre)
      const n: V3 = into ? [-away[0], -away[1], -away[2]] : away
      if (finish !== 'glass' && dot(n, toEye) <= 1e-6) return []
      // A wall of a hole is inside its slab, behind all of its outside: drawn before it.
      const depth = into ? far : points.reduce((s, p) => s + dot(p, toEye), 0) / points.length
      const shade = 0.45 + 0.5 * Math.max(0, dot(n, LIGHT))
      return [{ depth, points: points.map(project), holes: (holes ?? []).map((hole) => hole.map(project)), fill: finish === 'glass' ? 'rgba(170,200,230,0.35)' : grey(shade, finish) }]
    })
  })
  if (drawn.length === 0) return null
  drawn.sort((a, b) => a.depth - b.depth)
  const box = boundsOf(drawn.map((face) => ({ kind: 'path', points: face.points, closed: true }) as never))!
  const d = (ring: Vec2[]) => `M${ring.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}Z`
  const paths = drawn.map((face) => `<path d="${[face.points, ...face.holes].map(d).join('')}" fill-rule="evenodd" fill="${face.fill}" stroke="${face.fill}" stroke-width="1" stroke-linejoin="round"/>`)
  return { svg: paths.join(''), box }
}

// ---------------------------------------------------------------------------- the picture

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
/** An SVG made by `toSVG` placed at (x, y), its viewBox kept at its scale. */
function nested(svg: string, x: number, y: number): { svg: string; width: number; height: number } {
  const [minX, minY, width, height] = /viewBox="([^"]+)"/.exec(svg)![1].split(' ').map(Number)
  // An elevation clips what it draws at its ends, and resvg panics, ending the process, on a clip
  // round a level line (a box of no height). Each view here takes in the whole object: no clip is needed.
  const inner = svg
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/ clip-path="[^"]*"/g, '')
  return { svg: `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}" overflow="hidden">${inner}</svg>`, width, height }
}

/** One row: the views of the object at one set of parameters, side by side, captioned, as a PNG. */
function row(kind: ParametricKind, name: string, props: Record<string, unknown>): Buffer {
  const { doc, plan } = scene(kind, props)
  const size = Math.max(plan.maxX - plan.minX, plan.maxY - plan.minY, kind.height?.(registry.resolveProps(kind, props)) ?? 0)
  const gap = gapOf(size)
  const text = size / 14
  const cells: { label: string; svg: string; width: number; height: number }[] = []
  const add = (label: string, svg: string | null) => {
    if (!svg) return cells.push({ label: `${label}: none`, svg: '', width: size * 0.6, height: size * 0.3 })
    const placed = nested(svg, 0, 0)
    cells.push({ label, ...placed })
  }
  add('plan', toSVG(doc, 'page_1', registry, { only: ['o'] }))
  // What goes against a wall is never seen from behind.
  for (const view of kind.mount ? ['front', 'side'] : ['front', 'side', 'back']) {
    // Framed on its drawing alone: the view's marker on the plan is part of the same item.
    const box = boundsOf(elevationPrimitives(doc.nodes[view] as NodeOf<'elevation'>, doc, registry))
    const m = gap / 3
    const area = box && { minX: box.minX - m, minY: box.minY - m, maxX: box.maxX + m, maxY: box.maxY + m }
    add(view, area ? toSVG(doc, 'page_1', registry, { only: [view], area }) : null)
  }
  const solid = axonometric(doc)
  if (solid) {
    const m = gap / 3
    const { minX, minY, maxX, maxY } = solid.box
    add('3D', `<svg viewBox="${minX - m} ${minY - m} ${maxX - minX + 2 * m} ${maxY - minY + 2 * m}">${solid.svg}</svg>`)
  } else add('3D', null)
  let x = 0
  const tall = Math.max(...cells.map((cell) => cell.height))
  const body = cells.map((cell) => {
    const placed = cell.svg ? nested(cell.svg, x, text * 1.6).svg : ''
    const caption = `<text x="${x}" y="${text * 1.1}" font-size="${text}" fill="#333">${escape(cell.label)}</text>`
    x += cell.width + gap
    return caption + placed
  })
  const width = x - gap
  const height = tall + text * 4
  const title = `<text x="0" y="${height - text * 0.6}" font-size="${text * 0.9}" fill="#777">${escape(`${kind.kind} · ${name}`)}</text>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-gap / 2} 0 ${width + gap} ${height}" font-family="sans-serif">${body.join('')}${title}</svg>`
  return renderPng(svg, 1600).png
}

mkdirSync(out, { recursive: true })
for (const id of kinds) {
  const kind = registry.parametric.get(id)
  if (!kind) {
    console.error(`No object "${id}". Kinds: ${[...registry.parametric.keys()].join(' ')}`)
    process.exitCode = 1
    continue
  }
  rows(kind).forEach((each, i) => {
    const file = join(out, `${id}${i === 0 && given.length === 0 ? '' : `-${i + 1}`}.png`)
    writeFileSync(file, row(kind, each.name, each.props))
    console.log(file)
  })
}
