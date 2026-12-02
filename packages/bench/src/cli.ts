import { readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readDocument, type Document } from '@opencalque/core'
import { standardRegistry } from '@opencalque/warehouse'
import { drag, scenariosOf } from './gestures'
import { syntheticPlan } from './plan'

/*
 * pnpm bench [drawing.opencalque…] [--steps N] [--json]
 *
 * Replays gestures on plans made for it and on drawings given, or kept in packages/bench/drawings
 * (which git leaves out: a drawing someone sent stays on the computer it was sent to), and prints
 * the time of a step and the work done in it. Measure before a change and after (docs/INCREMENTAL.md).
 */

const args = process.argv.slice(2)
const option = (name: string) => {
  const at = args.indexOf(name)
  return at >= 0 ? args.splice(at, 2)[1] : undefined
}
const steps = Number(option('--steps') ?? 10)
const json = args.includes('--json')
const files = args.filter((arg) => !arg.startsWith('--'))
const kept = join(dirname(fileURLToPath(import.meta.url)), '..', 'drawings')
try {
  for (const name of readdirSync(kept)) if (/\.(opencalque|opencad)$/.test(name)) files.push(join(kept, name))
} catch {
  // No drawings kept: the plans made for it only.
}

const registry = standardRegistry()
const drawings: [string, Document][] = [
  ['12 flats', syntheticPlan({ flats: 12 })],
  ['12 flats and a sun', syntheticPlan({ flats: 12, sun: true })],
  ['100 flats', syntheticPlan({ flats: 100 })],
  ...files.map((file): [string, Document] => [basename(file), readDocument(JSON.parse(readFileSync(file, 'utf8'))).doc]),
]

const results: Record<string, Record<string, ReturnType<typeof drag>>> = {}
for (const [name, doc] of drawings) {
  results[name] = {}
  const nodes = Object.keys(doc.nodes).length
  if (!json) console.log(`\n${name} (${nodes} objects)`)
  for (const scenario of scenariosOf(doc, registry)) {
    const measured = drag(doc, scenario.nodes, registry, steps)
    results[name][scenario.name] = measured
    if (json) continue
    const spent = measured.spans
      .slice(0, 3)
      .map(([span, ms]) => `${span} ${ms.toFixed(1)}`)
      .join(', ')
    const released = `${measured.release.toFixed(0).padStart(5)} ms${measured.releaseShades > 0 ? ', shade' : '       '}`
    console.log(`  ${scenario.name.padEnd(18)} ${measured.ms.toFixed(1).padStart(7)} ms a step  ${String(Math.round(measured.itemsDrawn * 10) / 10).padStart(6)} items drawn  ${String(measured.shades).padStart(3)} shades   release ${released}   ${spent}`)
  }
}
if (json) console.log(JSON.stringify(results, null, 2))
