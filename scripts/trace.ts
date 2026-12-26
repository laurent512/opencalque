/*
 * `pnpm trace`: sums up the Assistant's log (apps/web/src/ai/trace.ts), which the desktop app
 * writes in a development build, request by request: who was asked, how long each speaker's model
 * took and how many tokens, the tools called and those that failed, the experts consulted, the cards
 * made and what became of them, and what looks worth a look (a tool refused, a slow step, a card the
 * drawing refused). `--last N` requests (3), `--raw` the lines as they are, `--file` another log.
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

interface Line {
  at: string
  turn?: string
  ms?: number
  event: string
  [detail: string]: unknown
}

const args = process.argv.slice(2)
const option = (name: string) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}

/** Where Electron keeps the logs of the app (`app.getPath('logs')`). */
function logFile(): string {
  const given = option('--file')
  if (given) return given
  if (process.platform === 'win32') return join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'OpenCalque', 'logs', 'assistant.log')
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Logs', 'OpenCalque', 'assistant.log')
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'OpenCalque', 'logs', 'assistant.log')
}

const file = logFile()
if (!existsSync(file)) {
  console.error(`No log at ${file}: it is written by the desktop app in development (pnpm dev), once the Assistant has been asked something.`)
  process.exit(1)
}
const lines: Line[] = readFileSync(file, 'utf8')
  .split('\n')
  .flatMap((text) => {
    try {
      return text.trim() ? [JSON.parse(text) as Line] : []
    } catch {
      return []
    }
  })

const last = Math.max(1, Number(option('--last') ?? 3) || 3)
const turns = [...new Set(lines.flatMap((line) => (line.turn ? [line.turn] : [])))].slice(-last)

if (args.includes('--raw')) {
  for (const line of lines.filter((l) => l.turn && turns.includes(l.turn))) console.log(JSON.stringify(line))
  process.exit(0)
}

const seconds = (ms: unknown) => `${(Number(ms ?? 0) / 1000).toFixed(1)} s`
const thousands = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : String(n))
/** Steps of a model above this are worth a look. */
const SLOW = 20_000

