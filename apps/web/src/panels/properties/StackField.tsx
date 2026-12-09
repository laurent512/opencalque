import { MOST_ROWS, propsInPlace, resolveParams, rowsOf, type Document, type Node, type ParamDef, type ParamRow } from '@opencalque/core'
import { CopyCheck, GripVertical, Plus, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { t } from '../../i18n'
import { registry } from '../../extensions'
import { betweenRows, useRowDrag, type Drop } from '../../rowDrag'
import { Select } from '../../Select'
import { Field, IconButton, OneOf, YesNo } from '../../ui'
import { formatLength, formatNumber } from '../../units'
import { paramOptions, type FieldSpec } from './fields'
import { changedRows } from './ListField'

/*
 * A list of rows that stand one over the other (`upward`: a kitchen unit's sections) in the
 * Properties panel, as a picture of them: a block for each, as high as it is laid out (`laid`), the
 * last at the top, saying what it is and how high, or "auto" for one that shares what the others
 * leave. Each is dragged to another place among them (by its grip, on its left, or anywhere on it),
 * and taken out by its bin, on its right (but the last). A block clicked is the one edited under the picture, its
 * fields one under the other, those that spread (`spreads`: a door's hinge, its handle's height)
 * with a button that gives their value to every row that shows them, in one step; a list of what
 * may be added, over the picture, puts a row on top. A
 * list with no rows of its own shows those it stands for (`emptyAs`), and the first change makes
 * them its own.
 */

/** The least a block is drawn, in pixels, and what the whole stack is: a short one stays legible, a tall one fits the panel. */
const LEAST_BLOCK = 20
const STACK_HIGH = 168

export function StackField({ node, doc, field, mixed, commit }: { node: Node; doc: Document; field: FieldSpec; mixed: boolean; commit: (rows: ParamRow[]) => void }) {
  const param = field.list!
  // The block picked, for the object it was picked on.
  const [picked, setPicked] = useState<{ id: string; at: number } | null>(null)
  const kind = node.type === 'parametric' ? registry.parametric.get(node.kind) : undefined
  if (!kind || node.type !== 'parametric') return null
  // As it stands where it is: a unit up to the ceiling as high as its wall.
  const props = propsInPlace(doc, node, registry)
  const rows = rowsOf(param, props)
  const laid = param.laid?.(props) ?? rows
  const items = param.items ?? []
  const [kindItem, heightItem] = [items.find((item) => item.options), items.find((item) => item.type === 'number' && item.unit === 'length')]
  const most = Math.max(0, param.most ?? MOST_ROWS)
  const at = picked?.id === node.id && picked.at < rows.length ? picked.at : null
  const pick = (i: number | null) => setPicked(i === null ? null : { id: node.id, at: i })
  const heightOf = (i: number) => Math.max(0, Number(heightItem ? laid[i]?.[heightItem.key] : 0) || 0)
  const total = rows.reduce((sum, _, i) => sum + heightOf(i), 0)
  const nameOf = (row: ParamRow) => {
    if (!kindItem) return ''
    const value = String(row[kindItem.key] ?? kindItem.default)
    return t(paramOptions(kindItem)?.find((option) => option.value === value)?.label ?? value)
  }
  // What it says of its height: "auto" when it shares what the others leave, else its height.
  const shared = (row: ParamRow) => !!heightItem && (heightItem.auto?.(row) || !(Number(row[heightItem.key]) > 0))
  const said = (i: number) => (shared(rows[i]) ? `${t('auto')} · ${formatLength(heightOf(i))}` : formatLength(heightOf(i)))
  const change = (i: number, key: string, value: ParamRow[string]) => commit(changedRows(items, rows, laid, i, key, value))
  /** The rows with the field `item` of the row `i` given to every row that shows it; null when they all have it already. */
  const spread = (i: number, item: ParamDef): ParamRow[] | null => {
    const value = rows[i][item.key] ?? item.default
    const takes = (row: ParamRow) => (item.shown?.(row) ?? true) && (row[item.key] ?? item.default) !== value
    return rows.some(takes) ? rows.map((row) => (takes(row) ? { ...row, [item.key]: value as ParamRow[string] } : row)) : null
  }
  const order = rows.map((_, i) => i).reverse()
  // Blocks are dropped only among those of the same list of the same object.
  const list = `${node.id} ${field.path}`
  /** The row `from` put before the block shown at `place` (under the last when `place` is their count); the row picked stays picked. */
  const move = (from: number, place: number) => {
    const before = order.slice(0, place).filter((i) => i !== from).length
    const shown = order.filter((i) => i !== from)
    shown.splice(before, 0, from)
    const next = shown.reverse()
    if (next.every((i, k) => i === k)) return
    commit(next.map((i) => rows[i]))
    if (at !== null) pick(next.indexOf(at))
  }
  const remove = (i: number) => {
    commit(rows.filter((_, j) => j !== i))
    pick(at === null || at === i ? null : at > i ? at - 1 : at)
  }
  const add = (value: string) => {
    if (!kindItem || rows.length >= most) return
    const row = resolveParams(items, { [kindItem.key]: value, ...(kindItem.sets?.(value) ?? {}) }) as ParamRow
    commit([...rows, row])
    pick(rows.length)
  }
  const offered = kindItem ? (paramOptions(kindItem, props) ?? []) : []
  const adding = param.adding ? t(param.adding) : t('Add')
  return (
    <div className="stack-field" role="group" aria-label={t(field.label)}>
      {mixed && <p className="hint">{t('Mixed')}</p>}
      {kindItem && rows.length < most && (
        // Added on top of what stands, so asked for over it; moved down from there.
        <div className="stack-head">
          <Select
            className="stack-add"
            value=""
            icon={
              <span className="stack-add-label">
                <Plus size={12} />
                {adding}
              </span>
            }
            aria-label={adding}
            onChange={(value) => value && add(value)} options={offered.map((option) => ({ value: option.value, label: t(option.label) }))}
          />
        </div>
      )}
      <div className="stack-picture" style={{ height: Math.max(STACK_HIGH, rows.length * LEAST_BLOCK) }} onDragEnter={betweenRows(list)} onDragOver={betweenRows(list)}>
        {order.map((i, place) => (
          <StackBlock
            key={i}
            list={list}
            i={i}
            place={place}
            order={order}
            move={move}
            className={`stack-block${at === i ? ' picked' : ''}${heightOf(i) === 0 ? ' empty' : ''}${shared(rows[i]) ? ' shared' : ''}`}
            grow={total > 0 ? heightOf(i) / total : 1}
          >
            <span className="stack-grip" title={t('Drag to move it')}>
              <GripVertical size={12} />
            </span>
            <button type="button" className="stack-pick" aria-pressed={at === i} title={`${nameOf(rows[i])} · ${said(i)}`} onClick={() => pick(at === i ? null : i)}>
              <span className="stack-name">{nameOf(rows[i])}</span>
              <span className="stack-height">{said(i)}</span>
            </button>
            {/* The last row stays: with none, the list would stand for others again. */}
            <IconButton title={t('Remove')} disabled={rows.length <= 1} onClick={() => remove(i)}>
              <Trash2 size={12} />
            </IconButton>
          </StackBlock>
        ))}
      </div>
      {at !== null && (
        <div className="stack-row" role="group" aria-label={nameOf(rows[at])}>
          {(() => {
            const shown = items.filter((item) => item.shown?.(rows[at]) ?? true)
            /** Whether the field `i` is set in under the one before it (`under`: a handle's height under its kind), drawn with it. */
            const nested = (i: number) => !!shown[i].under && shown[i - 1]?.key === shown[i].under
            /** A field, with the one set in under it (`below`), or itself set in under another (`bare`: no name, no row of its own). */
            const field = (item: ParamDef, below?: ReactNode, bare?: boolean) => {
              // Offered only when some row has another value: else it would do nothing.
              const spreadRows = item.spreads ? spread(at, item) : null
              return (
                <StackItem key={item.key} item={item} props={props} row={rows[at]} laid={laid[at]} below={below} bare={bare} onChange={(value) => change(at, item.key, value)}>
                  {spreadRows && (
                    <IconButton title={t('Apply to every door')} onClick={() => commit(spreadRows)}>
                      <CopyCheck size={12} />
                    </IconButton>
                  )}
                </StackItem>
              )
            }
            return shown.map((item, i) => (nested(i) ? null : field(item, i + 1 < shown.length && nested(i + 1) ? field(shown[i + 1], undefined, true) : undefined)))
          })()}
        </div>
      )}
    </div>
  )
}

/**
 * A block of the picture, shown at `place` among them (`order`, the top first), dragged anywhere on
 * itself to another place as the rows of Structure are (`useRowDrag`): dropped on a block's upper
 * half, it goes over it, on its lower half under it. Next to where it is, it would stay there, and
 * no line says it would go.
 */
function StackBlock({ list, i, place, order, move, className, grow, children }: { list: string; i: number; place: number; order: number[]; move: (from: number, place: number) => void; className: string; grow: number; children: ReactNode }) {
  const placeOf = (where: Drop) => (where === 'above' ? place : place + 1)
  const { drop, lifted, handlers } = useRowDrag({
    list,
    id: String(i),
    take: () => [String(i)],
    place: ([from], where) => move(Number(from), placeOf(where)),
    still: ([from], where) => {
      const shown = order.indexOf(Number(from))
      return placeOf(where) === shown || placeOf(where) === shown + 1
    },
  })
  return (
    <div className={`${className}${lifted ? ' dragged' : ''}${drop ? ` drop-${drop}` : ''}`} style={{ flexGrow: grow }} {...handlers}>
      {children}
    </div>
  )
}

/**
 * One field of the row picked, under its name: a choice of a few words as buttons side by side, of
 * more as a list (of those its kind offers for the object, `props`, and what the row has); a number,
 * which 0 leaves to the kind ("auto": a section that shares what is left, a door with the leaves of
 * its unit), or worked out (`auto`) shown as it is laid out; yes or no. A choice or a yes or no
 * has `children` after it (the button that spreads it). A choice of a few words may have the field
 * set in under it (`below`: `under`, a handle's height under its kind) on a line of its own beneath
 * its buttons, in the same column, which is drawn `bare`, without a name: it is said once, over both.
 */
function StackItem({ item, props, row, laid, below, bare, onChange, children }: { item: ParamDef; props: Record<string, any>; row: ParamRow; laid: ParamRow | undefined; below?: ReactNode; bare?: boolean; onChange: (value: ParamRow[string]) => void; children?: ReactNode }) {
  const value = row[item.key] ?? (item.default as ParamRow[string])
  const label = t(item.label)
  if (item.type === 'string' && item.options) {
    const options = paramOptions(item, props, value)!
    if (options.length <= 3) {
      const line = (
        <>
          <OneOf label={label} value={String(value)} onChange={onChange} options={options.map((option) => ({ value: option.value, word: t(option.label), title: t(option.label) }))} />
          {children}
        </>
      )
      if (bare) return <div className="stack-line">{line}</div>
      return (
        <div className="field">
          <span>{label}</span>
          {below ? (
            <div className="stack-lines">
              <div className="stack-line">{line}</div>
              {below}
            </div>
          ) : (
            line
          )}
        </div>
      )
    }
    return (
      <label className="field">
        <span>{label}</span>
        <Select aria-label={label} value={String(value)} onChange={(chosen) => chosen && onChange(chosen)} options={options.map((option) => ({ value: option.value, label: t(option.label) }))} />
        {children}
      </label>
    )
  }
  if (item.type === 'boolean') {
    return (
      <div className="field">
        <span>{label}</span>
        <YesNo value={value === true} label={label} onChange={onChange} />
        {children}
      </div>
    )
  }
  const worked = Number(laid?.[item.key]) || 0
  if (item.auto?.(row)) {
    return (
      <label className="field">
        <span>{label}</span>
        <output title={t('What the others leave')}>{`${t('auto')} · ${item.unit === 'length' ? formatLength(worked) : worked}`}</output>
      </label>
    )
  }
  const own = Number(value) || 0
  return (
    <Field
      label={label}
      numeric={item.type === 'number'}
      length={item.unit === 'length'}
      min={0}
      optional
      // Its box says its unit: the height it shares, as a number.
      placeholder={item.unit === 'length' && worked > 0 ? `${t('auto')} · ${formatNumber(worked)}` : t('auto')}
      value={own > 0 ? own : ''}
      onCommit={(next) => onChange(typeof next === 'number' && next > 0 ? next : 0)}
    />
  )
}
