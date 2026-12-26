import { describe, expect, it } from 'vitest'
import { appliedAtOnce, APPLY_MODES } from './applyMode'

describe('what the Assistant may change without asking', () => {
  it('applies everything at once, the default, or asks for everything', () => {
    expect(APPLY_MODES).toEqual(['now', 'approve'])
    expect(appliedAtOnce('now')).toBe(true)
    expect(appliedAtOnce('approve')).toBe(false)
  })
})
