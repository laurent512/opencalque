import { describe, expect, it } from 'vitest'
import { AXES, candidateKey, HELD, LINGER, lineKey, Refusals, refusalsOf, SETTLE, wallKey } from './refusals'

/** A drag replayed step by step: the pointer at `x`, `y`, `ms` after the step before, held by `keys` (each pulled off along X). */
function drag() {
  const r = new Refusals()
  let now = 0
  const step = (x: number, y: number, keys: string[], ms: number, axis: { x: number; y: number } = AXES.x) => {
    now += ms
    r.tick({ x, y }, now, 20)
    r.caught(keys.map((key) => ({ key, axis })), { x, y }, now)
  }
  return { r, step }
}

describe('places a drag is pulled away from', () => {
  it('are refused at once when pulled off and stayed beside', () => {
    const { r, step } = drag()
    step(0, 0, ['k'], 0)
    step(5, 0, ['k'], HELD)
    // Pulled off along X, and the pointer stays within 20 of where it let go.
    step(15, 0, [], 10)
    expect(r.refused.has('k')).toBe(false)
    step(18, 0, [], LINGER)
    expect(r.refused.has('k')).toBe(true)
  })

  it('are not refused when passed over, nor when pulled off and gone on past', () => {
    const { r, step } = drag()
    // Held less than a moment: passed over, however near the pointer stays after.
    step(0, 0, ['k'], 0)
    step(10, 0, [], HELD - 50)
    step(12, 0, [], LINGER)
    expect(r.refused.has('k')).toBe(false)
    // Held, pulled off, and the pointer goes on further than 20: on its way somewhere else.
    step(0, 0, ['k'], 10)
    step(5, 0, ['k'], HELD)
    step(15, 0, [], 10)
    step(60, 0, [], 50)
    step(61, 0, [], LINGER)
    expect(r.refused.has('k')).toBe(false)
  })

  it('are not refused when left by moving the other way', () => {
    const { r, step } = drag()
    step(0, 0, ['k'], 0)
    step(0, 5, ['k'], HELD)
    // A snap along X let go as the pointer moves along Y: it is kept, not fought.
    step(1, 15, [], 10)
    step(1, 16, [], LINGER)
    expect(r.refused.has('k')).toBe(false)
  })

  it('are refused after going back and forth over them twice', () => {
    const { r, step } = drag()
    for (let i = 0; i < 2; i++) {
      step(0, 0, ['k'], 10)
      step(2, 0, ['k'], HELD)
      step(10, 0, [], 10)
    }
    expect(r.refused.has('k')).toBe(false)
    step(0, 0, ['k'], 10)
    expect(r.refused.has('k')).toBe(true)
  })

  it('let go of a wall once pulled out of it a little more than it has been there', () => {
    const r = new Refusals()
    // Caught 70 out, from beside the wall; brought closer, then pulled out again.
    expect(r.holds('wall:w', 'w', 70, 20)).toBe(true)
    expect(r.holds('wall:w', 'w', 10, 20)).toBe(true)
    expect(r.holds('wall:w', 'w', 25, 20)).toBe(true)
    // Pushed into the wall, it is never let go of nearer than the face.
    expect(r.holds('wall:w', 'w', -40, 20)).toBe(true)
    expect(r.holds('wall:w', 'w', 15, 20)).toBe(true)
    expect(r.holds('wall:w', 'w', 21, 20)).toBe(false)
    expect(r.pulledOff).toBe('w')
    // Lined up with nothing of that wall meanwhile, and caught back as it comes near.
    expect(r.skip({ x: 0, y: 0 })!({ rule: 'touch', axis: 'y', change: 1, own: 'top', target: 'bottom', other: 0 }, { bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, points: [], id: 'w' })).toBe(true)
    expect(r.holds('wall:w', 'w', 12, 20)).toBe(true)
    expect(r.pulledOff).toBeNull()
    // Another place catches it from wherever it is: the face, once the line of the units is refused.
    expect(r.holds('line:w:25', 'w', 30, 20)).toBe(true)
    r.free()
    expect(r.holds('wall:w', 'w', 70, 20)).toBe(true)
  })

  it('read the way the pointer heads over the last moment, and let go of what is behind it', () => {
    const r = new Refusals()
    expect(r.tick({ x: 0, y: 0 }, 0, 20, 3)).toEqual({ x: 0, y: 0 })
    expect(r.tick({ x: 10, y: 2 }, 40, 20, 3)).toEqual({ x: 1, y: 0 })
    expect(r.tick({ x: 20, y: -4 }, 80, 20, 3)).toEqual({ x: 1, y: -1 })
    const ahead = { rule: 'line', axis: 'x', change: 6, own: 'left', target: 'left', other: 0 } as const
    const behind = { ...ahead, change: -6 }
    const across = { ...ahead, axis: 'y', change: 4 } as const
    expect(r.skip({ x: 0, y: 0 })!(ahead, undefined)).toBe(false)
    expect(r.skip({ x: 0, y: 0 })!(behind, undefined)).toBe(true)
    expect(r.againstWall(0).skip!(behind, undefined)).toBe(true)
    // Against a neighbour, it is held whichever way: past it is inside it.
    expect(r.skip({ x: 0, y: 0 })!({ ...behind, rule: 'touch' }, undefined)).toBe(false)
    // Up the page, a line further down is behind.
    expect(r.skip({ x: 0, y: 0 })!(across, undefined)).toBe(true)
    // Stopped: what moved more than a moment ago no longer says a way, and what is near pulls either way.
    expect(r.tick({ x: 20, y: -4 }, 80 + SETTLE, 20, 3)).toEqual({ x: 0, y: 0 })
    expect(r.skip({ x: 0, y: 0 })).toBeUndefined()
  })

  it('tell moveAgainstWall and alignMove what to leave out', () => {
    const r = new Refusals()
    expect(r.againstWall(0)).toEqual({})
    expect(r.skip({ x: 0, y: 0 })).toBeUndefined()
    r.refused.add(wallKey('w'))
    r.refused.add(lineKey('w', 24.7))
    const unit = { bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, points: [], id: 'u' }
    const touch = { rule: 'touch', axis: 'x', change: 10, own: 'left', target: 'right', other: 0 } as const
    r.refused.add(candidateKey(touch, unit, 0))
    const against = r.againstWall(0)
    expect([...against.walls!]).toEqual(['w'])
    expect(against.lines!('w', 25)).toBe(true)
    expect(against.lines!('w', 40)).toBe(false)
    expect(against.skip!(touch, unit)).toBe(true)
    expect(against.skip!(touch, { ...unit, id: 'v' })).toBe(false)
    // Lining up with a refused wall is refused too.
    const line = { rule: 'line', axis: 'y', change: 3, own: 'bottom', target: 'top', other: 2 } as const
    expect(r.skip({ x: 0, y: 0 })!(line, { ...unit, id: 'w' })).toBe(true)
  })

  it('name equal gaps by where they put what is moved, and start afresh with each drag', () => {
    const space = { rule: 'space', axis: 'x', change: 20, own: 'left', target: 'left', other: -1 } as const
    expect(candidateKey(space, undefined, 1000)).toBe(candidateKey(space, undefined, 1000.4))
    expect(candidateKey(space, undefined, 1000)).not.toBe(candidateKey(space, undefined, 1100))
    const one = {}
    refusalsOf(one).refused.add('wall:w')
    expect(refusalsOf(one).refused.has('wall:w')).toBe(true)
    expect(refusalsOf({}).refused.size).toBe(0)
  })
})
