import { rootOf } from '../document'
import type { Registry } from '../registry'
import type { Document, Network, Node, NodeOf } from '../schema'
import type { Device } from './electrical'

/*
 * The circuits of a consumer unit (`networks` of the domain 'electrical'): which breaker each socket,
 * light and appliance is on, and the residual current devices (RCDs) the circuits hang from. What is
 * on each, its points, its power, and what looks wrong by the rules of the country (NF C 15-100 first,
 * as data) are worked out each time, never stored. An aid for drawing a panel, not a certification:
 * nothing here replaces the installer's own study.
 */

export const ELECTRICAL = 'electrical'

/** What a circuit feeds, which gives its usual breaker and cable and the rules it is checked by. */
export const CIRCUIT_USES = ['lighting', 'sockets', 'kitchen', 'cooking', 'oven', 'dishwasher', 'washer', 'dryer', 'freezer', 'waterheater', 'heating', 'shutters', 'ventilation', 'ev', 'other'] as const
export type CircuitUse = (typeof CIRCUIT_USES)[number]

/** The types of RCD, in the order offered. */
export const RCD_TYPES = ['AC', 'A', 'F', 'B'] as const

/** What a circuit of a use is, by the rules. */
export interface UseRule {
  /** Its usual breaker, in A, and cable, in mm². */
  rating: number
  cable: number
  /** What it counts as points, and how many it may have at a breaker's rating; none when it counts none. */
  counts?: 'light' | 'socket'
  max?: (rating: number) => number
  /** A circuit of its own for one appliance (and its socket). */
  dedicated?: boolean
  /** The power one point draws, in W, for a circuit of points; else what the circuit draws when nothing on it says. */
  power: number
  /** The most power it may carry at a breaker's rating, in W, when the rule says so (heating). */
  most?: (rating: number) => number | null
  /** The type of RCD it must be under, when not any. */
  rcd?: 'A'
}

/**
 * NF C 15-100 (2024), as the rules a plan is checked by. A table of numbers, so that another
 * country's is another table. The powers are estimates for the balance, which a circuit's own
 * `power` replaces.
 */
export const NFC_15_100 = {
  name: 'NF C 15-100',
  uses: {
    lighting: { rating: 16, cable: 1.5, counts: 'light', max: () => 8, power: 100 },
    sockets: { rating: 20, cable: 2.5, counts: 'socket', max: (rating) => (rating <= 16 ? 8 : 12), power: 200 },
    kitchen: { rating: 20, cable: 2.5, counts: 'socket', max: () => 6, power: 300 },
    cooking: { rating: 32, cable: 6, dedicated: true, power: 7200, rcd: 'A' },
    oven: { rating: 20, cable: 2.5, dedicated: true, power: 3500 },
    dishwasher: { rating: 20, cable: 2.5, dedicated: true, power: 2000 },
    washer: { rating: 20, cable: 2.5, dedicated: true, power: 2200, rcd: 'A' },
    dryer: { rating: 20, cable: 2.5, dedicated: true, power: 2500 },
    freezer: { rating: 20, cable: 2.5, dedicated: true, power: 300 },
    waterheater: { rating: 20, cable: 2.5, dedicated: true, power: 2400 },
    heating: { rating: 20, cable: 2.5, power: 1500, most: (rating) => (rating <= 10 ? 2250 : rating <= 16 ? 3500 : rating <= 20 ? 4500 : rating <= 25 ? 5750 : rating <= 32 ? 7250 : null) },
    shutters: { rating: 16, cable: 1.5, power: 100 },
    ventilation: { rating: 2, cable: 1.5, dedicated: true, power: 50 },
    ev: { rating: 20, cable: 2.5, dedicated: true, power: 3700, rcd: 'A' },
    other: { rating: 16, cable: 1.5, power: 0 },
  } satisfies Record<CircuitUse, UseRule> as Record<CircuitUse, UseRule>,
  /** The largest breaker each cross-section of copper takes, in A. */
  cableMax: { 1.5: 16, 2.5: 20, 4: 25, 6: 32, 10: 40, 16: 63 } as Record<number, number>,
  /** How many circuits one RCD may be over. */
  circuitsPerRcd: 8,
  rcd: { rating: 40, type: 'A', sensitivity: 30 },
}

/** What an object is to a circuit: a light point, sockets, or an appliance of a use, and what it draws. */
export interface ElectricalRole {
  point: 'light' | 'socket' | 'appliance'
  /** For an appliance: the use of the circuit it goes on, and whether it needs one of its own. */
  use?: CircuitUse
  own?: boolean
  /** What it draws, in W, for the balance. */
  power?: number
}

