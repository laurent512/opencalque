import { describe, expect, it } from 'vitest'
import { compatibleProvider, type Http } from './compatible'

/** What a session reported as it went: the reply and the thinking, each as one text. */
function collected() {
  const seen = { text: '', thinking: '' }
  return { seen, out: { text: (d: string) => (seen.text += d), thinking: (d: string) => (seen.thinking += d) } }
}

/** Server-sent events of the chat-completions protocol, one per delta, then the end. */
const events = (deltas: object[], finish = 'stop') =>
  [...deltas.map((delta) => ({ choices: [{ index: 0, delta }] })), { choices: [{ index: 0, delta: {}, finish_reason: finish }] }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n'

/** A service that streams `body` cut into pieces of `size` characters, cutting lines and tags anywhere; it records what it was sent. */
function streaming(body: string | string[], size = 7) {
  const sent: any[] = []
  let n = 0
  const http: Http = async (_url, init, _signal, onChunk) => {
    sent.push(JSON.parse(init.body))
    const whole = Array.isArray(body) ? body[n++] : body
    for (let i = 0; i < whole.length; i += size) onChunk?.(whole.slice(i, i + size))
    return { status: 200, body: whole }
  }
  return { http, sent }
}

const signal = new AbortController().signal
const config = { apiKey: '', model: 'thinker', baseUrl: 'http://localhost/v1' }

describe('the thinking of models of the chat-completions protocol', () => {
  it('streams the reasoning apart from the reply, and puts tool calls together from their pieces', async () => {
    const body = events(
      [
        { role: 'assistant', reasoning_content: 'The wall is 4 m; ' },
        { reasoning_content: 'a door fits.' },
        { content: 'Adding a door.' },
        { tool_calls: [{ index: 0, id: 'call_a', type: 'function', function: { name: 'apply_operations', arguments: '{"operations":' } }] },
        { tool_calls: [{ index: 0, function: { arguments: '[]}' } }] },
      ],
      'tool_calls',
    )
    const { http, sent } = streaming(body)
    const session = compatibleProvider(config, http).createSession({ system: 'S', tools: [] })
    const { seen, out } = collected()
    const result = await session.send({ text: 'add a door' }, out, signal)
    expect(sent[0].stream).toBe(true)
    expect(seen).toEqual({ thinking: 'The wall is 4 m; a door fits.', text: 'Adding a door.' })
    expect(result).toEqual({ calls: [{ id: 'call_a', name: 'apply_operations', input: { operations: [] } }], stop: 'tools' })
  })

  it('takes a <think> block at the start of the reply for thinking, wherever the pieces cut its tags', async () => {
    for (const size of [1, 3, 5, 11]) {
      const { http } = streaming(events([{ content: '<think>\nMeasure first.' }, { content: '\nThen draw.</think>\n\nDone: ' }, { content: 'a 5 × 4 m room.' }]), size)
      const { seen, out } = collected()
      await compatibleProvider(config, http).createSession({ system: 'S', tools: [] }).send({ text: 'draw a room' }, out, signal)
      expect(seen.thinking.trim()).toBe('Measure first.\nThen draw.')
      expect(seen.text).toBe('Done: a 5 × 4 m room.')
    }
  })

  it('leaves a reply that only mentions <think> later on as it is', async () => {
    const { http } = streaming(events([{ content: 'Use a <think> tag? No.' }]), 2)
    const { seen, out } = collected()
    await compatibleProvider(config, http).createSession({ system: 'S', tools: [] }).send({ text: 'hi' }, out, signal)
    expect(seen).toEqual({ text: 'Use a <think> tag? No.', thinking: '' })
  })

  it('reads the reasoning of a service that answers in one piece, without streaming', async () => {
    const http: Http = async () => ({ status: 200, body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK', reasoning: 'Short answer.' }, finish_reason: 'stop' }] }) })
    const { seen, out } = collected()
    const result = await compatibleProvider(config, http).createSession({ system: 'S', tools: [] }).send({ text: 'say ok' }, out, signal)
    expect(seen).toEqual({ text: 'OK', thinking: 'Short answer.' })
    expect(result.stop).toBe('done')
  })

  it('gives the reply back to the service as it was sent, and leaves the reasoning out of what is stored', async () => {
    const { http, sent } = streaming([events([{ reasoning_content: 'Think hard.' }, { content: 'First.' }]), events([{ content: 'Second.' }])])
    const session = compatibleProvider(config, http).createSession({ system: 'S', tools: [] })
    await session.send({ text: 'one' }, collected().out, signal)
    await session.send({ text: 'two' }, collected().out, signal)
    expect(sent[1].messages[2]).toEqual({ role: 'assistant', content: 'First.', reasoning_content: 'Think hard.' })
    const stored = JSON.stringify(session.snapshot())
    expect(stored).toContain('First.')
    expect(stored).not.toContain('Think hard.')
  })

  it('says what went wrong when the service reports an error partway through its answer', async () => {
    const { http } = streaming(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Hel' } }] })}\n\ndata: ${JSON.stringify({ error: { message: 'model overloaded' } })}\n\n`)
    const provider = compatibleProvider(config, http)
    const error = await provider
      .createSession({ system: 'S', tools: [] })
      .send({ text: 'hi' }, collected().out, signal)
      .catch((e) => e)
    expect(provider.describeError(error)).toContain('model overloaded')
  })
})
