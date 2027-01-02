import { describe, expect, it } from 'vitest'
import { compatibleProvider, type Http } from './compatible'
import { compact, restore } from './anthropic'
import { PICTURE_GONE, pictureKey, pictureKeys, shorten } from './types'

/** A service that answers every request with the same words and records what it was sent. */
function fakeService() {
  const bodies: any[] = []
  const http: Http = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    return { status: 200, body: JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] }) }
  }
  return { http, bodies }
}

const signal = new AbortController().signal
const config = { apiKey: '', model: 'alpha', baseUrl: 'http://localhost/v1' }

describe('conversation history', () => {
  it('leaves old copies of the drawing and very long texts out of what is stored', () => {
    const stored = shorten(`<drawing_state>\n${'x'.repeat(50_000)}\n</drawing_state>\n\nadd a wall`)
    expect(stored).toContain('add a wall')
    expect(stored.length).toBeLessThan(200)
    expect(shorten('y'.repeat(10_000)).length).toBeLessThan(4100)
  })

  it('stores attached pictures by their key, and a session made again is given them back (#139)', async () => {
    const picture = { mime: 'image/jpeg', data: 'QUJD' }
    const { http, bodies } = fakeService()
    const session = compatibleProvider(config, http).createSession({ system: 'S', tools: [] })
    await session.send({ text: 'what is this', images: [picture] }, { text: () => {} }, signal)
    expect(JSON.stringify(bodies[0].messages)).toContain('data:image/jpeg;base64,QUJD')
    const kept = JSON.parse(JSON.stringify(session.snapshot()))
    expect(JSON.stringify(kept)).not.toContain('QUJD')
    expect(JSON.stringify(kept)).toContain('what is this')
    expect(pictureKeys(kept)).toEqual([pictureKey(picture)])

    // Another model, another effort, the app started again: the picture is sent again where it was.
    const again = fakeService()
    const resumed = compatibleProvider({ ...config, model: 'beta' }, again.http).createSession({ system: 'S', tools: [], history: kept, pictures: (key) => (key === pictureKey(picture) ? picture : undefined) })
    await resumed.send({ text: 'and the top left room?' }, { text: () => {} }, signal)
    expect(again.bodies[0].messages[1].content).toEqual([{ type: 'text', text: 'what is this' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } }])
    // Snapshotted again, it is still named, not lost.
    expect(pictureKeys(resumed.snapshot())).toEqual([pictureKey(picture)])

    // A picture no longer kept becomes a note.
    const lost = fakeService()
    await compatibleProvider(config, lost.http).createSession({ system: 'S', tools: [], history: kept, pictures: () => undefined }).send({ text: 'hi' }, { text: () => {} }, signal)
    expect(JSON.stringify(lost.bodies[0].messages)).toContain(PICTURE_GONE)
  })

  it('stores Claude conversations the same way, a tool result picture left out', () => {
    const picture = { mime: 'image/png', data: 'WFla' }
    const messages = [
      { role: 'user' as const, content: [{ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/png' as const, data: 'WFla' } }, { type: 'text' as const, text: 'trace this' }] },
      { role: 'assistant' as const, content: [{ type: 'tool_use' as const, id: 't1', name: 'view_image', input: {} }] },
      { role: 'user' as const, content: [{ type: 'tool_result' as const, tool_use_id: 't1', content: [{ type: 'text' as const, text: 'the plan' }, { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/png' as const, data: 'VVZX' } }] }] },
    ]
    const kept = JSON.parse(JSON.stringify(compact(messages)))
    const text = JSON.stringify(kept)
    expect(text).not.toContain('WFla')
    expect(text).not.toContain('VVZX')
    expect(pictureKeys(kept)).toEqual([pictureKey(picture)])
    const back = restore(kept, (key) => (key === pictureKey(picture) ? picture : undefined))
    expect(back[0].content).toEqual(messages[0].content)
    expect(JSON.stringify(back[2])).toContain(PICTURE_GONE)
    expect(JSON.stringify(restore(kept, () => undefined)[0])).toContain(PICTURE_GONE)
  })

  it('carries a conversation on from a snapshot, with another model too', async () => {
    const first = fakeService()
    const session = compatibleProvider(config, first.http).createSession({ system: 'S', tools: [] })
    await session.send({ text: 'draw a room' }, { text: () => {} }, signal)
    // Through JSON, as it is when kept between two runs of the app.
    const history = JSON.parse(JSON.stringify(session.snapshot()))

    const second = fakeService()
    const resumed = compatibleProvider({ ...config, model: 'beta' }, second.http).createSession({ system: 'S2', tools: [], history })
    await resumed.send({ text: 'make it bigger' }, { text: () => {} }, signal)
    const [{ model, messages }] = second.bodies
    expect(model).toBe('beta')
    expect(messages.map((m: any) => m.role)).toEqual(['system', 'user', 'assistant', 'user'])
    expect(messages[0].content).toBe('S2')
    expect(messages[1].content).toBe('draw a room')
    expect(messages[3].content).toBe('make it bigger')
  })
})

describe('a reply that runs out of output', () => {
  it('is a truncation even when no tool call was cut off: thinking that used the whole budget is not a finished turn', async () => {
    const { compatibleProvider } = await import('./compatible')
    const body = JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: '', reasoning_content: 'thinking for ever' }, finish_reason: 'length' }] })
    const session = compatibleProvider(config, async () => ({ status: 200, body })).createSession({ system: 'S', tools: [] })
    const result = await session.send({ text: 'trace this plan' }, { text: () => {} }, signal)
    expect(result.stop).toBe('truncated')
    expect(result.truncatedByThinking).toBe(true)
    expect(result.calls).toEqual([])
  })

  it('is a truncation when a reply text was cut off, even without a call', async () => {
    const { compatibleProvider } = await import('./compatible')
    const body = JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'Some long answer that was cut' }, finish_reason: 'length' }] })
    const session = compatibleProvider(config, async () => ({ status: 200, body })).createSession({ system: 'S', tools: [] })
    const result = await session.send({ text: 'hi' }, { text: () => {} }, signal)
    expect(result.stop).toBe('truncated')
    expect(result.truncatedByThinking).toBeUndefined()
  })

  it('keeps what was asked when the reply ran out, and the words of one cut off, for the next request', async () => {
    const { compatibleProvider } = await import('./compatible')
    const bodies: any[] = []
    const answers = [
      { message: { role: 'assistant', content: 'Some long answer that was cut' }, finish_reason: 'length' },
      { message: { role: 'assistant', content: '', reasoning_content: 'thinking for ever' }, finish_reason: 'length' },
      { message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' },
    ]
    const session = compatibleProvider(config, async (_url, init) => {
      bodies.push(JSON.parse(init.body))
      return { status: 200, body: JSON.stringify({ choices: [{ index: 0, ...answers[bodies.length - 1] }] }) }
    }).createSession({ system: 'S', tools: [] })
    await session.send({ text: 'explain the plan' }, { text: () => {} }, signal)
    await session.send({ text: 'trace this plan' }, { text: () => {} }, signal)
    await session.send({ text: 'go on' }, { text: () => {} }, signal)
    const said = bodies[2].messages.map((m: { content: string }) => m.content)
    // The words cut off are kept, and what was asked of the step that only thought.
    expect(said).toEqual(['S', 'explain the plan', 'Some long answer that was cut', 'trace this plan', 'go on'])
  })
})