/**
 * What each kind of object that ships is on a circuit, by its parameters. Other kinds have no circuit
 * to be on: a switch is on the circuit of its lights, a detector on its own battery.
 */
const ROLES: Record<string, (props: Record<string, unknown>) => ElectricalRole | null> = {
  'elec.light': () => ({ point: 'light' }),
  'elec.walllight': () => ({ point: 'light' }),
  'elec.pendant': () => ({ point: 'light' }),
  'elec.spot': () => ({ point: 'light' }),
  'elec.strip': () => ({ point: 'light' }),
  'elec.socket': () => ({ point: 'socket' }),
  'elec.socket32': () => ({ point: 'appliance', use: 'cooking', own: true }),
  'elec.radiator': () => ({ point: 'appliance', use: 'heating', power: 1500 }),
  'elec.shutter': () => ({ point: 'appliance', use: 'shutters', power: 100 }),
  'elec.fan': () => ({ point: 'appliance', use: 'ventilation', own: true }),
  'arch.towelradiator': (props) => (props.type === 'Electric' ? { point: 'appliance', use: 'heating', power: 750 } : null),
  'arch.hob': () => ({ point: 'appliance', use: 'cooking', own: true }),
  'arch.dishwasher': () => ({ point: 'appliance', use: 'dishwasher', own: true }),
  'arch.washer': () => ({ point: 'appliance', use: 'washer', own: true }),
  'arch.dryer': () => ({ point: 'appliance', use: 'dryer', own: true }),
  'arch.freezer': () => ({ point: 'appliance', use: 'freezer', own: true }),
  'arch.waterheater': () => ({ point: 'appliance', use: 'waterheater', own: true }),
  'arch.heatpump': () => ({ point: 'appliance', use: 'other', own: true, power: 3000 }),
  'arch.aircon': () => ({ point: 'appliance', use: 'other', own: true, power: 2500 }),
  'arch.boiler': () => ({ point: 'appliance', use: 'other', own: true, power: 150 }),
}

/** What an object is on a circuit, or null when it goes on none (a switch, a wardrobe). */
export function electricalRole(node: Node | undefined, registry: Registry): ElectricalRole | null {
  if (node?.type !== 'parametric') return null
  const role = ROLES[node.kind]
  if (!role) return null
  const kind = registry.parametric.get(node.kind)
  try {
    return role(kind ? registry.resolveProps(kind, node.props) : node.props)
  } catch {
    return null
  }
}

/** How many sockets an object of sockets has: its count, at least one. */
function socketsOf(node: NodeOf<'parametric'>, registry: Registry): number {
  const kind = registry.parametric.get(node.kind)
  let count = 1
  try {
    count = Number((kind ? registry.resolveProps(kind, node.props) : node.props).count ?? 1)
  } catch {
    count = 1
  }
  return Number.isFinite(count) ? Math.max(1, Math.min(12, Math.round(count))) : 1
}

const isElectrical = (network: Network) => network.domain === ELECTRICAL
const isRcd = (network: Network) => isElectrical(network) && network.kind === 'rcd'
const isCircuit = (network: Network) => isElectrical(network) && (network.kind ?? 'circuit') === 'circuit'

/** The circuits of the drawing, in the order they are numbered. */
export const circuitsOf = (doc: Document): Network[] => Object.values(doc.networks ?? {}).filter(isCircuit)
/** The RCDs of the drawing, in the order they are numbered. */
export const rcdsOf = (doc: Document): Network[] => Object.values(doc.networks ?? {}).filter(isRcd)

/** A circuit's number on the panel (1 for C1), or null when it is not one of the drawing's circuits. */
export function circuitNumber(doc: Document, id: string): number | null {
  const at = circuitsOf(doc).findIndex((c) => c.id === id)
  return at < 0 ? null : at + 1
}

/** An RCD's number (1 for the first), or null. */
export function rcdNumber(doc: Document, id: string): number | null {
  const at = rcdsOf(doc).findIndex((c) => c.id === id)
  return at < 0 ? null : at + 1
}

/** The circuit an object is on: the first of its networks that is one of the drawing's circuits. */
export function circuitOf(doc: Document, node: Node | undefined): Network | null {
  if (node?.type !== 'parametric' || !node.networks) return null
  for (const id of node.networks) {
    const network = doc.networks?.[id]
    if (network && isCircuit(network)) return network
  }
  return null
}

