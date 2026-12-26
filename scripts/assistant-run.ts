/*
 * `pnpm assistant:run "<request>"`: one request to the Assistant through the Claude CLI, in the
 * desktop app started off the screen (OPENCALQUE_BACKGROUND) on a profile of its own, the editor
 * served by a dev server so that its log is on (`ai/trace.ts`). Waits for the request to end, then
 * keeps in a folder the log (summed up by `pnpm trace --file`), the conversation, the drawing and
 * screenshots. For an agent to watch the whole loop on a real model without the owner: the CLI
 * answers on the owner's own account, so run it only when asked. Needs `pnpm build` (the desktop's
 * main process) and a dev server (`pnpm dev:web`, `--url`, 6900 by default).
 *   --alone          without the experts      --approve   Ask for approval rather than Full access
 *   --model <id>     the CLI's model          --minutes   how long to wait (10)
 *   --language <xx>  the app's language (fr)
 * What the panel shows is written to `panel.txt` each time it changes, as the person sees it, line
 * by line (• a step, # what its tools did, > thinking, status: how long it worked), with screenshots of
 * the turn (`panel-NN.png`): to see in what order things appear while it works.
 */
import { _electron as electron } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: 'string', default: 'http://localhost:6900/' },
    alone: { type: 'boolean', default: false },
    approve: { type: 'boolean', default: false },
    model: { type: 'string', default: '' },
    minutes: { type: 'string', default: '10' },
    language: { type: 'string', default: 'fr' },
  },
})
const request = positionals.join(' ').trim()
if (!request) {
  console.error('Say what to ask: pnpm assistant:run "Dessine un studio de 30 m²"')
  process.exit(1)
}
const APP = resolve('apps/desktop')
if (!existsSync(join(APP, 'out/main/index.js'))) {
  console.error('Build the desktop app first (pnpm build).')
  process.exit(1)
}

const scratch = mkdtempSync(join(tmpdir(), 'opencalque-run-'))
const out = join(scratch, 'out')
mkdirSync(out)
const env = { ...process.env, OPENCALQUE_BACKGROUND: '1', ELECTRON_RENDERER_URL: values.url! } as Record<string, string>
delete env.ELECTRON_RUN_AS_NODE

/** What the last turn of the panel shows, line by line: a string, as tsx would wrap a function in helpers the page does not have. */
const PANEL = String.raw`(() => {
  const turn = [...document.querySelectorAll('[data-panel="assistant"] .assistant-turn')].at(-1)
  if (!turn) return ''
  const line = (el) => {
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 90)
    const c = el.classList
    if (c.contains('voice-bubble') || c.contains('expert-answer') || c.contains('discussion-log')) return ['[' + c[0] + ']', ...[...el.children].flatMap(line).map((l) => '  ' + l)]
    if (c.contains('assistant-step')) return ['• ' + text]
    if (c.contains('thinking')) return ['> ' + text]
    if (c.contains('activity')) return ['· ' + text]
    if (c.contains('timeline-row')) return ['# ' + text]
    if (c.contains('turn-status')) return ['status: ' + text]
    if (c.contains('assistant')) return ['  ' + text]
    return [(c[0] ?? el.tagName) + ': ' + text]
  }
  return [...turn.children].flatMap(line).join('\n')
})()`

