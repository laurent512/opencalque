import { type Node, layersOf, modifierKind, modifierKinds, modifierParams, resolveColor, type Modifier } from '@opencalque/core'
import { ArrowDown, ArrowUp, Eye, EyeOff, Trash2 } from 'lucide-react'
import { addModifier } from '../../actions'
import { msg, t } from '../../i18n'
import { registry, useExtensions } from '../../extensions'
import { apply, useStore } from '../../store'
import { LayerMark } from '../../LayerChoice'
import { Field, FieldPair, IconButton, Section, YesNo } from '../../ui'
import { Select } from '../../Select'
import { nameOf } from '../../FillChoice'

/* The Modifiers section: the modifiers of the selected object, in order, each with its parameters. */

/** Texts of the built-in modifier kinds, listed here so that they get translated like the rest. */
export const MODIFIER_TEXTS = [
  msg('Crop'),
  msg('Shows only the part inside a rectangle.'),
  msg('Hatch'),
  msg('Covers closed shapes with a pattern: lines, materials, floor boards or tiles.'),
  msg('Pattern'),
  msg('Spacing'),
  msg('Repeat'),
  msg('Draws copies at a steady step: in a row, or in rows and columns.'),
  msg('Across'),
  msg('Step across'),
  msg('Rows'),
  msg('Step down'),
  msg('Layers'),
  msg('Shows or hides layers in this view only; the others are shown as on the plan.'),
]

/** What is a view of the plan, which a Layers modifier can be given. */
export const isView = (node: Node): boolean => node.type === 'elevation' || node.type === 'camera' || node.type === 'planview'

/**
 * The layers of a view (a Layers modifier): each with the eye of how the view shows it, as on the
 * plan until it is set otherwise here. Set back to what the plan does, it is no longer stored.
 */
function ViewLayers({ modifier, change }: { modifier: Modifier; change: (patch: Partial<Modifier>) => void }) {
  const doc = useStore((s) => s.doc)
  const set = (modifier.params?.layers ?? {}) as Record<string, unknown>
  return (
    <div className="view-layers">
      {layersOf(doc).map((layer) => {
        const onPlan = layer.visible !== false
        const own = typeof set[layer.id] === 'boolean' ? (set[layer.id] as boolean) : undefined
        const shown = own ?? onPlan
        const toggle = () => {
          const { [layer.id]: _, ...rest } = set
          // Only what differs from the plan is kept.
          const layers = !shown === onPlan ? rest : { ...rest, [layer.id]: !shown }
          change({ params: { ...modifier.params, layers } })
        }
        return (
          <div key={layer.id} className={`field view-layer${own === undefined ? '' : ' own'}${shown ? '' : ' off'}`}>
            <LayerMark color={resolveColor(doc, layer.color)} />
            <span title={own === undefined ? t('As on the plan') : t('Set in this view')}>{layer.name}</span>
            <IconButton title={shown ? t('Hide in this view') : t('Show in this view')} onClick={toggle}>
              {shown ? <Eye size={13} /> : <EyeOff size={13} />}
            </IconButton>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The modifiers of the selected object: changes to how it is drawn that leave the object itself
 * alone. They apply from the top of the list down, each to the result of the one above.
 */
export function ModifierStack({ node }: { node: Node }) {
  // Read so the kinds on offer follow extensions being installed or removed.
  useExtensions((s) => s.version)
  const list = node.modifiers ?? []
  const set = (next: Modifier[]) => apply([{ op: 'update_node', id: node.id, patch: { modifiers: next.length > 0 ? next : null } }])
  const change = (index: number, patch: Partial<Modifier>) => set(list.map((m, i) => (i === index ? { ...m, ...patch } : m)))
  const swap = (a: number, b: number) => set(list.map((m, i) => (i === a ? list[b] : i === b ? list[a] : m)))
  return (
    <Section
      title={t('Modifiers')}
      action={
        <Select
          className="section-add"
          aria-label={t('Add a modifier')}
          value=""
          placeholder={t('Add…')}
          onChange={addModifier}
          options={modifierKinds(registry)
            .filter((kind) => (kind.views ? isView(node) && !list.some((m) => m.type === kind.type) : true))
            .map((kind) => ({ value: kind.type, label: t(kind.label), title: kind.description && t(kind.description) }))}
        />
      }
    >
      {list.map((modifier, index) => {
        const kind = modifierKind(registry, modifier.type)
        const params = kind ? modifierParams(kind, modifier.params) : {}
        const frame = modifier.frame ?? { x: 0, y: 0 }
        const on = modifier.enabled !== false
        return (
          <div key={index} className={`modifier${on ? '' : ' off'}`}>
            <div className="field">
              <strong title={kind?.description && t(kind.description)}>{kind ? t(kind.label) : modifier.type}</strong>
              <IconButton title={on ? t('Switch off') : t('Switch on')} onClick={() => change(index, { enabled: !on })}>
                {on ? <Eye size={13} /> : <EyeOff size={13} />}
              </IconButton>
              {/* A view's layers are read before anything is drawn, wherever they are in the list. */}
              <IconButton title={t('Move up')} onClick={() => swap(index, index - 1)} disabled={index === 0 || !!kind?.views}>
                <ArrowUp size={13} />
              </IconButton>
              <IconButton title={t('Move down')} onClick={() => swap(index, index + 1)} disabled={index === list.length - 1 || !!kind?.views}>
                <ArrowDown size={13} />
              </IconButton>
              <IconButton title={t('Remove')} onClick={() => set(list.filter((_, i) => i !== index))}>
                <Trash2 size={13} />
              </IconButton>
            </div>
            {!kind && <p className="hint">{t('This kind of modifier is not installed, so it is skipped. It stays in the drawing.')}</p>}
            {kind?.views && <ViewLayers modifier={modifier} change={(patch) => change(index, patch)} />}
            {kind && !kind.views && (
              <>
                <FieldPair label={t('X, Y')}>
                  <Field label={t('X')} numeric length value={frame.x} onCommit={(x) => change(index, { frame: { ...frame, x } })} />
                  <Field label={t('Y')} numeric length value={frame.y} onCommit={(y) => change(index, { frame: { ...frame, y } })} />
                </FieldPair>
                {kind.params.map((p) =>
                  p.type === 'number' ? (
                    <Field
                      key={p.key}
                      label={t(p.label)}
                      numeric
                      length={p.unit === 'length'}
                      suffix={p.unit === 'angle' ? '°' : undefined}
                      min={p.unit === 'length' ? 1 : undefined}
                      value={params[p.key]}
                      onCommit={(value) => change(index, { params: { ...modifier.params, [p.key]: value } })}
                    />
                  ) : p.options ? (
                    <label key={p.key} className="field">
                      <span>{t(p.label)}</span>
                      <Select value={String(params[p.key])} onChange={(chosen) => change(index, { params: { ...modifier.params, [p.key]: chosen } })} options={p.options.map((option) => ({ value: option, label: p.key === 'pattern' && modifier.type === 'hatch' ? nameOf(option) : t(option) }))} />
                    </label>
                  ) : p.type === 'boolean' ? (
                    <div key={p.key} className="field">
                      <span>{t(p.label)}</span>
                      <YesNo value={params[p.key] === true} label={t(p.label)} onChange={(on) => change(index, { params: { ...modifier.params, [p.key]: on } })} />
                    </div>
                  ) : null,
                )}
              </>
            )}
          </div>
        )
      })}
      {list.length > 1 && <p className="hint">{t('Applied from the top down: each works on the result of the one above it.')}</p>}
    </Section>
  )
}
