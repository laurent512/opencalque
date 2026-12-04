import { MOST_ROWS, propsInPlace, resolveParams, rowsOf, type Document, type Node, type ParamDef, type ParamRow } from '@opencalque/core'
import { GripVertical, Plus, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { t } from '../../i18n'
import { registry } from '../../extensions'
import { betweenRows, useRowDrag, type Drop } from '../../rowDrag'
import { Select } from '../../Select'
import { Field, IconButton } from '../../ui'
import { formatLength } from '../../units'
import { paramOptions, type FieldSpec } from './fields'

/*
 * A list parameter of a parametric object in the Properties panel (`ParamDef` of type 'list'): one
 * line for each row, its fields side by side under their names, dragged by its grip to another
 * place and taken out by its cross; one more added by the + at the end of the names, at the end of
 * the list. A list of rows that stand one over the other (`upward`: a tall unit's sections) shows
 * them as they stand, the top one first, so a row added there is on top. A field the kind works out
 * for a row (`auto`: a filler's height) is shown as it is laid out (`laid`), not to be typed; when
 * the row stops being so, it keeps that value, unless the choice made says what it becomes (`sets`:
 * a section chosen is made its usual height). A list with no rows of its own shows those it stands
 * for (`emptyAs`), and the first change makes them its own. Rows that stand one over the other are
 * shown as a picture of them instead (`StackField`).
 */

/** How wide each field of a row is: a choice takes what the others leave, a length a number with its unit, any other number a short one. */
const widthOf = (item: ParamDef) => (item.type === 'string' && item.options ? 'minmax(0, 1fr)' : item.type === 'number' ? (item.unit === 'length' ? '78px' : '44px') : 'auto')

/**
 * The rows of a list with the `i`-th given `value` for its field `key`: what was worked out for it
 * and no longer is (`auto`) keeps the value it had (`laid`), or its default when that was nothing;
 * a choice made gives it what goes with it (`sets`: another section its usual height).
 */
export function changedRows(items: ParamDef[], rows: ParamRow[], laid: ParamRow[], i: number, key: string, value: ParamRow[string]): ParamRow[] {
  const next: ParamRow = { ...rows[i], [key]: value }
  for (const item of items) {
    const was = laid[i]?.[item.key]
    if (item.auto?.(rows[i]) && !item.auto(next)) next[item.key] = typeof was === 'number' && was > 0 ? was : (item.default as ParamRow[string])
  }
  const chosen = items.find((item) => item.key === key)
  if (chosen?.sets && typeof value === 'string' && value !== rows[i][key]) Object.assign(next, chosen.sets(value))
  return rows.map((row, j) => (j === i ? next : row))
}

export function ListField({ node, doc, field, mixed, commit }: { node: Node; doc: Document; field: FieldSpec; mixed: boolean; commit: (rows: ParamRow[]) => void }) {
  const param = field.list!
  const kind = node.type === 'parametric' ? registry.parametric.get(node.kind) : undefined
  if (!kind || node.type !== 'parametric') return null
  // As it stands where it is: a unit up to the ceiling as high as its wall.
  const props = propsInPlace(doc, node, registry)
  const rows = rowsOf(param, props)
  const laid = param.laid?.(props) ?? rows
  const items = param.items ?? []
  const most = Math.max(0, param.most ?? MOST_ROWS)
  const upward = !!param.upward
  // The rows by their place in the list as it is shown: the indexes of the rows, the top one first for rows that stand.
  const shown = rows.map((_, i) => i)
  if (upward) shown.reverse()
  const columns = `12px ${items.map(widthOf).join(' ')} 20px`
  const change = (i: number, key: string, value: ParamRow[string]) => commit(changedRows(items, rows, laid, i, key, value))
  /** The row `from` put before the one shown at `at` (after the last when `at` is their count). */
  const move = (from: number, at: number) => {
    const before = shown.slice(0, at).filter((i) => i !== from).length
    const rest = shown.filter((i) => i !== from)
    rest.splice(before, 0, from)
    if (upward) rest.reverse()
    if (rest.some((i, k) => i !== k)) commit(rest.map((i) => rows[i]))
  }
  // Rows are dropped only among those of the same list of the same object.
  const list = `${node.id} ${field.path}`
  return (
    <div className="list-field" role="group" aria-label={t(field.label)} onDragEnter={betweenRows(list)} onDragOver={betweenRows(list)}>
      {mixed && <p className="hint">{t('Mixed')}</p>}
      <div className="list-head" style={{ gridTemplateColumns: columns }}>
        <span />
        {items.map((item) => (
          <span key={item.key} aria-hidden="true">
            {t(item.label)}
          </span>
        ))}
        <IconButton title={param.adding ? t(param.adding) : t('Add')} disabled={rows.length >= most} onClick={() => commit([...rows, resolveParams(items, {}) as ParamRow])}>
          <Plus size={13} />
        </IconButton>
      </div>
      <div className="list-rows">
        {shown.map((i, at) => {
          const row = rows[i]
          return (
            <ListRow key={i} list={list} i={i} at={at} shown={shown} move={move} columns={columns}>
              {items.map((item) =>
                !(item.shown?.(row) ?? true) ? (
                  <span key={item.key} />
                ) : item.auto?.(row) ? (
                  <span key={item.key} className="list-auto" title={t('What the others leave')}>
                    {item.unit === 'length' ? formatLength(Number(laid[i]?.[item.key]) || 0) : String(laid[i]?.[item.key] ?? '')}
                  </span>
                ) : (
                  <RowField key={item.key} item={item} props={props} value={row[item.key]} onChange={(value) => change(i, item.key, value)} />
                ),
              )}
              {/* The last row stays: with none, the list would stand for others again. */}
              <IconButton title={t('Remove')} disabled={rows.length <= 1} onClick={() => commit(rows.filter((_, j) => j !== i))}>
                <X size={12} />
              </IconButton>
            </ListRow>
          )
        })}
      </div>
    </div>
  )
}

/**
 * A row of the list, shown at `at` among them (`shown`), dragged by its grip to another place as the
 * rows of Structure are (`useRowDrag`), and only while its grip is held, so that its fields stay to
 * type and pick in: dropped on a row's upper half, it goes before it, on its lower half after it.
 * Next to where it is, it would stay there, and no line says it would go.
 */
function ListRow({ list, i, at, shown, move, columns, children }: { list: string; i: number; at: number; shown: number[]; move: (from: number, at: number) => void; columns: string; children: ReactNode }) {
  const [held, setHeld] = useState(false)
  const placeOf = (where: Drop) => (where === 'above' ? at : at + 1)
  const { drop, lifted, handlers } = useRowDrag({
    list,
    id: String(i),
    draggable: held,
    take: () => [String(i)],
    place: ([from], where) => move(Number(from), placeOf(where)),
    still: ([from], where) => {
      const was = shown.indexOf(Number(from))
      return placeOf(where) === was || placeOf(where) === was + 1
    },
  })
  return (
    <div
      className={`list-row${lifted ? ' dragged' : ''}${drop ? ` drop-${drop}` : ''}`}
      style={{ gridTemplateColumns: columns }}
      {...handlers}
      onDragEnd={() => {
        handlers.onDragEnd()
        setHeld(false)
      }}
    >
      <span className="list-grip" title={t('Drag to move it')} onPointerDown={() => setHeld(true)} onPointerUp={() => setHeld(false)}>
        <GripVertical size={13} />
      </span>
      {children}
    </div>
  )
}

/**
 * One field of a row, named by the heading over it: a choice (of those its kind offers for the
 * object, `props`, and what the row has), a number (a length in the user's unit), or yes or no.
 */
function RowField({ item, props, value, onChange }: { item: ParamDef; props: Record<string, any>; value: ParamRow[string] | undefined; onChange: (value: ParamRow[string]) => void }) {
  if (item.type === 'string' && item.options) {
    const options = paramOptions(item, props, value ?? item.default)!
    return <Select aria-label={t(item.label)} value={String(value ?? item.default)} onChange={(chosen) => chosen && onChange(chosen)} options={options.map((option) => ({ value: option.value, label: t(option.label) }))} />
  }
  if (item.type === 'boolean') return <input type="checkbox" aria-label={t(item.label)} title={t(item.label)} checked={value === true} onChange={(e) => onChange(e.target.checked)} />
  return (
    <Field
      label={t(item.label)}
      numeric={item.type === 'number'}
      length={item.unit === 'length'}
      min={item.type === 'number' ? 0 : undefined}
      value={(value as string | number | undefined) ?? ''}
      onCommit={(next) => onChange(next ?? (item.type === 'number' ? 0 : ''))}
    />
  )
}
