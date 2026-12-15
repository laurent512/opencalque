import { parseColor } from './colors'
import { boundsTouch, type Bounds } from './geometry'
import { buildScene, paintOrder, printedScene, sceneBounds, type PaintStep } from './scene'
import type { Registry } from './registry'
import type { Document, NodeOf } from './schema'
import { pictureRows, primitiveBounds, PRINT_MM_PER_PIXEL, type Primitive } from './primitives'
import { rootOf } from './document'
import { sheetPrimitives } from './pdf'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const num = (n: number) => String(Math.round(n * 1000) / 1000)

/** A colour attribute, with its opacity written apart when it has one: not every SVG reader knows colours of eight hex digits. */
function colour(name: 'fill' | 'stroke', value: string): string {
  const parsed = parseColor(value)
  if (!parsed || parsed.a >= 1) return ` ${name}="${esc(value)}"`
  const hex = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0')
  return ` ${name}="#${hex(parsed.r)}${hex(parsed.g)}${hex(parsed.b)}" ${name}-opacity="${num(parsed.a)}"`
}

/**
 * A step drawn as SVG. Without `scale`, its lines are as wide on screen at any zoom (`non-scaling-stroke`,
 * in pixels); at a `scale`, as wide as they print at it, in the drawing's millimetres, as the PDF has them.
 */
