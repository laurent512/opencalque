import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Eye, EyeOff, TriangleAlert } from 'lucide-react'
import { isAccepted, rootOf, type Document, type DrawingProblem, type Node } from '@opencalque/core'
import { t } from '../i18n'
import { ignoreProblem, showProblem, useProblems } from '../problems'
import { useStore } from '../store'
import { IconButton, labelOf } from '../ui'
import { formatLength } from '../units'

/**
 * What looks wrong in the drawing (`checkDrawing`), plan by plan, said in the user's words: a click
 * on one goes there and selects what it speaks of. Checked again as the drawing changes, while the
 * panel is open; opened from File › Check the drawing, or from the note in the menu bar. What the
 * person said is meant (Ignore, kept in the drawing as `accepted`) waits folded at the end, to be
 * heeded again.
 */
export function ProblemsPanel() {
  const problems = useProblems(true)
  const doc = useStore((s) => s.doc)
  const [ignoredOpen, setIgnoredOpen] = useState(false)
  if (problems === null) return <p className="hint">{t('Checking the drawing…')}</p>
  // Those of what is gone since it was checked wait for the next check; those ignored or heeded since, go where they now belong.
  const shown = problems.filter((problem) => problem.nodes.some((id) => doc.nodes[id]))
  const ignored = shown.filter((problem) => isAccepted(doc, problem))
  const open = shown.filter((problem) => !isAccepted(doc, problem))
  return (
    <div className="problems">
      {open.length === 0 && <p className="hint">{t('Nothing looks wrong in the drawing')}</p>}
      {[...byPlace(doc, open)].map(([root, list]) => (
        <section key={root}>
          <h3 className="problems-place">{placeOf(doc, root)}</h3>
          {list.map((problem) => (
            <Row key={keyOf(problem)} doc={doc} problem={problem} action={t('Ignore: it is meant')} icon={<EyeOff size={14} />} act={() => ignoreProblem(problem, true)} />
          ))}
        </section>
      ))}
      {ignored.length > 0 && (
        <section className="problems-ignored">
          <button className="problems-fold" aria-expanded={ignoredOpen} onClick={() => setIgnoredOpen(!ignoredOpen)}>
            {ignoredOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {t('Ignored ({n})', { n: ignored.length })}
          </button>
          {ignoredOpen && ignored.map((problem) => <Row key={keyOf(problem)} doc={doc} problem={problem} action={t('Do not ignore')} icon={<Eye size={14} />} act={() => ignoreProblem(problem, false, ignored)} />)}
        </section>
      )}
    </div>
  )
}

const keyOf = (problem: DrawingProblem) => `${problem.kind}:${problem.nodes.join(',')}`

/** One problem: a click on what it says goes to it; the button at its end ignores it, or heeds it again. */
function Row(props: { doc: Document; problem: DrawingProblem; action: string; icon: ReactNode; act: () => void }) {
  return (
    <div className="problem-row">
      <button className="problem-go" onClick={() => showProblem(props.problem)}>
        <TriangleAlert size={13} />
        <span>{describe(props.doc, props.problem)}</span>
      </button>
      <IconButton title={props.action} onClick={props.act}>
        {props.icon}
      </IconButton>
    </div>
  )
}

/** Problems by the plan they are on (the page, level or component of the first node they name that is still there), in the order found. */
function byPlace(doc: Document, problems: DrawingProblem[]): Map<string, DrawingProblem[]> {
  const places = new Map<string, DrawingProblem[]>()
  for (const problem of problems) {
    const first = doc.nodes[problem.nodes.find((id) => doc.nodes[id])!]
    const root = rootOf(doc, first.parent)?.id ?? ''
    places.set(root, [...(places.get(root) ?? []), problem])
  }
  return places
}

/** The plan a problem is on, by name: a level with its page's, as the page list shows them. */
function placeOf(doc: Document, id: string): string {
  const root = doc.nodes[id]
  if (!root) return ''
  const page = root.type === 'level' && root.parent ? doc.nodes[root.parent] : undefined
  return page ? `${labelOf(doc, page)} › ${labelOf(doc, root)}` : labelOf(doc, root)
}

/** What a problem says, in the user's language and unit: the core's own message is in English, for models. */
export function describe(doc: Document, problem: DrawingProblem): string {
  const nodes = problem.nodes.map((id) => doc.nodes[id]).filter((node): node is Node => node !== undefined)
  // The one that is not a wall (an opening, a socket), else the first.
  const object = nodes.find((node) => node.type !== 'wall') ?? nodes[0]
  const name = (node: Node | undefined) => (node ? labelOf(doc, node) : '')
  const length = (key: string) => formatLength(problem.lengths?.[key] ?? 0)
  switch (problem.kind) {
    case 'room-not-enclosed':
      return t('{room} has no floor: its walls do not close, or its point is in a wall', { room: name(object) })
    case 'rooms-in-one-space':
      return t('{a} and {b} are in the same space', { a: name(nodes[0]), b: name(nodes[1]) })
    case 'wall-gap':
      return t('A wall stops {length} short of another, which may be why a room is not closed', { length: length('gap') })
    case 'walls-overlap':
      return t('Two walls are drawn over each other for {length}', { length: length('length') })
    case 'opening-not-in-wall':
      return t('{object} is in no wall, so it cuts nothing', { object: name(object) })
    case 'opening-past-wall-end':
      return t('{object} runs {length} past the end of its wall', { object: name(object), length: length('length') })
    case 'openings-overlap':
      return t('{a} and {b} overlap by {length} in their wall', { a: name(nodes[0]), b: name(nodes[1]), length: length('length') })
    case 'fixed-off-wall':
      return t('{object} is beside a wall but not on it: it does not follow the wall', { object: name(object) })
    case 'beside-levels':
      return t('{object} is on the page beside its levels, where no level shows it', { object: name(object) })
    case 'wall-too-tall':
      return t('A wall is {height} high, on a storey of {storey}: was its height typed in another unit?', { height: length('height'), storey: length('storey') })
    case 'object-too-high':
      return t('{object} is {height} above its floor, on a storey of {storey}: was its height typed in another unit?', { object: name(object), height: length('height'), storey: length('storey') })
  }
  return problem.message
}