/** The use of a circuit, one the rules know. */
export const useOf = (circuit: Pick<Network, 'use'>): CircuitUse => ((CIRCUIT_USES as readonly string[]).includes(circuit.use ?? '') ? (circuit.use as CircuitUse) : 'other')
/** A circuit's breaker, in A: its own, or the usual one for its use. */
export const ratingOf = (circuit: Pick<Network, 'use' | 'rating'>): number => circuit.rating ?? NFC_15_100.uses[useOf(circuit)].rating
/** A circuit's cable, in mm²: its own, or the usual one for its use. */
export const cableOf = (circuit: Pick<Network, 'use' | 'cable'>): number => circuit.cable ?? NFC_15_100.uses[useOf(circuit)].cable

/** What looks wrong with a circuit or an RCD, by a code and the numbers that say it. */
export type CircuitProblem =
  | { code: 'points'; count: number; max: number }
  | { code: 'cable'; rating: number; cable: number; max: number }
  | { code: 'dedicated'; count: number }
  | { code: 'appliance'; kind: string }
  | { code: 'light'; count: number }
  | { code: 'socket'; count: number }
  | { code: 'power'; power: number; max: number }
  | { code: 'noRcd' }
  | { code: 'rcdType'; type: string }
  | { code: 'circuits'; count: number; max: number }

export interface CircuitSummary {
  id: string
  /** Its number on the panel, and how it is labelled ("C3"). */
  number: number
  label: string
  name?: string
  use: CircuitUse
  rating: number
  cable: number
  /** The RCD it is under, by id, when it is one of the drawing's. */
  rcd?: string
  objects: Device[]
  /** Its light points, its sockets (each socket of a double one) and its appliances. */
  lights: number
  sockets: number
  appliances: number
  /** The points the rules count on it, and the most it may have, when they count some. */
  points: number | null
  max: number | null
  /** The power it draws, in W: its own, else estimated (`estimated`). */
  power: number
  estimated: boolean
  problems: CircuitProblem[]
}

export interface RcdSummary {
  id: string
  number: number
  name?: string
  rating: number
  type: string
  sensitivity: number
  circuits: string[]
  problems: CircuitProblem[]
}

export interface PanelSummary {
  circuits: CircuitSummary[]
  rcds: RcdSummary[]
  /** Objects that go on a circuit and are on none. */
  unassigned: Device[]
  /** What every circuit draws together, in W. */
  power: number
  /** The rules the problems are found by. */
  rules: string
}

/** Most objects a summary goes through, a drawing being what it is. */
const MOST_OBJECTS = 100_000

const deviceOf = (node: NodeOf<'parametric'>): Device => ({ id: node.id, kind: node.kind, ...(node.name ? { name: node.name } : {}) })

/**
 * The consumer unit of the drawing: each circuit with what is on it, its points and power, and
 * what looks wrong with it by NF C 15-100; each RCD with its circuits; what is on no circuit. The
 * objects of every page count, not those inside components (one placement of a component is not
 * a socket of the house); hidden ones count, a socket on a hidden layer being still wired.
 */