function stepToSvg({ prim, stroke, fill, widthScale, widthExtra, seam }: PaintStep, scale?: number): string {
  if (prim.kind === 'text') {
    const turn = prim.rotation ? ` transform="rotate(${num(prim.rotation)} ${num(prim.x)} ${num(prim.y)})"` : ''
    const anchor = (prim.align === 'center' ? ' text-anchor="middle"' : prim.align === 'right' ? ' text-anchor="end"' : '') + (prim.font ? ` font-family="${esc(prim.font)}"` : '') + (prim.bold ? ' font-weight="bold"' : '')
    // Runs set apart are pieces of the line in a row, which SVG lays out one after the other as it would plain words.
    const words = prim.runs
      ? prim.runs
          .map((run) => {
            const lines = [run.underline ? 'underline' : '', run.strike ? 'line-through' : ''].filter(Boolean).join(' ')
            const set =
              (run.scale !== undefined ? ` font-size="${num(prim.size * run.scale)}"` : '') +
              (run.bold !== undefined ? ` font-weight="${run.bold ? 'bold' : 'normal'}"` : '') +
              (run.italic ? ' font-style="italic"' : '') +
              (lines ? ` text-decoration="${lines}"` : '') +
              (run.color !== undefined ? colour('fill', run.color) : '')
            return set ? `<tspan${set}>${esc(run.text)}</tspan>` : esc(run.text)
          })
          .join('')
      : esc(prim.text)
    return `<text x="${num(prim.x)}" y="${num(prim.y)}" font-size="${num(prim.size)}"${colour('fill', prim.stroke ?? 'black')}${anchor}${turn}${prim.runs ? ' xml:space="preserve"' : ''}>${words}</text>`
  }
  if (prim.kind === 'image') {
    const turn = prim.rotation ? ` transform="rotate(${num(prim.rotation)} ${num(prim.x)} ${num(prim.y)})"` : ''
    const opacity = prim.opacity === undefined ? '' : ` opacity="${num(prim.opacity)}"`
    return `<image x="${num(prim.x)}" y="${num(prim.y)}" width="${num(prim.width)}" height="${num(prim.height)}" preserveAspectRatio="none" href="${esc(prim.href)}"${opacity}${turn}/>`
  }
  const filled = fill && prim.fill && prim.fill !== 'none'
  const width = (pixels: number) => num(scale ? pixels * PRINT_MM_PER_PIXEL * scale : pixels)
  const fixed = scale ? '' : ' vector-effect="non-scaling-stroke"'
  const paint =
    (filled ? colour('fill', prim.fill!) : ' fill="none"') +
    (stroke && prim.stroke !== 'none'
      ? `${colour('stroke', prim.stroke ?? 'black')} stroke-width="${width((prim.strokeWidth ?? 1) * widthScale + widthExtra)}"` +
        (prim.dash ? ` stroke-dasharray="${scale ? prim.dash.map((d) => width(d * 1.5)).join(' ') : prim.dash.join(' ')}"` : '') +
        (widthExtra > 0 ? ' stroke-linejoin="round"' : '') +
        fixed
      : filled && seam > 0
        ? `${colour('stroke', prim.fill!)} stroke-width="${width(seam)}"${fixed}`
        : '')
  if (prim.kind === 'ellipse') {
    const turn = prim.rotation ? ` transform="rotate(${num(prim.rotation)} ${num(prim.cx)} ${num(prim.cy)})"` : ''
    return `<ellipse cx="${num(prim.cx)}" cy="${num(prim.cy)}" rx="${num(prim.rx)}" ry="${num(prim.ry)}"${paint}${turn}/>`
  }
  const d = prim.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${num(p.x)} ${num(p.y)}`).join(' ') + (prim.closed ? ' Z' : '')
  return `<path d="${d}"${paint}/>`
}

/** The part of the drawing an SVG made by `toSVG` shows, in millimetres. */
export function svgBox(svg: string): Bounds {
  const [x, y, width, height] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? '0 0 1 1').split(' ').map(Number)
  return { minX: x, minY: y, maxX: x + width, maxY: y + height }
}

/** What a page SVG states its size at: 1:1 would make a plan metres wide, so the scale of the page's sheets (the one most of them have), else 1:100. */
export function svgScale(doc: Document, pageId: string): number {
  const counts = new Map<number, number>()
  for (const node of Object.values(doc.nodes)) if (node.type === 'paper' && rootOf(doc, node.parent)?.id === pageId) counts.set(node.scale ?? 100, (counts.get(node.scale ?? 100) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 100
}

/**
 * Renders a page or component to a standalone SVG, in millimetres: all of it with a margin, or just
 * `area`. Given a `scale`, it states its size on paper at that scale (`width`, `height` in mm), so
 * that a layout program opens it so, and its lines are as wide as they print.
 */
export function toSVG(doc: Document, containerId: string, registry: Registry, options: { area?: Bounds; marks?: boolean; only?: string[]; scale?: number } = {}): string {
  // Only what is given, when it is (what is selected), framed alone.
  const all = buildScene(doc, containerId, registry)
  const scene = printedScene(options.only ? all.filter((item) => options.only!.includes(item.id)) : all, options.marks)
  const b = options.area ?? sceneBounds(scene) ?? { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }
  const margin = options.area ? 0 : Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.05 + 1
  const box = [b.minX - margin, b.minY - margin, b.maxX - b.minX + 2 * margin, b.maxY - b.minY + 2 * margin]
  return svgOf(scene.flatMap((item) => item.prims), box, options.scale)
}

/**
 * A sheet as a picture, at its true size: what its paper holds, as its PDF page draws it, `width`
 * and `height` those of the paper in mm and its lines as wide as they print; what lies over its
 * edge cut there.
 */
export function sheetSVG(doc: Document, paperId: string, registry: Registry, options: { marks?: boolean } = {}): string {
  const paper = doc.nodes[paperId] as NodeOf<'paper'>
  const box = [paper.x, paper.y, paper.width, paper.height]
  const sheet = { minX: paper.x, minY: paper.y, maxX: paper.x + paper.width, maxY: paper.y + paper.height }
  // Only what reaches the sheet: the page may hold many others.
  const prims = sheetPrimitives(doc, paper, registry, options.marks).filter((prim) => {
    const bounds = primitiveBounds(prim)
    return bounds === null || boundsTouch(bounds, sheet)
  })
  return svgOf(prims, box, paper.scale ?? 100, true)
}

/** An SVG of these primitives in this box (x, y, width, height, in the drawing's millimetres), on white; at a scale, of a size on paper. */
function svgOf(prims: Primitive[], box: number[], scale?: number, cut = false): string {
  // Clip outlines become clip paths, each defined once; a primitive inside several is nested in them all.
  const clips = new Map<string, string>()
  const clipped = (step: PaintStep, shown?: string): string => {
    let drawn = shown ?? stepToSvg(step, scale)
    for (const outline of step.prim.clip ?? []) {
      const points = outline.map((p) => `${num(p.x)},${num(p.y)}`).join(' ')
      if (!clips.has(points)) clips.set(points, `clip${clips.size + 1}`)
      drawn = `<g clip-path="url(#${clips.get(points)})">${drawn}</g>`
    }
    return drawn
  }
  // A picture laid as a pattern: the picture defined once, a pattern for each way it is laid, of
  // as many rows as make it start again, and the shape filled with that pattern.
  const images = new Map<string, string>()
  const patterns = new Map<string, string>()
  const laid = (step: PaintStep): string | null => {
    const { prim } = step
    const picture = prim.kind === 'path' ? prim.picture : undefined
    if (!picture || prim.kind !== 'path') return null
    if (!images.has(picture.href)) images.set(picture.href, `picture${images.size + 1}`)
    const image = images.get(picture.href)!
    const rows = pictureRows(picture.offset)
    const tile = [
      `<pattern id="@" patternUnits="userSpaceOnUse" width="${num(picture.width)}" height="${num(picture.height * rows)}" patternTransform="translate(${num(picture.origin.x)} ${num(picture.origin.y)})${picture.angle ? ` rotate(${num(picture.angle)})` : ''}">`,
      ...Array.from({ length: rows }, (_, row) => {
        const along = (row * picture.offset - Math.floor(row * picture.offset)) * picture.width
        const at = (x: number) => `<use href="#${image}" transform="translate(${num(x)} ${num(row * picture.height)}) scale(${num(picture.width)} ${num(picture.height)})"/>`
        return along > 0 ? at(along) + at(along - picture.width) : at(0)
      }),
      '</pattern>',
    ].join('')
    if (!patterns.has(tile)) patterns.set(tile, `laid${patterns.size + 1}`)
    const d = prim.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${num(p.x)} ${num(p.y)}`).join(' ') + ' Z'
    const opacity = picture.opacity !== undefined && picture.opacity < 1 ? ` opacity="${num(picture.opacity)}"` : ''
    return `<path d="${d}" fill="url(#${patterns.get(tile)})"${opacity}/>`
  }
  const body = paintOrder(prims).map((step) => {
    const picture = laid(step)
    return picture === null ? clipped(step) : clipped({ ...step, prim: { ...step.prim, picture: undefined } }, picture)
  })
  const pictureDefs = [
    ...[...images].map(([href, id]) => `<image id="${id}" width="1" height="1" preserveAspectRatio="none" href="${esc(href)}"/>`),
    ...[...patterns].map(([tile, id]) => tile.replace('id="@"', `id="${id}"`)),
  ]
  const clipDefs = [...clips].map(([points, id]) => `<clipPath id="${id}"><polygon points="${points}"/></clipPath>`)
  const rect = `x="${num(box[0])}" y="${num(box[1])}" width="${num(box[2])}" height="${num(box[3])}"`
  // A sheet is cut at its edge: a layout program shows what lies off the page otherwise.
  if (cut) clipDefs.push(`<clipPath id="sheet"><rect ${rect}/></clipPath>`)
  const defs = clipDefs.length + pictureDefs.length > 0 ? [`<defs>${[...clipDefs, ...pictureDefs].join('')}</defs>`] : []
  return [
    `<svg xmlns="http://www.w3.org/2000/svg"${scale ? ` width="${num(box[2] / scale)}mm" height="${num(box[3] / scale)}mm"` : ''} viewBox="${box.map(num).join(' ')}" font-family="sans-serif">`,
    ...defs,
    `<rect ${rect} fill="white"/>`,
    ...(cut ? ['<g clip-path="url(#sheet)">', ...body, '</g>'] : body),
    '</svg>',
    '',
  ].join('\n')
}
