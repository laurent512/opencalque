import type { NodeOf } from '@opencalque/core'
import { registry } from '../../extensions'
import { msg, t } from '../../i18n'
import { Select } from '../../Select'
import { keepToolPlacing, useStore, type Placing } from '../../store'
import { Sections, type Update } from './FieldRow'
import { fieldsOf } from './fields'

/*
 * The tools of openings and slots (#78), before one is placed: what each places, chosen among the
 * types DIN 1356-1 draws, each an object of its own kind, and its sizes, set as on one placed. What
 * is set stays for the next ones, and for the next time the tool is chosen.
 *
 * DIN puts what goes through and what is only cut in together; the editor does not (#131, the owner's
 * choice): Opening (Réservation) places what goes through, in a wall or a slab; Slot (Saignée) what is
 * cut in without going through, in the face of a wall or in a slab (a slot, a channel, a pit).
 */

export type OpeningTool = 'breakthrough' | 'slot'
export const OPENING_TOOLS: readonly string[] = ['breakthrough', 'slot']

/**
 * Where what the tool places goes, chosen in the bar above the tools as the way dimensions are
 * drawn is (#131): in a wall (clicked in it, or beside it on its face), or in a slab, drawn by two
 * corners. The Type, in Properties, lists those of the tool in that place.
 */
export type OpeningMode = 'wall' | 'slab'

/** Each type the tools place: the tool, the place, the kind of object, and its Type where the kind has several. */
const TYPES: { tool: OpeningTool; mode: OpeningMode; kind: string; type?: string; code: string; label: string }[] = [
  { tool: 'breakthrough', mode: 'wall', kind: 'arch.wallopening', code: 'WD', label: msg('Wall opening') },
  { tool: 'breakthrough', mode: 'slab', kind: 'arch.slabopening', type: 'Ceiling opening', code: 'DD', label: msg('Ceiling opening') },
  { tool: 'breakthrough', mode: 'slab', kind: 'arch.slabopening', type: 'Floor opening', code: 'BD', label: msg('Floor opening') },
  { tool: 'breakthrough', mode: 'slab', kind: 'arch.slabopening', type: 'Foundation opening', code: 'FD', label: msg('Foundation opening') },
  { tool: 'slot', mode: 'wall', kind: 'arch.wallslot', code: 'WS', label: msg('Wall slot') },
  { tool: 'slot', mode: 'slab', kind: 'arch.slabopening', type: 'Ceiling slot, underside', code: 'DSu', label: msg('Ceiling slot, underside') },
  { tool: 'slot', mode: 'slab', kind: 'arch.slabopening', type: 'Ceiling slot, top', code: 'DSo', label: msg('Ceiling slot, top') },
  { tool: 'slot', mode: 'slab', kind: 'arch.slabopening', type: 'Floor slot', code: 'BS', label: msg('Floor slot') },
  { tool: 'slot', mode: 'slab', kind: 'arch.slabopening', type: 'Floor channel', code: 'BK', label: msg('Floor channel') },
  { tool: 'slot', mode: 'slab', kind: 'arch.slabopening', type: 'Floor pit', code: 'Sch', label: msg('Floor pit') },
]
const valueOf = (one: { kind: string; type?: string }) => (one.type ? `${one.kind}|${one.type}` : one.kind)

export const openingModeOf = (placing: Placing | null): OpeningMode => (placing?.type === 'parametric' && (placing.kind === 'arch.wallopening' || placing.kind === 'arch.wallslot') ? 'wall' : 'slab')
/** What each mode of each tool was last set to, given back when it is chosen again: each keeps its own type and sizes. */
const lastOf: Partial<Record<string, Placing>> = {}

export function chooseOpeningMode(mode: OpeningMode): void {
  const { placing, tool } = useStore.getState()
  if (placing) lastOf[`${tool}|${openingModeOf(placing)}`] = placing
  const first = TYPES.find((one) => one.tool === tool && one.mode === mode)
  if (!first) return
  keepToolPlacing(lastOf[`${tool}|${mode}`] ?? { type: 'parametric', kind: first.kind, props: first.type ? { type: first.type } : {} })
}

export function PlacingBreakthrough() {
  const scope = useStore((s) => s.scope)
  const placing = useStore((s) => s.placing)
  const doc = useStore((s) => s.doc)
  if (placing?.type !== 'parametric') return null
  const kind = registry.parametric.get(placing.kind)
  if (!kind) return null
  const props = placing.props ?? {}
  const tool = useStore.getState().tool
  const mode = openingModeOf(placing)
  // Only the types of the tool in the place chosen in the bar; none to choose where it has one.
  const types = TYPES.filter((one) => one.tool === tool && one.mode === mode)
  const chosen = types.find((one) => one.kind === placing.kind && (!one.type || one.type === (props.type ?? 'Ceiling opening'))) ?? types[0] ?? TYPES[0]
  // It is not in the drawing yet: its fields are read from what it would be, and write to the tool. Its Type is the list above them.
  const node = { id: 'placing', type: 'parametric', kind: kind.kind, props, x: 0, y: 0, parent: scope, order: 'a0' } as NodeOf<'parametric'>
  const fields = fieldsOf(node, doc).filter((field) => field.path.startsWith('props.') && field.path !== 'props.type' && !field.get && !field.set)
  const update: Update = (patch) => keepToolPlacing({ ...placing, props: (patch(node).props as Record<string, unknown> | null) ?? {} })
  const choose = (value: string) => {
    const one = TYPES.find((type) => valueOf(type) === value)
    if (!one) return
    // The sizes typed stay, where the kind they go to takes them.
    const kept = Object.fromEntries(Object.entries(props).filter(([key]) => key !== 'type' && registry.parametric.get(one.kind)?.params.some((param) => param.key === key)))
    keepToolPlacing({ type: 'parametric', kind: one.kind, props: { ...kept, ...(one.type ? { type: one.type } : {}) } })
  }
  // Its Type goes first under the heading of its own fields, the kind's name.
  const section = fields.find((field) => field.section === kind.label)?.section ?? kind.label
  return (
    <>
      <Sections
        node={node}
        fields={fields}
        update={update}
        extras={
          types.length > 1
            ? [
                {
                  title: section,
                  before: (
                    <label className="field">
                      <span>{t('Type')}</span>
                      <Select value={valueOf(chosen)} onChange={choose} options={types.map((one) => ({ value: valueOf(one), label: `${one.code} · ${t(one.label)}` }))} />
                    </label>
                  ),
                },
              ]
            : []
        }
      />
      <p className="hint">{t('Its number is given as it is placed, and changed as its name. The table Openings, from the object library, lists them all.')}</p>
    </>
  )
}