async function main(): Promise<void> {
  const app = await electron.launch({ args: [APP, `--user-data-dir=${join(scratch, 'profile')}`], env, cwd: APP })
  const started = Date.now()
  try {
    const page = await app.firstWindow()
    await page.waitForFunction(() => (window as any).opencalque !== undefined, null, { timeout: 60_000 })
    await page.evaluate(
      ({ language, team, apply, model }) => {
        const oc = (window as any).opencalque
        oc.prefs.setState((s: any) => ({ language, showWelcome: false, ai: { ...s.ai, provider: 'claude-cli', team, apply, claudeCli: { model } } }))
        oc.windows.setState({ welcomeOpen: false })
      },
      { language: values.language!, team: !values.alone, apply: values.approve ? 'approve' : 'now', model: values.model! },
    )
    const box = page.locator('.assistant-composer textarea')
    await page.waitForTimeout(1000)
    // Its command toggles the panel, and a panel shown may be a tab behind another: tried until the field is there.
    for (let i = 0; i < 4 && !(await box.isVisible()); i++) {
      const tab = page.locator('.dv-tab:has(.rail-tab[title="Assistant"])')
      if (await tab.count()) await tab.first().click()
      else await page.evaluate(() => (window as any).opencalque.run('view.panel.assistant'))
      await page.waitForTimeout(800)
    }
    await box.waitFor({ timeout: 30_000 }).catch(async (error) => {
      await page.screenshot({ path: join(out, 'no-composer.png') })
      throw new Error(`${error.message}\nSee ${join(out, 'no-composer.png')}`)
    })
    await box.fill(request)
    await box.press('Enter')
    console.log(`Asked: “${request}” — waiting for the Assistant (at most ${values.minutes} min)…`)
    // Where it is, from its log; and what the panel shows, each time it changes.
    let seen = 0
    let shown = ''
    let shots = 0
    const panel: string[] = []
    const deadline = started + Number(values.minutes) * 60_000
    for (;;) {
      const now: string = await page.evaluate(PANEL)
      if (now !== shown) {
        shown = now
        panel.push(`── ${((Date.now() - started) / 1000).toFixed(1)} s\n${now}`)
        if (shots < 80) await page.locator('[data-panel="assistant"] .assistant-turn').last().screenshot({ path: join(out, `panel-${String(++shots).padStart(2, '0')}.png`) }).catch(() => {})
      }
      const { busy, lines } = await page.evaluate(() => ({ busy: (window as any).opencalque.assistant.chat.getState().busy as boolean, lines: (window as any).opencalque.trace() as any[] }))
      for (const line of lines.slice(seen)) {
        const what = line.event === 'model step' ? `${line.speaker} model ${(line.took / 1000).toFixed(1)} s → ${line.stop}${line.calls?.length ? ` ${line.calls.map((c: any) => c.tool).join(', ')}` : ''}` : line.event === 'consult' ? `consult ${line.expert}` : line.event === 'card' ? `card ${line.speaker} “${line.title}” → ${line.status}` : line.event === 'tool results' ? `${line.speaker} results${line.results.some((r: any) => r.error) ? ' (refused: ' + line.results.filter((r: any) => r.error).map((r: any) => r.tool).join(', ') + ')' : ''}` : line.event
        console.log(`  ${((line.ms ?? 0) / 1000).toFixed(1).padStart(6)} s  ${what}`)
      }
      seen = lines.length
      if (!busy && lines.some((line: any) => line.event === 'request done')) break
      if (Date.now() > deadline) {
        console.log('Out of time: stopped.')
        await page.evaluate(() => (window as any).opencalque.assistant.stop())
        break
      }
      await page.waitForTimeout(400)
    }
    writeFileSync(join(out, 'panel.txt'), panel.join('\n\n') + '\n')
    await page.waitForTimeout(1500)
    const result = await page.evaluate(() => {
      const oc = (window as any).opencalque
      return {
        trace: oc.trace(),
        entries: oc.assistant.chat.getState().entries.map((e: any) => ({ role: e.role, speaker: e.speaker, within: e.within, text: e.role === 'thinking' ? `(${e.text.length} characters of thinking)` : e.text })),
        cards: Object.values(oc.assistant.review.getState().proposals).map((p: any) => ({ id: p.id, title: p.title, by: p.speaker ?? 'assistant', status: p.status, problems: p.problems?.map((x: any) => x.message ?? x.kind) })),
        summary: oc.summary(),
        doc: oc.state().doc,
      }
    })
    writeFileSync(join(out, 'assistant.log'), result.trace.map((line: unknown) => JSON.stringify(line)).join('\n') + '\n')
    writeFileSync(join(out, 'conversation.json'), JSON.stringify({ entries: result.entries, cards: result.cards }, null, 2))
    writeFileSync(join(out, 'drawing.opencalque'), JSON.stringify(result.doc, null, 2))
    writeFileSync(join(out, 'summary.json'), JSON.stringify(result.summary, null, 2))
    await page.evaluate(() => (window as any).opencalque.run('view.zoomToFit'))
    await page.waitForTimeout(800)
    await page.screenshot({ path: join(out, 'editor.png') })
    await page.locator('[data-panel="assistant"]').screenshot({ path: join(out, 'conversation.png') }).catch(() => {})
    console.log(`Done in ${((Date.now() - started) / 1000).toFixed(0)} s.\n${out}\n  pnpm trace --file "${join(out, 'assistant.log')}"`)
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
