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
 * then answers), "picture", "image" or "photo" (says how many pictures of the conversation it is sent, and how many
 * it is told are no longer there), "draw" (draws a room of four walls, which the editor makes a proposal of, then
 * answers), "sheet" or "hand over" (makes the sheet of a trade, the electrician's unless the
 * message names heating, lighting, kitchen or plumbing), "error" (the service fails), "cut" (thinks,
 * then runs out of output before writing anything; with "long", cut off in the middle of its reply). With the experts in use, "kitchen" (or "cuisine") plays the
 * team: the Assistant consults the kitchen designer, who plans its route, adds three base units,
 * pins a note, passes a need to the electrician and submits its proposal; the Assistant passes the
 * need on to the electrician, who adds the socket and answers it. With "together" (or "ensemble") too, the
 * kitchen designer and the heating engineer are consulted side by side, two cursors at once, and
 * the radiator stands where a unit goes: two cards in conflict.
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
  let request: { model?: string; stream?: boolean; reasoning_effort?: string; messages?: { role: string; content?: unknown }[]; tools?: { function?: { name?: string } }[] }
  try {
    request = JSON.parse(await read(req))
  } catch {
    return json(res, 400, { error: { message: 'The body is not JSON.' } })
  }
  const messages = request.messages ?? []
  const last = messages.at(-1)
  // What the person typed: the editor puts the drawing's state before it, and an expert's brief, the open cards… in blocks of their own.
  const said = (last?.role === 'user' ? textOf(last.content) : textOf([...messages].reverse().find((m) => m.role === 'user')?.content))
    .split('</drawing_state>')
    .at(-1)!
    .replace(/<([a-z_]+)>[\s\S]*?<\/\1>/g, '')
    .trim()
  const words = said.toLowerCase()
  if (words.includes('error')) return json(res, 500, { error: { message: 'The test model failed on purpose (the message said "error").' } })

  const model = request.model || 'thinker'
  const effort = request.reasoning_effort ?? '(none sent)'
  const afterTool = last?.role === 'tool'
  // Where to draw: the page the person looks at, which the editor names in the drawing's state.
  const page = /\(id "([^"]+)"\)/.exec(textOf([...messages].reverse().find((m) => m.role === 'user')?.content))?.[1] ?? 'page_1'
  // The pictures of the conversation it is sent: those attached earlier must still be there after the session is made again (#139).
  if (/picture|image|photo/.test(words) && !afterTool) {
    const parts = messages.flatMap((m) => (m.role === 'user' && Array.isArray(m.content) ? (m.content as { type?: string; text?: string }[]) : []))
    const seen = parts.filter((part) => part.type === 'image_url').length
    const gone = parts.filter((part) => part.type === 'text' && part.text?.includes('no longer available')).length
    return stream(res, request, model, `I am sent ${seen} picture${seen === 1 ? '' : 's'} in this conversation${gone > 0 ? `, and told that ${gone} more ${gone === 1 ? 'is' : 'are'} no longer available` : ''}.`, [], 25, '')
  }
  // A trade's sheet ("sheet", or "hand over" as the command words it): made with make_trade_sheet, then said.
  if ((words.includes('sheet') || words.includes('hand over')) && !afterTool) {
    const trade = ['heating', 'lighting', 'kitchen', 'plumb'].find((word) => words.includes(word)) ?? 'electrician'
    return stream(res, request, model, '', [called('make_trade_sheet', { trade: trade === 'plumb' ? 'plumber' : trade })], 25, '')
  }
  if (afterTool && JSON.stringify(messages.at(-2) ?? '').includes('make_trade_sheet')) {
    return stream(res, request, model, 'I prepared the sheet to hand the craftsman: the plan through its layers, the legend and the quantities by room. Preview it on its card.', [], 25, '')
  }
  // Out of output: only thought ("cut"), or cut off in the middle of a long reply ("cut long").
  if (words.includes('cut') && !afterTool) {
    const cut = words.includes('long') ? replyTo(said, model, effort, true).slice(0, 600) : ''
    return stream(res, request, model, cut, [], 25, thinking(effort, said) || 'Working out where everything goes.', 'length')
  }
  const team = (request.tools ?? []).some((tool) => tool.function?.name === 'consult_expert') ? teamStep(messages, words, page) : null
  if (team) return stream(res, request, model, team.reply, team.calls ?? (team.call ? [team.call] : []), words.includes('slow') ? 250 : 25, '')
  const draws = words.includes('draw') && !afterTool
  const callsTool = (words.includes('tool') || draws) && !afterTool
  const call = draws ? roomCall(page, messages.length) : toolCall()
  const drew = afterTool && JSON.stringify(messages.at(-2) ?? '').includes('apply_operations')
  const reasoning = model === 'quick' || request.reasoning_effort === 'none' || afterTool ? '' : thinking(effort, said)
  const reply = callsTool
    ? ''
    : drew
      ? 'I drew a room of 4 × 3 m, its four walls 200 mm thick. Approve or decline it, on the plan or on its card.'
      : afterTool
      ? `The tool answered (${textOf(last?.content).length} characters). Its first line: ${textOf(last?.content).split('\n')[0].slice(0, 200)}`
      : replyTo(said, model, effort, words.includes('long'))

  return stream(res, request, model, reply, callsTool ? [call] : [], words.includes('slow') ? 250 : 25, reasoning)
}

