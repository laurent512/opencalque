import { describe, expect, it } from 'vitest'
import { endTurn, startTurn, traced, traceLines } from './trace'
import type { ChatSession } from './types'

describe("the Assistant's log, in development", () => {
  it('writes a line for each step of a request: what was sent, the model step with its tools and tokens, the tools refused', async () => {
    let step = 0
    const session: ChatSession = {
      snapshot: () => null,
      async send(_input, out) {
        out.text('Adding it.')
        step++
        return step === 1 ? { calls: [{ id: 'c1', name: 'apply_operations', input: { operations: [] } }], stop: 'tools', usage: { input: 1200, output: 40 } } : { calls: [], stop: 'done' }
      },
    }
    const logged = traced('kitchen', session)
    startTurn({ to: 'assistant', words: 'lay out the kitchen' })
    const signal = new AbortController().signal
    await logged.send({ text: 'lay out the kitchen' }, { text: () => {} }, signal)
    await logged.send({ results: [{ id: 'c1', content: 'Refused: not your trade.', isError: true }] }, { text: () => {} }, signal)
    endTurn()
    const lines = traceLines().slice(-6)
    expect(lines.map((line) => line.event)).toEqual(['request', 'sent', 'model step', 'tool results', 'model step', 'request done'])
    expect(new Set(lines.map((line) => line.turn)).size).toBe(1)
    expect(lines[2]).toMatchObject({ speaker: 'kitchen', wrote: 10, stop: 'tools', calls: [{ tool: 'apply_operations' }], usage: { input: 1200, output: 40 } })
    // A refusal is kept whole, under the name of the tool it answers.
    expect(lines[3].results).toEqual([{ tool: 'apply_operations', size: 24, error: 'Refused: not your trade.' }])
  })
})
