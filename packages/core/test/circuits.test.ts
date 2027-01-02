import { describe, expect, it } from 'vitest'
import electrical from '../../warehouse/extensions/electrical.json'
import { architecture } from '../../ext-architecture/src'
import {
  applyOps,
  createDocument,
  declarativeExtension,
  nodePrimitives,
  OpError,
  panelOf,
  parseDocument,
  Registry,
  serializeDocument,
  tableContent,
  tableItems,
  tableLayout,
  type Document,
  type NodeOf,
  type Op,
} from '../src'

/*
 * The circuits of a consumer unit (`networks/circuits.ts`): networks of the drawing that the
 * sockets, lights and appliances name, counted and checked by NF C 15-100, listed as the power
 * balance and drawn as the single-line diagram.
 */
const registry = new Registry().use(declarativeExtension(electrical)).use(architecture)

const object = (id: string, kind: string, x: number, more: Record<string, unknown> = {}): Op => ({ op: 'add_node', node: { type: 'parametric', id, parent: 'page_1', kind, props: {}, x, y: 0, ...more } as never })
const network = (id: string, more: Record<string, unknown>): Op => ({ op: 'add_network', network: { id, domain: 'electrical', ...more } as never })
const table = (schedule: string, more: Record<string, unknown> = {}) => ({ type: 'table', id: 't', parent: 'page_1', x: 0, y: 0, schedule, ...more }) as NodeOf<'table'>

/** An RCD, a lighting circuit with nine lights, a socket circuit with a double socket and a washing machine, and a socket on no circuit. */
const house = (): Document =>
  applyOps(createDocument(), [
    network('rcd1', { kind: 'rcd', type: 'AC' }),
    network('light', { use: 'lighting', name: 'Living room lights', parent: 'rcd1' }),
    network('plugs', { use: 'sockets', parent: 'rcd1' }),
    network('wash', { use: 'washer', parent: 'rcd1' }),
    ...Array.from({ length: 9 }, (_, i) => object(`l${i}`, 'elec.light', i * 500, { networks: ['light'] })),
    object('s1', 'elec.socket', 0, { props: { count: 2 }, networks: ['plugs'] }),
    object('wm', 'arch.washer', 1000, { networks: ['plugs'] }),
    object('loose', 'elec.socket', 2000),
  ])

describe('the circuits of a drawing', () => {
  it('are numbered in their order, with what is on each and what NF C 15-100 finds wrong', () => {
    const panel = panelOf(house(), registry)
    expect(panel.circuits.map((c) => c.label)).toEqual(['C1', 'C2', 'C3'])
    const [lights, plugs, wash] = panel.circuits
    expect(lights).toMatchObject({ points: 9, max: 8, rating: 16, cable: 1.5, rcd: 'rcd1' })
    expect(lights.problems).toContainEqual({ code: 'points', count: 9, max: 8 })
    // A double socket is two sockets; the washing machine wants a circuit of its own.
    expect(plugs).toMatchObject({ sockets: 2, points: 2, max: 12, appliances: 1 })
    expect(plugs.problems).toContainEqual({ code: 'appliance', kind: 'arch.washer' })
    // A washing machine's circuit under an RCD of type AC: it needs type A.
    expect(wash.problems).toContainEqual({ code: 'rcdType', type: 'A' })
    expect(panel.unassigned.map((d) => d.id)).toEqual(['loose'])
    expect(panel.power).toBe(9 * 100 + 2 * 200 + 2200)
  })

  it('count a socket a switch controls as a light, and find a breaker too large for its cable', () => {
    const doc = applyOps(house(), [
      object('sw', 'elec.switch', 0),
      object('lamp', 'elec.socket', 300, { networks: ['light'] }),
      { op: 'add_node', node: { type: 'link', id: 'k', parent: 'page_1', from: 'sw', to: 'lamp' } as never },
      { op: 'update_network', id: 'plugs', patch: { rating: 32 } },
    ])
    const [lights, plugs] = panelOf(doc, registry).circuits
    expect(lights.points).toBe(10)
    expect(lights.problems.some((p) => p.code === 'socket')).toBe(false)
    expect(plugs.problems).toContainEqual({ code: 'cable', rating: 32, cable: 2.5, max: 20 })
  })

  it('hang from an RCD of the drawing only, which refuses a parent of a parent', () => {
    expect(() => applyOps(house(), [network('x', { parent: 'nowhere' })])).toThrow(OpError)
    expect(() => applyOps(house(), [network('x', { parent: 'light' })])).toThrow(/hangs from another/)
    const freed = applyOps(house(), [{ op: 'remove_network', id: 'rcd1' }])
    expect(freed.networks?.light.parent).toBeUndefined()
    expect(panelOf(freed, registry).circuits[0].problems).toContainEqual({ code: 'noRcd' })
  })

  it('are saved with the drawing and read back', () => {
    const back = parseDocument(JSON.parse(serializeDocument(house())))
    expect(Object.keys(back.networks ?? {})).toEqual(['rcd1', 'light', 'plugs', 'wash'])
    expect((back.nodes.s1 as NodeOf<'parametric'>).networks).toEqual(['plugs'])
  })

  it('write "C2" beside an object that says so, a line past its height', () => {
    const doc = applyOps(house(), [{ op: 'update_node', id: 's1', patch: { showCircuit: true, showHeight: true } }])
    const texts = nodePrimitives(doc.nodes.s1, { doc, registry, depth: 0 }).flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    expect(texts).toEqual(['h 0.30', 'C2'])
    // Taken off its circuit, it writes none.
    const off = applyOps(doc, [{ op: 'update_node', id: 's1', patch: { networks: null } }])
    expect(nodePrimitives(off.nodes.s1, { doc: off, registry, depth: 0 }).filter((p) => p.kind === 'text').length).toBe(1)
  })
})