type Call = { id: string; type: string; function: { name: string; arguments: string } }

/** Answers with `reply` and the tool calls, streamed when it was asked to be, after the thinking. */
async function stream(res: ServerResponse, request: { stream?: boolean }, model: string, reply: string, calls: Call[], pause: number, reasoning: string, ends?: 'length') {
  const callsTool = calls.length > 0
  const finish = ends ?? (callsTool ? 'tool_calls' : 'stop')
  if (!request.stream) {
    const message = { role: 'assistant', content: reply, ...(reasoning ? { reasoning_content: reasoning } : {}), ...(callsTool ? { tool_calls: calls } : {}) }
    return json(res, 200, { id: 'dev', object: 'chat.completion', model, choices: [{ index: 0, message, finish_reason: finish }] })
  }

  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  let stopped = false
  res.on('close', () => (stopped = true))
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
  calls.forEach((call, index) => send({ tool_calls: [{ index, ...call }] }))
  send({}, finish)
  res.end('data: [DONE]\n\n')
}

const called = (name: string, input: unknown): Call => ({ id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, type: 'function', function: { name, arguments: JSON.stringify(input) } })

/** Who a session speaks as: the brief the editor sends once, at its start, says ("You are the kitchen designer of the Assistant"). */
function speakerIn(messages: { role: string; content?: unknown }[]): string {
  for (const m of messages) {
    if (m.role !== 'user') continue
    const found = /You are the (.+?) of the Assistant/.exec(textOf(m.content))
    if (found) return found[1]
  }
  return 'assistant'
}

/**
 * The team played out, one step a call: what is said, or the tool called, from how many tools were
 * called since the person's (or the Assistant's) last message. Null for what the team does not play.
 */