export function panelOf(doc: Document, registry: Registry): PanelSummary {
  const rules = NFC_15_100
  const circuits = circuitsOf(doc)
  const rcds = rcdsOf(doc)
  const byCircuit = new Map<string, NodeOf<'parametric'>[]>(circuits.map((c) => [c.id, []]))
  const controlled = new Set<string>()
  const unassigned: Device[] = []
  let seen = 0
  for (const node of Object.values(doc.nodes)) {
    if (++seen > MOST_OBJECTS) break
    if (node.type === 'link' && (node.role ?? 'control') === 'control') controlled.add(node.to)
    if (node.type !== 'parametric') continue
    const role = electricalRole(node, registry)
    const circuit = circuitOf(doc, node)
    if (!role && !circuit) continue
    if (rootOf(doc, node.parent)?.type === 'component') continue
    if (circuit) byCircuit.get(circuit.id)!.push(node)
    else unassigned.push(deviceOf(node))
  }
  const rcdIds = new Set(rcds.map((r) => r.id))
  const summaries = circuits.map((circuit, i): CircuitSummary => {
    const use = useOf(circuit)
    const rule = rules.uses[use]
    const rating = ratingOf(circuit)
    const cable = cableOf(circuit)
    const objects = byCircuit.get(circuit.id) ?? []
    let lights = 0
    let sockets = 0
    let appliances = 0
    let loose = 0
    let drawn = 0
    const own: string[] = []
    for (const node of objects) {
      const role = electricalRole(node, registry)
      if (!role) continue
      if (role.point === 'light') lights++
      else if (role.point === 'socket') {
        // A socket a switch controls is a light point on a lighting circuit.
        if (rule.counts === 'light' && controlled.has(node.id)) lights++
        else {
          const n = socketsOf(node, registry)
          sockets += n
          if (rule.counts === 'light') loose += n
        }
      } else {
        appliances++
        drawn += role.power ?? rules.uses[role.use ?? 'other'].power
        if (role.own) own.push(node.kind)
      }
    }
    const points = rule.counts === 'light' ? lights : rule.counts === 'socket' ? sockets : null
    const max = rule.max ? rule.max(rating) : null
    const estimated = circuit.power === undefined
    const power = circuit.power ?? (rule.counts === 'light' ? lights * rule.power : rule.counts === 'socket' ? sockets * rule.power + drawn : rule.dedicated ? Math.max(drawn, objects.length > 0 ? rule.power : 0) : drawn)
    const problems: CircuitProblem[] = []
    if (points !== null && max !== null && points > max) problems.push({ code: 'points', count: points, max })
    const cableMax = rules.cableMax[cable]
    if (cableMax !== undefined && rating > cableMax) problems.push({ code: 'cable', rating, cable, max: cableMax })
    if (rule.dedicated && (appliances > 1 || sockets > 1 || lights > 0)) problems.push({ code: 'dedicated', count: appliances + sockets + lights })
    if (!rule.dedicated) for (const kind of new Set(own)) problems.push({ code: 'appliance', kind })
    if (rule.counts === 'socket' && lights > 0) problems.push({ code: 'light', count: lights })
    if (rule.counts === 'light' && loose > 0) problems.push({ code: 'socket', count: loose })
    const most = rule.most?.(rating) ?? null
    if (most !== null && power > most) problems.push({ code: 'power', power, max: most })
    const parent = circuit.parent !== undefined && rcdIds.has(circuit.parent) ? circuit.parent : undefined
    if (!parent) problems.push({ code: 'noRcd' })
    else {
      const type = doc.networks![parent].type ?? rules.rcd.type
      if (rule.rcd === 'A' && type === 'AC') problems.push({ code: 'rcdType', type: rule.rcd })
    }
    return {
      id: circuit.id,
      number: i + 1,
      label: `C${i + 1}`,
      ...(circuit.name ? { name: circuit.name } : {}),
      use,
      rating,
      cable,
      ...(parent ? { rcd: parent } : {}),
      objects: objects.map(deviceOf),
      lights,
      sockets,
      appliances,
      points,
      max,
      power: Math.round(power),
      estimated,
      problems,
    }
  })
  const rcdSummaries = rcds.map((rcd, i): RcdSummary => {
    const under = summaries.filter((c) => c.rcd === rcd.id).map((c) => c.id)
    return {
      id: rcd.id,
      number: i + 1,
      ...(rcd.name ? { name: rcd.name } : {}),
      rating: rcd.rating ?? rules.rcd.rating,
      type: rcd.type ?? rules.rcd.type,
      sensitivity: rcd.sensitivity ?? rules.rcd.sensitivity,
      circuits: under,
      problems: under.length > rules.circuitsPerRcd ? [{ code: 'circuits', count: under.length, max: rules.circuitsPerRcd }] : [],
    }
  })
  return { circuits: summaries, rcds: rcdSummaries, unassigned, power: summaries.reduce((sum, c) => sum + c.power, 0), rules: rules.name }
}

/** The new circuit's network: a use, and the RCD it goes under (the first with room, else none). */
export function newCircuit(doc: Document, use: CircuitUse, registry: Registry): Omit<Network, 'id'> {
  const panel = panelOf(doc, registry)
  const rcd = panel.rcds.find((r) => r.circuits.length < NFC_15_100.circuitsPerRcd && (NFC_15_100.uses[use].rcd !== 'A' || r.type !== 'AC'))
  return { domain: ELECTRICAL, use, ...(rcd ? { parent: rcd.id } : {}) }
}

/** The use a circuit is best given for what is about to go on it: that of its first appliance, else lights or sockets. */
export function useFor(nodes: Node[], registry: Registry): CircuitUse {
  const roles = nodes.map((node) => electricalRole(node, registry)).filter((role): role is ElectricalRole => role !== null)
  const appliance = roles.find((role) => role.point === 'appliance')
  if (appliance?.use) return appliance.use
  if (roles.length > 0 && roles.every((role) => role.point === 'light')) return 'lighting'
  return 'sockets'
}
