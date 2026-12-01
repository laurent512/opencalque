import { describe, expect, it } from 'vitest'
import { beamProfile, beamSection, lintel as beam } from '../src/structure'

/** A lintel: its section from the makers' tables, its profile from its end, its plan dashed with its name. */

describe('lintel', () => {
  it('takes the width of its flanges from its profile and its height', () => {
    expect(beamSection({ profile: 'IPN', size: 200 })).toMatchObject({ h: 200, b: 90, width: 90 })
    expect(beamSection({ profile: 'HEA', size: 200 }).width).toBe(200)
    // Two UPN 200 back to back are one piece: two flanges of 75, and both webs.
    expect(beamSection({ profile: '2 UPN', size: 200 }).width).toBe(150)
    // Between two heights of the table, in proportion.
    expect(beamSection({ profile: 'IPE', size: 210 }).b).toBe(105)
  })

  it('is seen from its end as one I, two UPN back to back too, its web their two webs', () => {
    expect(beamProfile({ profile: 'IPE', size: 200 })).toHaveLength(1)
    const outlines = beamProfile({ profile: '2 UPN', size: 200 })
    expect(outlines).toHaveLength(1)
    const xs = outlines[0].map((p) => p.x)
    expect(Math.min(...xs)).toBe(-75)
    expect(Math.max(...xs)).toBe(75)
    // The web, between the flanges, is as thick as two UPN webs (8.6 mm each for a UPN 200).
    const web = xs.filter((x) => Math.abs(x) < 20)
    expect(Math.max(...web) - Math.min(...web)).toBeCloseTo(17.2, 0)
  })

  it('is drawn dashed on the plan, as what is overhead, with its name along it', () => {
    const drawn = beam.build({ profile: '2 UPN', size: 200, length: 3000, label: true }, {}) as any[]
    expect(drawn[0]).toMatchObject({ kind: 'path', closed: true })
    expect(drawn[0].dash).toBeDefined()
    expect(drawn.find((p) => p.kind === 'text').text).toBe('2 UPN 200')
    expect(beam.build({ profile: 'IPN', size: 200, length: 3000, label: false }, {}).some((p) => p.kind === 'text')).toBe(false)
  })
})
