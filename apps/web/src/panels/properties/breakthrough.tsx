import type { NodeOf } from '@opencalque/core'
import { registry } from '../../extensions'
import { msg, t } from '../../i18n'
import { Select } from '../../Select'
import { keepToolPlacing, useStore } from '../../store'
import { Sections, type Update } from './FieldRow'
import { fieldsOf } from './fields'

/*
 * The tool of openings and slots (#78), before one is placed: what it places, chosen among every
 * type DIN 1356-1 draws, in a wall, on its face or in a ceiling or a floor, each an object of its
 * own kind, and its sizes, set as on one placed. What is set stays for the next ones, and for the
 * next time the tool is chosen.
 */

/** Each type the tool places: the kind of object, and its Type where the kind has several. */
const TYPES: { kind: string; type?: string; code: string; label: string }[] = [
  { kind: 'arch.slabopening', type: 'Ceiling opening', code: 'DD', label: msg('Ceiling opening') },
  { kind: 'arch.slabopening', type: 'Ceiling slot, underside', code: 'DSu', label: msg('Ceiling slot, underside') },
  { kind: 'arch.slabopening', type: 'Ceiling slot, top', code: 'DSo', label: msg('Ceiling slot, top') },
  { kind: 'arch.slabopening', type: 'Floor opening', code: 'BD', label: msg('Floor opening') },
  { kind: 'arch.slabopening', type: 'Floor slot', code: 'BS', label: msg('Floor slot') },
  { kind: 'arch.slabopening', type: 'Floor pit', code: 'Sch', label: msg('Floor pit') },
  { kind: 'arch.slabopening', type: 'Floor channel', code: 'BK', label: msg('Floor channel') },
  { kind: 'arch.slabopening', type: 'Foundation opening', code: 'FD', label: msg('Foundation opening') },
  { kind: 'arch.wallopening', code: 'WD', label: msg('Wall opening') },
  { kind: 'arch.wallslot', code: 'WS', label: msg('Wall slot') },
]
const valueOf = (one: { kind: string; type?: string }) => (one.type ? `${one.kind}|${one.type}` : one.kind)

export function PlacingBreakthrough() {
  const scope = useStore((s) => s.scope)
  const placing = useStore((s) => s.placing)
  const doc = useStore((s) => s.doc)
  if (placing?.type !== 'parametric') return null
  const kind = registry.parametric.get(placing.kind)
  if (!kind) return null
  const props = placing.props ?? {}
  const chosen = TYPES.find((one) => one.kind === placing.kind && (!one.type || one.type === (props.type ?? 'Ceiling opening'))) ?? TYPES[0]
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
        extras={[
          {
            title: section,
            before: (
              <label className="field">
                <span>{t('Type')}</span>
                <Select value={valueOf(chosen)} onChange={choose} options={TYPES.map((one) => ({ value: valueOf(one), label: `${one.code} · ${t(one.label)}` }))} />
              </label>
            ),
          },
        ]}
      />
      <p className="hint">{t('Its number is given as it is placed, and changed as its name. The table Openings, from the object library, lists them all.')}</p>
    </>
  )
}