describe('a table of circuits', () => {
  it('lists each circuit with its breaker, cable, points, power and remarks, the power added up', () => {
    const content = tableContent(table('circuits'), house(), registry)
    expect(content.headings).toEqual(['Circuit', 'Name', 'Protected by', 'Breaker (A)', 'Cable (mm²)', 'Points', 'Power (W)', 'Remarks'])
    expect(content.rows[0]).toEqual(['C1', 'Living room lights', 'RCD 1', '16', '1.5', '9 / 8', '900', 'More than 8 points'])
    expect(content.rows[1][1]).toBe('Sockets')
    expect(content.rows[2][7]).toBe('Needs a type A RCD')
    expect(content.rows[3]).toEqual(['Total', '', '', '', '', '', '3500', ''])
    expect(tableItems(table('circuits'), house(), registry).map((i) => i.key)).toEqual(['circuit:light', 'circuit:plugs', 'circuit:wash'])
  })

  it('is written in its own words, the decimal comma of the drawing included', () => {
    const labels = { circuit: 'Circuit', 'use:sockets': 'Prises', 'problem:points': 'Plus de {max} points' }
    const content = tableContent(table('circuits', { labels, decimal: ',' }), house(), registry)
    expect(content.rows[0][4]).toBe('1,5')
    expect(content.rows[0][7]).toBe('Plus de 8 points')
    expect(content.rows[1][1]).toBe('Prises')
  })
})

describe('the single-line diagram', () => {
  it('draws the main switch, each RCD and the breakers under it, with what each feeds', () => {
    const doc = applyOps(house(), [network('spare', { use: 'other' })])
    const content = tableContent(table('diagram'), doc, registry)
    expect(content.diagram?.groups.map((g) => g.label[0] ?? '')).toEqual(['RCD 1', ''])
    expect(content.diagram?.groups[0].circuits[0]).toEqual(['C1', '16 A', '1.5 mm²', 'Living room', 'lights', '900 W'])
    const prims = nodePrimitives({ ...table('diagram'), id: 'd' } as NodeOf<'table'>, { doc, registry, depth: 0 })
    const texts = prims.flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    expect(texts).toContain('Main switch')
    expect(texts).toContain('C4')
    // It fills the box its layout says, so that a sheet can make room for it.
    const box = tableLayout(content, 200)
    for (const p of prims) if (p.kind === 'text') expect(p.x).toBeLessThanOrEqual(box.width)
    expect(box.height).toBeGreaterThan(0)
  })
})
