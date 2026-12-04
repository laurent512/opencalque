/*
 * Kinds of the built-in extension folded into another (format 14, 2.13): the sink, the hob and the
 * dishwasher are a base unit ("meuble bas", `arch.baseunit`) with a sink or a hob on its worktop, or
 * a dishwasher behind its front, so that one is turned into another by a choice, and units side by
 * side are changed together. A drawing of an older version has its sinks, hobs and dishwashers made
 * base units as it opens (`MIGRATIONS`), and an operation that still adds one, from a script written
 * before or an agent, adds the base unit instead (`applyEdit`): either draws as it was drawn.
 */

/** The kind the sink, the hob and the dishwasher are now. */
export const BASE_UNIT = 'arch.baseunit'

type Props = Record<string, unknown>

const isPlain = (value: unknown): value is Props => typeof value === 'object' && value !== null && !Array.isArray(value)
const numberOr = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)
const choiceOr = (value: unknown, options: string[], fallback: string) => (typeof value === 'string' && options.includes(value) ? value : fallback)

/** What a former kind's own parameters meant nothing to it that mean something to a base unit: left out, so that one a script set by mistake does not change what it draws. */
const STRAY = ['height', 'worktop', 'top', 'fronts', 'drawers', 'sinkWidth', 'hobWidth', 'align', 'inset']

/** The parameters of a base unit that draw what a former kind drew with `props`. */
const FORMER: Record<string, (props: Props) => Props> = {
  // A sink as wide as its unit, its bowls laid in it as before; under it what its Below said (`fronts`), its doors two unless it said.
  'arch.sink': (props) => {
    const { below, ...rest } = withoutStray(props)
    const width = numberOr(props.width, 800)
    return { ...rest, width, top: 'Sink', sinkWidth: width, fronts: choiceOr(below, ['Doors', 'Drawers', 'None'], 'Doors'), doors: numberOr(props.doors, 2) }
  },
  // A hob whose glass was inset 25 mm from the sides of its unit; under it what its Below said, a door two leaves from 60 cm, hinged as a base unit's is by default.
  'arch.hob': (props) => {
    const { below, hinge: _, doors: __, ...rest } = withoutStray(props)
    const width = numberOr(props.width, 600)
    return { ...rest, width, top: 'Hob', hobWidth: Math.max(1, width - 50), fronts: choiceOr(below, ['Doors', 'Drawers', 'Door and drawer', 'Oven', 'None'], 'Oven'), doors: width > 600 ? 2 : 1 }
  },
  // A dishwasher under the worktop, which said its own height and whether it had a worktop.
  'arch.dishwasher': (props) => {
    const { sections: _, doors: __, hinge: ___, ...rest } = withoutStray(props, ['height', 'worktop'])
    return { ...rest, fronts: 'Dishwasher' }
  },
}

function withoutStray(props: Props, keep: string[] = []): Props {
  const out = { ...props }
  for (const key of STRAY) if (!keep.includes(key)) delete out[key]
  return out
}

/** Whether `kind` is one folded into the base unit. */
export const isFormerKind = (kind: unknown): kind is string => typeof kind === 'string' && kind in FORMER

/** A parametric object of a former kind as the base unit that draws it: its kind and its parameters. */
export function asBaseUnit(kind: string, props: unknown): { kind: string; props: Props } {
  return { kind: BASE_UNIT, props: FORMER[kind](isPlain(props) ? props : {}) }
}

/**
 * A node, as plain JSON, made a base unit when it is a parametric object of a former kind; else
 * itself. What it is apart from its kind and its parameters is kept.
 */
export function withCurrentKind<T>(node: T): T {
  if (!isPlain(node) || node.type !== 'parametric' || !isFormerKind(node.kind)) return node
  return { ...node, ...asBaseUnit(node.kind, node.props) } as T
}

/**
 * Whether a base unit holds what format 13 drew otherwise or not at all: a sink or a hob on it, a
 * dishwasher behind its front, a worktop over nothing. A drawing with one is written as 14, which
 * 2.12 and earlier refuse rather than draw a plain unit (`serializeDocument`).
 */
export function baseUnitOf14(node: { type?: unknown; kind?: unknown; props?: unknown }): boolean {
  if (node.type !== 'parametric' || node.kind !== BASE_UNIT || !isPlain(node.props)) return false
  const { top, fronts, sections } = node.props
  return top === 'Sink' || top === 'Hob' || fronts === 'Dishwasher' || fronts === 'None' || (Array.isArray(sections) && sections.some((row) => isPlain(row) && row.type === 'Dishwasher'))
}
