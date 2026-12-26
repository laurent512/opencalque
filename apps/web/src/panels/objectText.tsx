import type { ReactNode } from 'react'
import type { Document, Node } from '@opencalque/core'
import { goTo } from '../actions/instances'
import { zoomToSelection } from '../actions/view'
import { useReview } from '../ai/review'
import { select, useStore } from '../store'
import { kindOf, labelOf } from '../ui'

/*
 * What the Assistant and its experts write names the objects of the drawing by their ids
 * ("Furnish room n_vkpzxsouo7 ('Pièce 01')"), which mean nothing to the person (the owner's
 * remark): wherever such a text is shown, an id of the drawing is drawn as a chip with the
 * object's name, which a click selects and shows; the name a model wrote after it in brackets
 * goes, the chip saying it. An id of what a card proposes and is not drawn yet is a chip too,
 * that nothing selects.
 */

/** A word that may be an id (`newId`: a prefix, an underscore, letters and digits), with the name a model often writes after it in brackets or quotes. */
const ID = /\b([a-z][a-z0-9]{0,15}_[0-9a-z]{1,24})\b(?:\s*\((['"“‘]?)([^()\n]{1,80}?)['"”’]?\))?/g

/** The object an id names: in the drawing, or proposed by a card still waiting. */
function objectOf(doc: Document, id: string): { node: Node; drawn: boolean } | null {
  const drawn = doc.nodes[id]
  if (drawn) return { node: drawn, drawn: true }
  for (const proposal of Object.values(useReview.getState().proposals)) {
    const node = proposal.after.nodes?.[id]
    if (node) return { node, drawn: false }
  }
  return null
}

/** Goes where an object lies, selects it and brings it into view. */
function show(id: string): void {
  if (!goTo(id)) return
  select([id])
  zoomToSelection()
}

/** A text with the ids of the drawing in it drawn as chips; the rest as it is (passed to `rest`, for what else it holds, an `@name`). */
export function withObjects(text: string, doc: Document, rest: (part: string, key: string) => ReactNode = (part) => part): ReactNode[] {
  const out: ReactNode[] = []
  let at = 0
  for (const match of text.matchAll(ID)) {
    const found = objectOf(doc, match[1])
    if (!found) continue
    if (match.index > at) out.push(rest(text.slice(at, match.index), `t${at}`))
    out.push(<ObjectChip key={`o${match.index}`} id={match[1]} node={found.node} drawn={found.drawn} doc={doc} />)
    at = match.index + match[0].length
  }
  if (at < text.length) out.push(rest(text.slice(at), `t${at}`))
  return out
}

function ObjectChip({ id, node, drawn, doc }: { id: string; node: Node; drawn: boolean; doc: Document }) {
  const label = labelOf(doc, node)
  const kind = kindOf(doc, node)
  const title = label === kind ? kind : `${kind} · ${label}`
  if (!drawn)
    return (
      <span className="object-chip proposed" title={title}>
        {label}
      </span>
    )
  return (
    <button
      type="button"
      className="object-chip"
      title={title}
      onClick={(e) => {
        // In a line that folds or opens when clicked, the chip only shows the object.
        e.stopPropagation()
        show(id)
      }}
    >
      {label}
    </button>
  )
}

/** The same text with the ids as the names of their objects, for a tooltip. */
export function readable(text: string, doc: Document): string {
  return text.replace(ID, (whole, id: string) => {
    const found = objectOf(doc, id)
    return found ? labelOf(doc, found.node) : whole
  })
}

/** A plain text with its ids as chips. */
export function ObjectText({ text }: { text: string }) {
  const doc = useStore((s) => s.doc)
  return <>{withObjects(text, doc)}</>
}
