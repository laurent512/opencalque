import type { Node } from '@opencalque/core'
import { language, t } from '../../i18n'
import { proposalFrom, showProposalFrom, type OriginMark } from '../../ai/chat'
import { isExpert, speakerOf } from '../../ai/experts'

/** Who wrote a mark, in a whole sentence (the words around a name change with it in many languages): the Assistant, or an agent by what it wrote of itself. */
function byWhom(by: string, added: boolean): string {
  if (by === 'assistant') return added ? t('Added by the Assistant') : t('Changed by the Assistant')
  // One of its experts, by its name in the person's language.
  const expert = by.startsWith('expert:') ? by.slice(7) : null
  if (expert && isExpert(expert)) {
    const who = t(speakerOf(expert).name)
    return added ? t('Added by {who}', { who }) : t('Changed by {who}', { who })
  }
  return added ? t('Added by {who}', { who: by }) : t('Changed by {who}', { who: by })
}

function when(at: string): string {
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(language(), { day: 'numeric', month: 'short' })
}

function Mark({ mark, added }: { mark: OriginMark; added: boolean }) {
  const words = byWhom(mark.by, added)
  const date = when(mark.at)
  const kept = mark.title ? proposalFrom(mark) !== null : false
  return (
    <p className="origin-line">
      {words}
      {date && ` · ${date}`}
      {mark.title &&
        (kept ? (
          <>
            {' · '}
            <button type="button" className="origin-title" title={t('Show the proposal in the Assistant')} onClick={() => showProposalFrom(mark)}>
              {mark.title}
            </button>
          </>
        ) : (
          <>
            {' · '}
            <em>{mark.title}</em>
          </>
        ))}
    </p>
  )
}

/**
 * Who added or last changed an object through a proposal they made and the person approved
 * (`origin`, written only then): a quiet line at the bottom of Properties. The title opens the
 * conversation at that proposal's card, while it is kept.
 */
export function Provenance({ node }: { node: Node }) {
  const origin = node.origin
  if (!origin?.added && !origin?.changed) return null
  return (
    <div className="provenance">
      {origin.added && <Mark mark={origin.added} added />}
      {origin.changed && <Mark mark={origin.changed} added={false} />}
    </div>
  )
}