for (const id of turns) {
  const of = lines.filter((line) => line.turn === id)
  const start = of.find((line) => line.event === 'request')
  const end = of.find((line) => line.event === 'request done')
  const warnings: string[] = []
  console.log(`\n━━ ${start?.at ?? id} — to ${start?.to ?? '?'} (${start?.provider ?? '?'}${start?.model ? ` ${start.model}` : ''}, ${start?.apply ?? '?'}${start?.team ? ', team' : ''})`)
  if (start?.words) console.log(`   “${start.words}”`)
  console.log(`   ${end ? `took ${seconds(end.ms)}` : 'not finished (or stopped before its end)'}${end?.error ? ` — ended with: ${end.error}` : ''}`)

  // By speaker: model steps, their time, tokens, tools.
  const speakers = [...new Set(of.flatMap((line) => (typeof line.speaker === 'string' ? [line.speaker] : [])))]
  for (const speaker of speakers) {
    const steps = of.filter((line) => line.speaker === speaker && line.event === 'model step')
    const failed = of.filter((line) => line.speaker === speaker && line.event === 'model step failed')
    const model = steps.reduce((sum, step) => sum + Number(step.took ?? 0), 0)
    const usage = steps.reduce(
      (sum, step) => {
        const u = (step.usage ?? {}) as Record<string, number>
        return { input: sum.input + (u.input ?? 0), output: sum.output + (u.output ?? 0), cacheRead: sum.cacheRead + (u.cacheRead ?? 0) }
      },
      { input: 0, output: 0, cacheRead: 0 },
    )
    const tools = new Map<string, { calls: number; errors: number }>()
    for (const step of steps) for (const call of (step.calls ?? []) as { tool: string }[]) tools.set(call.tool, { calls: (tools.get(call.tool)?.calls ?? 0) + 1, errors: tools.get(call.tool)?.errors ?? 0 })
    for (const sent of of.filter((line) => line.speaker === speaker && line.event === 'tool results'))
      for (const result of (sent.results ?? []) as { tool: string; error?: string }[]) {
        if (!result.error) continue
        const was = tools.get(result.tool) ?? { calls: 0, errors: 0 }
        tools.set(result.tool, { ...was, errors: was.errors + 1 })
        warnings.push(`${speaker}: ${result.tool} refused — ${result.error}`)
      }
    console.log(`   ${speaker}: ${steps.length} step${steps.length === 1 ? '' : 's'}, model ${seconds(model)}, tokens in ${thousands(usage.input)} (cache ${thousands(usage.cacheRead)}) out ${thousands(usage.output)}`)
    if (tools.size > 0) console.log(`      tools: ${[...tools].map(([name, n]) => `${name} ×${n.calls}${n.errors ? ` (${n.errors} refused)` : ''}`).join(', ')}`)
    for (const step of steps) if (Number(step.took) > SLOW) warnings.push(`${speaker}: a step of ${seconds(step.took)} (stopped on ${step.stop}${(step.calls as unknown[])?.length ? `, calling ${(step.calls as { tool: string }[]).map((c) => c.tool).join(', ')}` : ''})`)
    for (const step of failed) warnings.push(`${speaker}: the model failed after ${seconds(step.took)} — ${step.error}`)
  }

  // The experts brought in, and how long each took.
  for (const consult of of.filter((line) => line.event === 'consult')) {
    const done = of.find((line) => line.event === 'consult done' && line.id === consult.id)
    console.log(`   consulted ${consult.expert}${done ? ` for ${seconds(Number(done.ms) - Number(consult.ms))}` : ', never answered'}: “${consult.question}”`)
  }
  for (const need of of.filter((line) => line.event === 'need')) {
    const passed = of.some((line) => line.event === 'consult' && line.expert === need.to && Number(line.ms) > Number(need.ms))
    console.log(`   need ${need.from} → ${need.to}: “${need.what}”${passed ? '' : ' — not passed on in this request'}`)
    if (!passed) warnings.push(`the need of ${need.from} for ${need.to} was not passed on`)
  }

  // The cards, and what the person did with them.
  for (const card of of.filter((line) => line.event === 'card')) {
    const problems = (card.problems as string[]) ?? []
    console.log(`   card ${card.id} by ${card.speaker}: “${card.title}” +${card.added} ~${card.changed} −${card.removed} (${card.ops} ops) → ${card.status}${problems.length ? `, problems: ${problems.join(', ')}` : ''}`)
    if (card.reason) warnings.push(`card “${card.title}” refused by the drawing: ${card.reason}`)
  }
  for (const line of of.filter((l) => l.event === 'card refused')) warnings.push(`card ${line.card} refused: ${line.reason}`)
  for (const line of of.filter((l) => l.event === 'activity error')) warnings.push(`${line.speaker}: ${line.words}`)
  const tokens = end?.tokens as Record<string, { input: number; output: number; cacheRead?: number; steps: number }> | undefined
  if (tokens) {
    const total = Object.values(tokens).reduce((sum, t) => ({ input: sum.input + t.input, output: sum.output + t.output, cacheRead: sum.cacheRead + (t.cacheRead ?? 0) }), { input: 0, output: 0, cacheRead: 0 })
    console.log(`   tokens of the request: in ${thousands(total.input)} (cache ${thousands(total.cacheRead)}) out ${thousands(total.output)}`)
  }
  if (warnings.length > 0) {
    console.log('   worth a look:')
    for (const warning of warnings) console.log(`    ⚠ ${warning}`)
  }
}

// What the person did after the requests: undone, declined.
const after = lines.filter((line) => !line.turn && ['undone together', 'declined', 'one undo step'].includes(line.event)).slice(-10)
if (after.length > 0) {
  console.log('\n━━ Since, by the person')
  for (const line of after) console.log(`   ${line.at} ${line.event}${line.cards ? ` ${(line.cards as string[]).join(', ')}` : line.card ? ` ${line.card}` : ''}`)
}
console.log(`\n${file}`)
