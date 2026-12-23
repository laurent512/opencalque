import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

/*
 * A pretend model, served by the dev server only (never in a build), to try the assistant without a
 * service, a key or tokens: the provider "Test model (dev only)" talks to it. It speaks the
 * chat-completions protocol as a real service does, streamed, so everything between the panel and
 * the network is what a real model goes through, the desktop app's bridge included.
 *
 * Model "thinker" thinks first (more the higher the effort it was sent), "quick" does not. Words in
 * the message change what it does: "long" (a reply long enough to scroll), "markdown" (a reply in
 * Markdown, a table in it), "slow" (written slowly, to try Stop), "tool" (calls describe_drawing,
 * then answers), "error" (the service fails).
 */

/** Where the pretend service answers, under the dev server's own address. */
export const DEV_MODEL_PATH = '/__dev-model/v1'

const MODELS = ['thinker', 'quick']
/** The largest request read, in characters: the drawing comes with each message. */
const MAX_BODY = 50_000_000

export function devModel(): Plugin {
  return {
    name: 'opencalque-dev-model',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(DEV_MODEL_PATH, (req, res) => void answer(req, res))
    },
  }
}

async function answer(req: IncomingMessage, res: ServerResponse) {
  if (req.method === 'GET' && req.url?.startsWith('/models')) return json(res, 200, { data: MODELS.map((id) => ({ id, object: 'model' })) })
  if (req.method !== 'POST' || !req.url?.startsWith('/chat/completions')) return json(res, 404, { error: { message: 'Not found' } })
  let request: { model?: string; stream?: boolean; reasoning_effort?: string; messages?: { role: string; content?: unknown }[] }
  try {
    request = JSON.parse(await read(req))
  } catch {
    return json(res, 400, { error: { message: 'The body is not JSON.' } })
  }
  const messages = request.messages ?? []
  const last = messages.at(-1)
  // What the person typed: the editor puts the drawing's state before it.
  const said = (last?.role === 'user' ? textOf(last.content) : textOf([...messages].reverse().find((m) => m.role === 'user')?.content)).split('</drawing_state>').at(-1)!.trim()
  const words = said.toLowerCase()
  if (words.includes('error')) return json(res, 500, { error: { message: 'The test model failed on purpose (the message said "error").' } })

  const model = request.model || 'thinker'
  const effort = request.reasoning_effort ?? '(none sent)'
  const afterTool = last?.role === 'tool'
  const callsTool = words.includes('tool') && !afterTool
  const reasoning = model === 'quick' || request.reasoning_effort === 'none' || afterTool ? '' : thinking(effort, said)
  const reply = callsTool
    ? ''
    : afterTool
      ? `The tool answered (${textOf(last?.content).length} characters). Its first line: ${textOf(last?.content).split('\n')[0].slice(0, 200)}`
      : replyTo(said, model, effort, words.includes('long'))

  if (!request.stream) {
    const message = { role: 'assistant', content: reply, ...(reasoning ? { reasoning_content: reasoning } : {}), ...(callsTool ? { tool_calls: [toolCall()] } : {}) }
    return json(res, 200, { id: 'dev', object: 'chat.completion', model, choices: [{ index: 0, message, finish_reason: callsTool ? 'tool_calls' : 'stop' }] })
  }

  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  let stopped = false
  res.on('close', () => (stopped = true))
  const pause = words.includes('slow') ? 250 : 25
  const send = (delta: Record<string, unknown>, finish: string | null = null) =>
    res.write(`data: ${JSON.stringify({ id: 'dev', object: 'chat.completion.chunk', model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
  for (const piece of pieces(reasoning)) {
    if (stopped) return
    send({ reasoning_content: piece })
    await wait(pause)
  }
  for (const piece of pieces(reply)) {
    if (stopped) return
    send({ content: piece })
    await wait(pause)
  }
  if (callsTool) send({ tool_calls: [{ index: 0, ...toolCall() }] })
  send({}, callsTool ? 'tool_calls' : 'stop')
  res.end('data: [DONE]\n\n')
}

function thinking(effort: string, said: string): string {
  const rounds = effort === 'low' ? 1 : effort === 'high' ? 6 : 3
  const lines = [`The effort I was sent: ${effort}. The person wrote: "${said.slice(0, 120)}".`]
  for (let i = 1; i <= rounds; i++) lines.push(`Step ${i}: weighing what to answer, going over the drawing again, and checking each part once more before writing anything.`)
  // One long run without a space, as models write paths and code: it must never widen the panel.
  lines.push(`a_long_identifier_without_any_space_`.repeat(effort === 'high' ? 12 : 4))
  return lines.join('\n')
}

function replyTo(said: string, model: string, effort: string, long: boolean): string {
  const head = `This is the test model "${model}" of the dev server. Thinking effort received: ${effort}. You wrote: "${said.slice(0, 200)}".`
  const tips = 'Words that change what I do: long, slow, tool, markdown, error.'
  if (said.toLowerCase().includes('markdown')) return [head, MARKDOWN, tips].join('\n\n')
  if (!long) return `${head}\n\n${tips}`
  const paragraphs = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1}. A reply long enough to scroll: scroll up while it is written, and the panel should stay where you put it rather than jump back to the bottom.`)
  return [head, ...paragraphs, tips].join('\n\n')
}

/** What a model writes after drawing a plan, in Markdown: bold, a list, a table, code. */
const MARKDOWN = [
  'I drew **a house of 4 rooms**, with:',
  '- 4 doors, of *83 cm*',
  '- 6 windows, the widest of `1.40 m`',
  '',
  '| Room | Width | Depth | Area |',
  '|:-----|------:|------:|-----:|',
  '| Living room | 5.00 m | 4.00 m | 20.0 m² |',
  '| Kitchen | 3.00 m | 4.00 m | 12.0 m² |',
  '| Bedroom | 4.00 m | 3.50 m | 14.0 m² |',
  '| Bathroom | 2.50 m | 2.00 m | 5.0 m² |',
  '| **Total** | | | **51.0 m²** |',
  '',
  '> Nothing in it is read as HTML: <b>this</b> stays text.',
].join('\n')

const toolCall = () => ({ id: `call_${Date.now()}`, type: 'function', function: { name: 'describe_drawing', arguments: '{}' } })

/** A text cut into pieces of a few words, as a service streams it. */
function pieces(text: string): string[] {
  return text.match(/\S+\s*|\s+/g)?.reduce<string[]>((out, word, i) => (i % 3 === 0 ? [...out, word] : [...out.slice(0, -1), out.at(-1) + word]), []) ?? []
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('\n')
  return ''
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

function read(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      body += chunk
      if (body.length > MAX_BODY) reject(new Error('Too large'))
    })
    req.on('end', () => resolve(body))
    req.on('error', reject)
  })
}

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(value))
}
