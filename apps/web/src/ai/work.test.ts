import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, type Op } from '@opencalque/core'
import { advance, endWork, moving, startWork, useWork, workApplied, workAs } from './work'

const wallAt = (id: string, y: number): Op => ({ op: 'add_node', node: { id, type: 'wall', parent: 'page_1', a: { x: 0, y }, b: { x: 4000, y }, thickness: 200 } })

describe("the Assistant's cursor", () => {
  it('goes to each thing drafted, showing it as it gets there, and finishes before fading', () => {
    const base = createDocument()
    startWork('page_1', base, base, { x: 0, y: 0 })
    const ops = [wallAt('w1', 0), wallAt('w2', 3000)]
    workApplied(ops, applyOps(base, ops))
    expect(useWork.getState().cursors.assistant?.label).toBe('Thinking…')
    let frame = advance(0, false)[0]
    // Off to the first wall, the label saying what it does.
    expect(useWork.getState().cursors.assistant?.label).toBe('adds 2 objects')
    expect(frame.revealed.size).toBe(0)
    // The request ends before the cursor is there: it goes on.
    endWork()
    frame = advance(5000, false)[0]
    expect(frame.revealed.has('w1')).toBe(true)
    expect(frame.fade).toBe(1)
    frame = advance(10000, false)[0]
    expect([...frame.revealed]).toEqual(['w1', 'w2'])
    expect(frame.pos).toEqual({ x: 2000, y: 3000 })
    // Then it fades out, and is gone.
    advance(10001, false)
    expect(advance(10400, false)[0].fade).toBeLessThan(1)
    expect(moving(10400)).toBe(true)
    expect(advance(20000, false)).toEqual([])
    expect(useWork.getState().cursors.assistant).toBeUndefined()
  })

  it('jumps, with no trail, when motion is reduced', () => {
    const base = createDocument()
    startWork('page_1', base, base, { x: 0, y: 0 })
    const ops = [wallAt('w1', 0), wallAt('w2', 3000)]
    workApplied(ops, applyOps(base, ops))
    const frame = advance(0, true)[0]
    expect([...frame.revealed]).toEqual(['w1', 'w2'])
    expect(frame.trail).toEqual([])
    endWork()
  })

  it('shows a cursor for each expert at work, each going on its own draft, the first coming out of the Assistant’s', () => {
    const base = createDocument()
    startWork('page_1', base, base, { x: 500, y: 500 })
    workAs('kitchen', 'page_1', base, base, { x: 0, y: 0 })
    workAs('electrician', 'page_1', base, base, { x: 0, y: 0 })
    const sockets = [wallAt('w1', 0)]
    workApplied(sockets, applyOps(base, sockets), 'electrician')
    expect(Object.keys(useWork.getState().cursors)).toEqual(['assistant', 'kitchen', 'electrician'])
    let frames = advance(0, true)
    expect(frames.map((f) => f.speaker)).toEqual(['assistant', 'kitchen', 'electrician'])
    expect(frames[1].pos).toEqual({ x: 500, y: 500 })
    expect([...frames[2].revealed]).toEqual(['w1'])
    expect(frames[1].revealed.size).toBe(0)
    // The kitchen designer is done first: its cursor fades out and goes, the others carry on.
    endWork('kitchen')
    advance(1, true)
    frames = advance(5000, true)
    expect(frames.map((f) => f.speaker)).toEqual(['assistant', 'electrician'])
    endWork()
  })
})
