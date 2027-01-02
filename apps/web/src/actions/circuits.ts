import { circuitOf, ELECTRICAL, electricalRole, newCircuit, newId, rootOf, useFor, type CircuitProblem, type CircuitUse, type Document, type Network, type Node, type Op } from '@opencalque/core'
import { msg, t } from '../i18n'
import { registry } from '../extensions'
import { apply, select, useStore } from '../store'
import { showPanel } from '../dock'
import { goTo } from './instances'
import { show3d } from './stage3d'
import { zoomToSelection } from './view'

/*
 * The circuits of the consumer unit, as the editor makes and changes them: networks of the drawing
 * (`networks/circuits.ts` in the core) that the sockets, lights and appliances name in their
 * `networks`. What is on each and what looks wrong is the core's (`panelOf`); here are only the
 * operations and the words.
 */

/** What each use of a circuit is called. */
export const USE_NAMES: Record<CircuitUse, string> = {
  lighting: msg('Lighting'),
  sockets: msg('Sockets'),
  kitchen: msg('Kitchen sockets'),
  cooking: msg('Cooking'),
  oven: msg('Oven'),
  dishwasher: msg('Dishwasher'),
  washer: msg('Washing machine'),
  dryer: msg('Tumble dryer'),
  freezer: msg('Freezer'),
  waterheater: msg('Water heater'),
  heating: msg('Heating'),
  shutters: msg('Roller shutters'),
  ventilation: msg('Ventilation'),
  ev: msg('Car charging'),
  other: msg('Other'),
}

/** What a problem of a circuit or an RCD says, in the language in use. */
export function problemWords(problem: CircuitProblem): string {
  switch (problem.code) {
    case 'points':
      return t('{count} points: at most {max} on this circuit', { count: problem.count, max: problem.max })
    case 'cable':
      return t('A {rating} A breaker is too large for a cable of {cable} mm² (at most {max} A)', { rating: problem.rating, cable: String(problem.cable), max: problem.max })
    case 'dedicated':
      return t('A dedicated circuit feeds one appliance only, and its socket')
    case 'appliance':
      return t('{kind} needs a circuit of its own', { kind: t(registry.parametric.get(problem.kind)?.label ?? problem.kind) })
    case 'light':
      return t('Lights go on a lighting circuit, not a socket circuit')
    case 'socket':
      return t('A socket no switch controls goes on a socket circuit')
    case 'power':
      return t('{power} W: at most {max} W on this breaker', { power: problem.power, max: problem.max })
    case 'noRcd':
      return t('Every circuit goes under a 30 mA RCD')
    case 'rcdType':
      return t('Needs an RCD of type {type}', { type: problem.type })
    case 'circuits':
      return t('{count} circuits: at most {max} under one RCD', { count: problem.count, max: problem.max })
  }
}

/** How a circuit is called in a list: its number, then its name or its use ("C3 · Bedroom sockets"). */
export function circuitTitle(number: number, circuit: Pick<Network, 'name' | 'use'>): string {
  const use = (circuit.use ?? 'other') as CircuitUse
  return `C${number} · ${circuit.name?.trim() || t(USE_NAMES[use] ?? USE_NAMES.other)}`
}

/** What an RCD is called: its number, and its name when it has one. */
export function rcdTitle(number: number, rcd: Pick<Network, 'name'>): string {
  const title = t('RCD {number}', { number })
  return rcd.name?.trim() ? `${title} · ${rcd.name.trim()}` : title
}

/** The operations that put objects on a circuit, or on none: each keeps its other networks. */
export function onCircuitOps(doc: Document, ids: string[], circuit: string | null): Op[] {
  return ids.flatMap((id): Op[] => {
    const node = doc.nodes[id]
    if (node?.type !== 'parametric') return []
    const was = circuitOf(doc, node)
    const others = (node.networks ?? []).filter((one) => one !== was?.id)
    const networks = circuit ? [...others, circuit] : others
    if (was?.id === circuit) return []
    return [{ op: 'update_node', id, patch: { networks: networks.length > 0 ? networks : null } }]
  })
}

/** Makes a circuit for these objects, of the use they call for, under the first RCD with room, and puts them on it; returns its id. */
export function newCircuitFor(ids: string[]): string {
  const doc = useStore.getState().doc
  const id = newId('circuit')
  const nodes = ids.map((one) => doc.nodes[one]).filter((node): node is Node => !!node)
  apply([{ op: 'add_network', network: { id, ...newCircuit(doc, useFor(nodes, registry), registry) } }, ...onCircuitOps(doc, ids, id)])
  // Opened for the colours on the plan, behind Properties where they share a group: New circuit is chosen there.
  showPanel('circuits', 'properties')
  return id
}

/** Adds an empty circuit of a use; returns its id. */
export function addCircuit(use: CircuitUse = 'sockets'): string {
  const doc = useStore.getState().doc
  const id = newId('circuit')
  apply([{ op: 'add_network', network: { id, ...newCircuit(doc, use, registry) } }])
  return id
}

/** Adds an RCD; the circuits under none go under it, up to as many as one may hold. */
export function addRcd(): string {
  const doc = useStore.getState().doc
  const id = newId('rcd')
  const loose = Object.values(doc.networks ?? {}).filter((n) => n.domain === ELECTRICAL && (n.kind ?? 'circuit') === 'circuit' && !n.parent)
  apply([{ op: 'add_network', network: { id, domain: ELECTRICAL, kind: 'rcd' } }, ...loose.slice(0, 8).map((n): Op => ({ op: 'update_network', id: n.id, patch: { parent: id } }))])
  return id
}

/** Changes a circuit or an RCD, a key given as undefined taken away. */
export function changeNetwork(id: string, patch: Record<string, unknown>): void {
  apply([{ op: 'update_network', id, patch: Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? null])) }])
}

/** Removes a circuit, and takes it out of what is on it; or an RCD, its circuits then under none. */
export function removeNetwork(id: string): void {
  const doc = useStore.getState().doc
  const on = Object.values(doc.nodes).filter((node) => node.type === 'parametric' && node.networks?.includes(id))
  apply([
    ...on.map((node): Op => {
      const networks = (node.type === 'parametric' ? (node.networks ?? []) : []).filter((one) => one !== id)
      return { op: 'update_node', id: node.id, patch: { networks: networks.length > 0 ? networks : null } }
    }),
    { op: 'remove_network', id },
  ])
}

/** Selects objects of the panel, on the plan of the first: those on the same plan as it. */
export function showObjects(ids: string[]): void {
  const { doc } = useStore.getState()
  const nodes = ids.filter((id) => doc.nodes[id])
  if (nodes.length === 0 || !goTo(nodes[0])) return
  show3d(false)
  const root = rootOf(doc, doc.nodes[nodes[0]].parent)?.id
  select(nodes.filter((id) => rootOf(doc, doc.nodes[id].parent)?.id === root))
  zoomToSelection()
}

/** Whether an object goes on a circuit: a socket, a light or an appliance, or one put on one already. */
export const takesCircuit = (doc: Document, node: Node): boolean => node.type === 'parametric' && (electricalRole(node, registry) !== null || circuitOf(doc, node) !== null)

/** The colours objects take on the plan while the panel is open, one for each circuit in turn. */
export const CIRCUIT_COLORS = ['#e8590c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#f08c00', '#0c8599', '#d6336c', '#5c940d', '#4263eb', '#c2255c', '#087f5b', '#862e9c']
export const circuitColor = (number: number) => CIRCUIT_COLORS[(number - 1) % CIRCUIT_COLORS.length]
