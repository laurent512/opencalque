import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, MOST_FOLLOWED, moveOps, type Document, type Op } from '@opencalque/core'
import { commit, loadDocument, preview, useStore } from './store'

/*
 * Rooms put in by themselves (`roomsAfterEdit`) are looked for at each step of a gesture that moves
 * a few things, and once at its end for one that moves much at once (`movesMuch`): the drawing
 * committed is the same either way.
 */

/** Walls in a row, open on one side, and, apart, the wall that closes them into a room when moved there. */
function plan(): Document {
  const ops: Op[] = []
  const wall = (id: string, a: [number, number], b: [number, number]) => ops.push({ op: 'add_node', node: { type: 'wall', id, parent: 'page_1', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 } } as Op)
  wall('top', [0, 0], [4000, 0])
  wall('right', [4000, 0], [4000, 3000])
  wall('bottom', [4000, 3000], [0, 3000])
  // The fourth side, standing apart: moved left by 10 m, it closes the room.
  wall('left', [10_000, 3000], [10_000, 0])
  // Walls far away, moved with it to make the move a large one.
  for (let i = 0; i <= MOST_FOLLOWED; i++) wall(`far${i}`, [30_000 + i * 1000, 10_000], [30_000 + i * 1000, 11_000])
  return applyOps(createDocument('Plan'), ops)
}

const rooms = (doc: Document) => Object.values(doc.nodes).filter((node) => node.type === 'room')

describe('rooms put in by themselves during a gesture', () => {
  it('are looked for once the gesture ends when it moves much at once, as they would have been at each step', () => {
    const doc = plan()
    // A few things: at each step.
    loadDocument(doc, null)
    preview(moveOps(doc, doc.nodes.left, { x: -10_000, y: 0 }))
    expect(rooms(useStore.getState().doc)).toHaveLength(1)
    commit()
    expect(rooms(useStore.getState().doc)).toHaveLength(1)
    // Much at once: none while it lasts, the same room once committed.
    loadDocument(doc, null)
    const moving = Object.values(doc.nodes).filter((node) => node.id === 'left' || node.id.startsWith('far'))
    preview(moving.flatMap((node) => moveOps(doc, node, { x: -10_000, y: 0 })))
    expect(rooms(useStore.getState().doc)).toHaveLength(0)
    commit()
    const room = rooms(useStore.getState().doc)
    expect(room).toHaveLength(1)
    expect(room[0]).toMatchObject({ x: expect.any(Number), y: expect.any(Number) })
    // One step to undo, the room with it.
    expect(useStore.getState().past.at(-1)!.ops.some((op) => op.op === 'add_node' && op.node.type === 'room')).toBe(true)
  })
})
