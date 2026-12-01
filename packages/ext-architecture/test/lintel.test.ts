import { describe, expect, it } from 'vitest'
import { beamProfile, beamSection, lintel as beam } from '../src/structure'

/** A lintel: its section from the makers' tables, its profile from its end, its plan dashed with its name. */

describe('lintel', () => {
  it('takes the width of its flanges from its profile and its height', () => {
    expect(beamSection({ profile: 'IPN', size: 200 })).toMatchObject({ h: 200, b: 90, width: 90 })
    expect(beamSection({ profile: 'HEA', size: 200 }).width).toBe(200)
    // Two UPN 200 back to back: two flanges of 75 and the gap between them.
    expect(beamSection({ profile: '2 UPN', size: 200 }).width).toBe(160)
    // Between two heights of the table, in proportion.
    expect(beamSection({ profile: 'IPE', size: 210 }).b).toBe(105)
  })

  it('is seen from its end as an I, or as two channels back to back, ][', () => {
    expect(beamProfile({ profile: 'IPE', size: 200 })).toHaveLength(1)
    const [left, right] = beamProfile({ profile: '2 UPN', size: 200 })
    // Each channel's web is at the middle, its flanges reaching out from it.
    expect(Math.max(...left.map((p) => p.x))).toBe(-5)
    expect(Math.min(...left.map((p) => p.x))).toBe(-80)
    expect(Math.min(...right.map((p) => p.x))).toBe(5)
    expect(Math.max(...right.map((p) => p.x))).toBe(80)
  })

  it('is drawn dashed on the plan, as what is overhead, with its name along it', () => {
    const drawn = beam.build({ profile: '2 UPN', size: 200, length: 3000, label: true }, {}) as any[]
    expect(drawn[0]).toMatchObject({ kind: 'path', closed: true })
    expect(drawn[0].dash).toBeDefined()
    expect(drawn.find((p) => p.kind === 'text').text).toBe('2 UPN 200')
    expect(beam.build({ profile: 'IPN', size: 200, length: 3000, label: false }, {}).some((p) => p.kind === 'text')).toBe(false)
  })
})
