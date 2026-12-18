import { describe, expect, it } from 'vitest'
import { beamProfile, beamSection, boxing, boxingAround, lintel as beam } from '../src/structure'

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

  it('takes its long sides from a wood or concrete beam, not from steel', () => {
    expect(beam.size!.across!({ profile: 'Wood', width: 120, size: 200 })).toEqual({ key: 'width', width: 120 })
    expect(beam.size!.across!({ profile: 'IPN', size: 200 })).toBeUndefined()
  })
})

describe('boxing', () => {
  it('is a box of its width, height and length, dashed and filled see-through on the plan, a block in 3D, its long sides dragged', () => {
    const props = { width: 400, height: 300, length: 2000 }
    const [outline] = boxing.build(props, {}) as any[]
    expect(outline).toMatchObject({ kind: 'path', closed: true })
    expect(outline.dash).toBeDefined()
    expect(outline.points.map((p: any) => p.y)).toEqual([-200, -200, 200, 200])
    expect(boxing.solids!(props)).toEqual([expect.objectContaining({ bottom: 0, top: 300 })])
    expect(boxing.height!(props)).toBe(300)
    expect(boxing.size!.across!(props)).toEqual({ key: 'width', width: 400 })
    // Grey and see-through, what it hides showing through.
    expect(outline.fill).toBe('#8080804d')
  })

  it('is put round lintels, wherever they lie: along the first, as wide as their beams with room each side, its top flush with the highest', () => {
    // An IPN 200 (90 wide) 150 one side of the line, a HEA 160 (160 wide) 120 the other, both 3 m from x = 1000, at 2.50 m.
    const ipn = { x: 1000, y: -150, rotation: 0, z: 2500, props: { profile: 'IPN', size: 200, length: 3000 } }
    const hea = { x: 1000, y: 120, rotation: 0, z: 2500, props: { profile: 'HEA', size: 160, length: 3000 } }
    expect(boxingAround([ipn, hea])).toEqual({ x: 1000, y: 3, rotation: 0, z: 2480, props: { width: 435, height: 220, length: 3000 } })
    // Turned a quarter, the second drawn the other way 300 to the side: one box along the first, half way between them.
    const down = { x: 0, y: 0, rotation: 90, z: 2500, props: { profile: 'IPN', size: 200, length: 2000 } }
    const up = { x: 300, y: 2000, rotation: 270, z: 2500, props: { profile: 'IPN', size: 200, length: 2000 } }
    expect(boxingAround([down, up])).toMatchObject({ x: 150, y: 0, rotation: 90, props: { width: 430, length: 2000 } })
    expect(boxingAround([])).toBeNull()
  })
})
