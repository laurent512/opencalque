import { applyOps, newId, pageOf, type Document, type Op } from '@opencalque/core'
import type { AgentHost } from './agent'
import { scopeRefusal, type SpeakerId } from './experts'

/*
 * The draft: what the assistant changes goes into a copy of the drawing rather than the drawing,
 * so that it sees its own changes (its tools read the draft) while the person's drawing stays as it
 * was, until they approve the proposal the draft becomes (`proposals.ts`). No store and no DOM: the
 * editor hands it the way it edits (`edit`, the store's `applied`), so that what is approved is
 * exactly what was seen, the rooms it puts in by themselves included.
 */

/** How an edit is made: the operations applied to a drawing, with what follows from them. Throws when they are invalid. */
export type Edit = (doc: Document, ops: Op[]) => { doc: Document; ops: Op[] }

export interface Draft {
  /** The drawing the draft started from. */
  base: Document
  /** `base` with every operation of the draft applied. */
  doc: Document
  /** The operations of the draft, as applied: with what followed from them, each new thing with its id. */
  ops: Op[]
}

export interface DraftHost {
  /** The host the assistant is given: the editor's, but reading and changing the draft. */
  host: AgentHost
  /** The draft as it is now. */
  draft(): Draft
  /**
   * What the draft changed since the last cut (or its start), as a draft of its own, the one a
   * proposal is made of (`submit_proposal`); the next cut starts from here.
   */
  cut(): Draft
  /** Whether the last edit was refused for being outside the speaker's trade, forgetting it: such a refusal is for the model only. */
  refused(): boolean
  /**
   * Takes in what another speaker drafted over this draft (an expert consulted): its operations
   * applied to the draft, and to where the next cut starts, so that this speaker reads them while
   * its own proposals keep only its own changes. False when they no longer apply.
   */
  absorb(ops: Op[]): boolean
}

export interface DraftOptions {
  /** Who drafts: what it may change is checked (`scopeRefusal`). The Assistant without experts may change anything. */
  speaker?: SpeakerId
  /** The layer of its trade, by its name in the person's language: what it adds goes there, made when first needed. */
  layer?: string
}

/**
 * An `AgentHost` whose `apply` adds operations to a draft of the drawing instead of applying them.
 * `start` carries on a draft made before (a proposal still waiting); `onApply` is told of each
 * change of the draft, with the operations it took and the draft after them.
 */
export function draftHost(editor: AgentHost, edit: Edit, start?: Draft, onApply?: (ops: Op[], draft: Draft) => void, options: DraftOptions = {}): DraftHost {
  const base = start?.base ?? editor.state().doc
  let doc = start?.doc ?? base
  let ops: Op[] = start?.ops ?? []
  let cutAt = 0
  let cutDoc = base
  let refusal = false
  // The layer of the trade: the one of that name in the drawing, else one made with the first thing put on it.
  let tradeLayer = options.layer ? (Object.values(base.layers).find((l) => l.name === options.layer)?.id ?? newId('layer')) : undefined
  return {
    host: {
      registry: editor.registry,
      picture: editor.picture,
      sheetWords: editor.sheetWords,
      state: () => ({ ...editor.state(), doc, ...(tradeLayer ? { activeLayer: tradeLayer } : {}) }),
      apply(input: Op[]) {
        const given = withIds(input)
        const refused = options.speaker ? scopeRefusal(options.speaker, doc, given) : null
        if (refused) {
          refusal = true
          throw new Error(refused)
        }
        // A layer of that name made since (a sheet puts the trade's objects on it) is the trade's.
        if (tradeLayer && !doc.layers[tradeLayer]) tradeLayer = Object.values(doc.layers).find((l) => l.name === options.layer)?.id ?? tradeLayer
        const placed = tradeLayer ? onLayer(doc, given, tradeLayer, options.layer!, editor.state().activeLayer) : given
        const done = edit(doc, placed)
        doc = done.doc
        ops = [...ops, ...done.ops]
        onApply?.(done.ops, { base, doc, ops })
      },
    },
    draft: () => ({ base, doc, ops }),
    cut() {
      const slice = { base: cutDoc, doc, ops: ops.slice(cutAt) }
      cutAt = ops.length
      cutDoc = doc
      return slice
    },
    refused() {
      const was = refusal
      refusal = false
      return was
    },
    absorb(taken) {
      if (taken.length === 0) return true
      try {
        const next = applyOps(doc, taken)
        cutDoc = cutDoc === doc ? next : applyOps(cutDoc, taken)
        doc = next
        return true
      } catch {
        return false
      }
    },
  }
}

/**
 * The operations, what they add on a page put on the layer of the trade rather than on the
 * person's (or on none), and that layer made first when the drawing does not have it yet. What is
 * put inside a component keeps having no layer.
 */
function onLayer(doc: Document, ops: Op[], layer: string, name: string, persons: string | undefined): Op[] {
  let used = false
  const placed = ops.map((op): Op => {
    if (op.op !== 'add_node') return op
    const node = op.node as { layer?: string; parent?: string }
    if (!node.parent || pageOf(doc, node.parent)?.type !== 'page' || (node.layer !== undefined && node.layer !== persons && node.layer !== layer)) return op
    // A sheet is no trade's work on the plan: its paper, views and tables stay where they were put.
    if (OFF_THE_TRADE.has((op.node as { type?: string }).type ?? '')) return op
    used = true
    return { ...op, node: { ...op.node, layer } } as Op
  })
  return used && !doc.layers[layer] ? [{ op: 'add_layer', layer: { id: layer, name } } as Op, ...placed] : placed
}

/** What is put on the person's layer, not the trade's, when an expert adds it: what makes a sheet. */
const OFF_THE_TRADE = new Set(['paper', 'planview', 'elevation', 'autodimensions', 'table', 'mosaic', 'camera'])

/** The key under which each kind of thing an operation adds keeps its value. */
const ADDED = { add_node: 'node', add_layer: 'layer', add_color: 'color', add_material: 'material', add_dimension_style: 'dimensionStyle', add_preset: 'preset', add_network: 'network', add_asset: 'asset' } as const

/**
 * `ops`, each thing they add given an id when it has none, and nothing of who proposed it
 * (`origin`, which only the editor writes when the person approves): applied again when the
 * proposal is approved, they make the very same things, which what is shown and what is recorded
 * of them can then name.
 */
export function withIds(ops: Op[]): Op[] {
  return ops.map((op): Op => {
    if (op.op === 'update_node' && 'origin' in op.patch) {
      const { origin: _origin, ...patch } = op.patch
      return { ...op, patch }
    }
    if (!(op.op in ADDED)) return op
    const key = ADDED[op.op as keyof typeof ADDED]
    const thing = (op as unknown as Record<string, Record<string, unknown>>)[key]
    if (thing === null || typeof thing !== 'object') return op
    const { origin: _origin, ...rest } = thing
    const id = typeof rest.id === 'string' && rest.id !== '' ? rest.id : newId(key === 'node' ? 'n' : key === 'dimensionStyle' ? 'dimstyle' : key)
    return { ...op, [key]: key === 'node' ? { ...rest, id } : { ...thing, id } } as Op
  })
}