function teamStep(messages: { role: string; content?: unknown }[], words: string, page: string): { reply: string; call?: Call; calls?: Call[] } | null {
  const speaker = speakerIn(messages)
  const since = messages.length - 1 - [...messages].reverse().findIndex((m) => m.role === 'user')
  const step = messages.slice(since).filter((m) => m.role === 'tool').length
  const asked = textOf(messages[since]?.content)
  const x = 600
  const y = 400
  if (speaker === 'assistant') {
    if (!words.includes('kitchen') && !words.includes('cuisine')) return null
    // "together" (or "ensemble"): the kitchen designer and the heating engineer side by side, whose cards clash.
    const together = words.includes('together') || words.includes('ensemble')
    if (step === 0 && together)
      return {
        reply: 'I bring in the kitchen designer for the units and the heating engineer for the radiator, side by side.',
        calls: [
          called('consult_expert', { expert: 'kitchen', question: 'Lay out the kitchen: base units along the wall, room to work between them.' }),
          called('consult_expert', { expert: 'heating', question: 'Put a radiator in the kitchen, under the window.' }),
        ],
      }
    if (together) return { reply: 'The **kitchen designer** and the **heating engineer** each made a card; they clash where the radiator stands. **Ask for arbitration** on either card, or approve one anyway.' }
    if (step === 0) return { reply: '', call: called('consult_expert', { expert: 'kitchen', question: 'Lay out the kitchen: base units along the wall, room to work between them.' }) }
    // The need the kitchen designer sent, passed on in the same request (the owner's choice).
    if (step === 1) return { reply: 'The kitchen designer needs a 32 A socket for the hob: I bring in the electrician.', call: called('consult_expert', { expert: 'electrician', question: 'A 32 A socket for the hob, under the middle unit of the kitchen.' }) }
    return { reply: 'The **kitchen designer** laid out three base units, and the **electrician** added the 32 A socket for the hob.' }
  }
  if (speaker === 'kitchen designer') {
    const steps = [
      () => called('work_plan', { steps: [{ room: 'Kitchen', focus: 'units and appliances' }] }),
      () =>
        called('apply_operations', {
          operations: [0, 1, 2].map((i) => ({ op: 'add_node', node: { type: 'parametric', kind: 'arch.baseunit', parent: page, x: x + i * 600, y, rotation: 0, props: {} } })),
        }),
      () => called('note', { at: { x: x + 900, y: y + 900 }, text: 'Kitchen: 3 base units of 60 cm, 1.80 m of worktop' }),
      () => called('relay_need', { to: 'electrician', what: 'A 32 A socket for the hob, under the middle unit' }),
      () => called('submit_proposal', { title: 'Kitchen units', summary: 'Three base units of 60 cm along the wall: 1.80 m of worktop.', rationale: 'A run of 1.80 m leaves room to prepare between the sink and the hob, as kitchens are usually laid out.' }),
    ]
    if (step < steps.length) return { reply: '', call: steps[step]() }
    return { reply: 'I laid out three base units of 60 cm along the wall, and asked the electrician for a 32 A socket for the hob.' }
  }
  if (speaker === 'heating engineer') {
    // Where the kitchen designer's middle unit goes: the two cards stand in each other's way.
    if (step === 0) return { reply: '', call: called('apply_operations', { operations: [{ op: 'add_node', node: { type: 'parametric', kind: 'arch.radiator', parent: page, x: x + 600, y: y + 50, rotation: 0, props: {} } }] }) }
    if (step === 1) return { reply: '', call: called('submit_proposal', { title: 'Kitchen radiator', summary: 'A radiator of 80 cm under the window.', rationale: 'Under the window, it warms the cold air that falls from the glass.' }) }
    return { reply: 'I put a radiator of 80 cm under the window.' }
  }
  if (speaker === 'electrician') {
    const needs = [...asked.matchAll(/- (need_[a-z0-9]+),/g)].map((m) => m[1])
    if (step === 0) return { reply: '', call: called('apply_operations', { operations: [{ op: 'add_node', node: { type: 'parametric', kind: 'elec.socket32', parent: page, x: x + 600, y: y - 100, rotation: 0, props: {} } }] }) }
    if (step === 1) return { reply: '', call: called('submit_proposal', { title: '32 A socket for the hob', summary: 'One 32 A socket under the middle unit.', rationale: 'A hob takes its own 32 A circuit (NF C 15-100).', answers: needs }) }
    return { reply: 'I added the 32 A socket for the hob, on a circuit of its own.' }
  }
  return null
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
  const tips = 'Words that change what I do: long, slow, tool, draw, sheet, markdown, error; with the experts, kitchen (and kitchen together).'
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

/** Four walls of a room of 4 × 3 m on `page`, moved along by each message so that two do not overlap. */
function roomCall(page: string, step: number) {
  const x = (step % 10) * 500
  const corners = [
    { x, y: 0 },
    { x: x + 4000, y: 0 },
    { x: x + 4000, y: 3000 },
    { x, y: 3000 },
  ]
  const operations = corners.map((a, i) => ({ op: 'add_node', node: { type: 'wall', parent: page, a, b: corners[(i + 1) % 4], thickness: 200 } }))
  return { id: `call_${Date.now()}`, type: 'function', function: { name: 'apply_operations', arguments: JSON.stringify({ operations }) } }
}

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
