import { ChevronDown, ChevronLeft, Copy, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { DEFAULT_MATERIAL, floorDefault, floorMaterialOf, FLOOR_MATERIAL, newId, nodePrimitives, primitiveOutlines, shapesFamily, WALL_FILL, wallDefault, wallMaterialOf, type Document, type Material, type Node, type Op } from '@opencalque/core'
import { registry } from '../extensions'
import { ColorChoice } from '../ColorChoice'
import { FillSwatch, hatchName, HatchPreview, HatchRows, PatternPicture } from '../FillChoice'
import { t, tn } from '../i18n'
import { BUILT_IN, CATEGORY_ORDER, categoryOf, isBuiltIn, materialChoices, materialInOps, materialLook, materialName, shippedMaterial, shippedNotIn, unfilledPatch } from '../materials'
import { Select } from '../Select'
import { useState } from 'react'
import { apply, useSettledDoc, useStore } from '../store'
import { Field, IconButton, Tabs, YesNo } from '../ui'
import { ask, toast } from '../windows'
import { PanelActions, PanelSearch, SearchToggle } from '../panelHead'
import { openMaterial, searchable, useDrill } from './drill'
import { endOfDrag, pressMaterial } from '../materialDrag'

/*
 * The drawing's materials: what its walls and floors are made of. Walls and the floors of rooms
 * refer to one, are drawn in its colour and pattern, and are counted under its name in the tables
 * of quantities. First comes the default material, what walls are made of until they are given
 * another, which is always there. A click on a material shows its settings in the panel, in place
 * of the list: its name, its colour, and its pattern with how the pattern is drawn.
 */

/** How many walls, and floors of rooms, are made of a material: of the defaults, those of none too. */
function usesOf(doc: Document, id: string): { walls: number; floors: number } {
  let walls = 0
  let floors = 0
  for (const node of Object.values(doc.nodes)) {
    if (node.type === 'wall' && wallMaterialOf(doc, node) === id) walls++
    else if (node.type === 'room' && floorMaterialOf(doc, node) === id) floors++
  }
  return { walls, floors }
}

/** What the walls and floors of a material deleted are made of after, chosen in the window that asks: none (walls of the default material) or another. */
function Replacement({ id, onChange }: { id: string; onChange: (id: string) => void }) {
  const doc = useStore((s) => s.doc)
  const [chosen, setChosen] = useState('')
  const others = materialChoices(doc)
    .filter((one) => one.id !== id)
    .map((one) => ({ value: one.id, label: one.name }))
  // What is of none is of the defaults, as they will be once it is gone: a default it was gives way to the built-in one.
  const name = (of: string) => materialName({ id: of, name: materialLook(doc, of)?.name ?? '' })
  const walls = name(doc.settings?.defaults?.walls === id ? DEFAULT_MATERIAL : wallDefault(doc))
  const floors = name(doc.settings?.defaults?.floors === id ? FLOOR_MATERIAL : floorDefault(doc))
  return (
    <div className="question-choice">
      <Select
        aria-label={t('Made of instead')}
        value={chosen}
        search={t('Find a material…')}
        options={[{ value: '', label: t('The default ones: {walls} for walls, {floors} for floors', { walls, floors }) }, ...others]}
        onChange={(next) => {
          setChosen(next)
          onChange(next)
        }}
      />
    </div>
  )
}

/**
 * Takes a material away. When something is made of it, asks first, and what: its walls and its
 * floors are made of another, chosen there, or of none (the default material, for walls): nothing
 * keeps a copy of how it looked.
 */
function remove(doc: Document, material: Material, then?: () => void): void {
  const { walls, floors } = usesOf(doc, material.id)
  let instead = ''
  const run = () => {
    const now = useStore.getState().doc
    const made = Object.values(now.nodes).filter((node): node is Extract<Node, { type: 'wall' | 'room' }> => (node.type === 'wall' || node.type === 'room') && node.material === material.id)
    apply([
      ...(instead ? materialInOps(now, instead) : []),
      ...made.map((node): Op => ({ op: 'update_node', id: node.id, patch: { material: instead || null, ...(instead ? unfilledPatch(node) : {}) } })),
      { op: 'remove_material', id: material.id },
    ])
    then?.()
  }
  if (walls + floors === 0) return run()
  ask({
    title: t('Delete material'),
    message: [walls > 0 ? tn(walls, 'One wall is made of it.', '{n} walls are made of it.') : '', floors > 0 ? tn(floors, 'One floor is made of it.', '{n} floors are made of it.') : '', t('What should they be made of instead?')].filter(Boolean).join(' '),
    body: <Replacement id={material.id} onChange={(id) => (instead = id)} />,
    action: t('Delete'),
    run,
  })
}

/**
 * Changes a material, each key given set and each given as undefined taken away. One that ships is
 * put in the drawing by its first change, and so is a built-in one (`materialInOps`).
 */
function change(id: string, patch: Record<string, unknown>): void {
  const doc = useStore.getState().doc
  const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined))
  const taken = Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? null]))
  if (doc.materials?.[id]) return void apply([{ op: 'update_material', id, patch: taken }])
  const brought = materialInOps(doc, id)
  if (brought.length > 0) apply([...brought, { op: 'update_material', id, patch: taken }])
  else apply([{ op: 'add_material', material: { id, name: t('Material'), ...given } }])
}

/** Makes a copy of a material, the drawing's or one that ships, as a material of the drawing's own (under Custom), and shows it. */
function duplicate(material: Pick<Material, 'name' | 'fill' | 'pattern'>): void {
  const id = newId('material')
  apply([{ op: 'add_material', material: { id, name: t('{name} (copy)', { name: material.name }), ...(material.fill === undefined ? {} : { fill: material.fill }), ...(material.pattern === undefined ? {} : { pattern: material.pattern }) } }])
  openMaterial(id)
}

/**
 * What a material that ships is as it comes into the drawing, or the default material as it is until
 * changed (white, unhatched), when it has been changed since: what Reset puts back. None for one as
 * it came, and for one made in the drawing.
 */
function factoryOf(id: string, own: Material | undefined): Record<string, unknown> | null {
  if (!own) return null
  const shipped = shippedMaterial(id)
  // Its name is not looked at: one of the library goes by its name there (`materialName`), whatever it came in under.
  const factory = isBuiltIn(id) ? { name: own.name, fill: BUILT_IN[id].fill, pattern: undefined } : shipped ? { name: t(shipped.name), fill: shipped.fill, pattern: shipped.pattern } : null
  if (!factory) return null
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  // A built-in one of no colour of its own is of its built-in colour (the wall one, made so before).
  return same(own.fill ?? (isBuiltIn(id) ? BUILT_IN[id].fill : undefined), factory.fill) && same(own.pattern, factory.pattern) ? null : factory
}

/** A material, on one row: a thumbnail of it and its name. A click shows its settings, where it is deleted; a drag gives it to what it is dropped on. */
function MaterialRow({ material, id, name }: { material: Pick<Material, 'fill' | 'pattern'> | undefined; id: string; name: string }) {
  return (
    <div
      className="row material"
      role="button"
      tabIndex={0}
      // Dragged onto the plan, it is shown on what is under the pointer and given to it where let go.
      onPointerDown={(e) => pressMaterial(e, id, name)}
      onClick={() => !endOfDrag() && openMaterial(id)}
      onKeyDown={(e) => e.key === 'Enter' && openMaterial(id)}
    >
      <FillSwatch wide fill={material?.fill ?? WALL_FILL} pattern={material?.pattern} />
      <span className="material-name">{name}</span>
    </div>
  )
}

/**
 * Makes a material of what is selected: its hatch is the lines and shapes selected, one tile being
 * the box round them, laid in rows; then shows its settings, where each row may be moved along.
 */
export function materialFromSelection(): void {
  const { doc, selection } = useStore.getState()
  const ctx = { doc, registry, depth: 0 }
  const family = shapesFamily(primitiveOutlines(selection.flatMap((id) => (doc.nodes[id] ? nodePrimitives(doc.nodes[id], ctx) : []))))
  if (!family) return toast(t('Select lines or shapes to make a material of them'))
  const id = newId('material')
  const count = Object.keys(doc.materials ?? {}).filter((one) => !isBuiltIn(one)).length
  apply([{ op: 'add_material', material: { id, name: t('Material {n}', { n: count + 1 }), fill: '#ffffff', pattern: { kind: 'Lines', family: family as unknown as { type: string } } } }])
  openMaterial(id)
}

export function Materials() {
  const shown = useDrill((s) => s.material)
  const materials = useStore((s) => s.doc.materials)
  if (shown && (isBuiltIn(shown) || (materials && Object.hasOwn(materials, shown)) || shippedMaterial(shown))) return <MaterialSettings key={shown} id={shown} />
  return <MaterialList />
}

function MaterialList() {
  const doc = useSettledDoc()
  const search = useDrill((s) => s.materialSearch)
  const searching = useDrill((s) => s.materialSearching)
  const setSearching = (materialSearching: boolean) => useDrill.setState({ materialSearching, ...(materialSearching ? {} : { materialSearch: '' }) })
  const wanted = searchable(search.trim())
  const shown = (name: string) => wanted === '' || searchable(name).includes(wanted)
  const folded = useDrill((s) => s.folded)
  const materials = Object.values(doc.materials ?? {}).filter((material) => !isBuiltIn(material.id))
  // The drawing's own and those that ship, not told apart, by family: in each, the drawing's first, as they are the ones being worked on.
  const onlyUsed = useDrill((s) => s.onlyUsed)
  const used = (id: string) => {
    const { walls, floors } = usesOf(doc, id)
    return walls + floors > 0
  }
  const listed = [...materials.map((material) => ({ ...material, name: materialName(material), category: categoryOf(material) })), ...shippedNotIn(doc).map((material) => ({ ...material, name: t(material.name) }))].filter((material) => shown(material.name) && (!onlyUsed || used(material.id)))
  const builtIns = Object.keys(BUILT_IN)
    .map((id) => {
      const look = materialLook(doc, id)!
      return { id, look, name: materialName({ id, name: look.name }) }
    })
    .filter(({ id, name }) => shown(name) && (!onlyUsed || used(id)))
  const groups = CATEGORY_ORDER.map(([category, title]) => ({ category, title, members: listed.filter((material) => material.category === category) })).filter((group) => group.members.length > 0)
  const fold = (category: string) => useDrill.setState({ folded: folded.includes(category) ? folded.filter((one) => one !== category) : [...folded, category] })
  const add = () => {
    const id = newId('material')
    apply([{ op: 'add_material', material: { id, name: t('Material {n}', { n: materials.length + 1 }), fill: '#e7e5e4' } }])
    openMaterial(id)
  }
  const actions = (
    <span className="section-actions">
      <SearchToggle open={searching} onToggle={setSearching} label={t('Search the materials…')} />
      <IconButton title={t('Add a material')} onClick={add}>
        <Plus size={14} />
      </IconButton>
    </span>
  )
  return (
    <section className="section untitled">
      <PanelActions>{actions}</PanelActions>
      <PanelSearch open={searching} value={search} onChange={(materialSearch) => useDrill.setState({ materialSearch })} onClose={() => setSearching(false)} placeholder={t('Search the materials…')} />
      {/* All the materials there are, or only those something is made of. */}
      <Tabs
        className="materials-filter"
        label={t('Materials shown')}
        value={onlyUsed ? 'used' : 'all'}
        options={[
          { value: 'all', label: t('All') },
          { value: 'used', label: t('In use') },
        ]}
        onChange={(which) => useDrill.setState({ onlyUsed: which === 'used' })}
      />
      {/* The built-in ones first, every drawing having them: the wall one and the floor one. */}
      {builtIns.map(({ id, look, name }) => <MaterialRow key={id} material={look} id={id} name={name} />)}
      {wanted !== '' && listed.length === 0 && builtIns.length === 0 && <p className="hint">{t('Nothing matches.')}</p>}
      {onlyUsed && wanted === '' && listed.length === 0 && builtIns.length === 0 && <p className="hint">{t('Nothing is made of a material yet.')}</p>}
      {groups.map(({ category, title, members }) => {
        // A search shows what it finds, folded or not.
        const open = wanted !== '' || !folded.includes(category)
        return (
          <div key={category} className="material-group">
            <button type="button" className="material-group-head" aria-expanded={open} onClick={() => fold(category)}>
              <ChevronDown size={10} strokeWidth={2.5} />
              <span>{t(title)}</span>
            </button>
            {open && members.map((material) => <MaterialRow key={material.id} material={material} id={material.id} name={material.name} />)}
          </div>
        )
      })}
    </section>
  )
}

/**
 * Whether a material is what walls, and what floors, of none of their own are made of: a role any
 * material may have (the owner's choice), set here, which the drawing keeps (`settings.defaults`).
 * Another made the default of walls takes it from this one; one no longer the default leaves it to
 * the built-in one, which cannot leave it but to another.
 */
function DefaultFor({ id }: { id: string }) {
  const doc = useStore((s) => s.doc)
  const set = (role: 'walls' | 'floors', on: boolean) => {
    const builtIn = role === 'walls' ? DEFAULT_MATERIAL : FLOOR_MATERIAL
    if (!on && id === builtIn) return toast(t('Make another material the default instead: this one is when no other is.'))
    const kept = { ...doc.settings?.defaults }
    // The built-in one is the default by saying nothing.
    if (on && id !== builtIn) kept[role] = id
    else delete kept[role]
    apply([...(on ? materialInOps(doc, id) : []), { op: 'set_document', settings: { defaults: Object.keys(kept).length > 0 ? kept : null } }])
  }
  return (
    <>
      <h4 className="settings-heading">{t('Default')}</h4>
      <div className="field">
        <span>{t('Walls')}</span>
        <YesNo label={t('Default material of walls')} value={wallDefault(doc) === id} onChange={(on) => set('walls', on)} />
      </div>
      <div className="field">
        <span>{t('Floors')}</span>
        <YesNo label={t('Default material of floors')} value={floorDefault(doc) === id} onChange={(on) => set('floors', on)} />
      </div>
    </>
  )
}

/**
 * The settings of a material, each change applied at once: its name, its colour, and its pattern
 * with how it is drawn. One of the library, that ships, is shown and not changed (the owner's
 * choice: the library is the app's): Duplicate to edit makes a copy of the drawing's own, which is.
 * The default material, the drawing's own setting for walls of none, is changed in place.
 */
function MaterialSettings({ id }: { id: string }) {
  const own = useStore((s) => s.doc.materials?.[id])
  const shipped = shippedMaterial(id)
  // One that ships shows as it would come into the drawing, which its first change does.
  const builtIn = isBuiltIn(id)
  const material = own ? { ...own, name: materialName(own) } : builtIn ? { id, ...materialLook(useStore.getState().doc, id)! } : shipped && { ...shipped, name: t(shipped.name) }
  const doc = useSettledDoc()
  const isDefault = builtIn
  const { walls, floors } = usesOf(doc, id)
  const back = () => useDrill.setState({ material: null })
  const factory = factoryOf(id, own)
  const library = !!shipped && !isDefault
  return (
    <section className="section untitled material-settings">
      <div className="drill-head">
        <button className="drill-back" title={t('Back to the list')} aria-label={t('Back to the list')} onClick={back}>
          <ChevronLeft size={15} />
        </button>
        <FillSwatch fill={material?.fill ?? WALL_FILL} pattern={material?.pattern} />
        <span className="drill-title">{material?.name}</span>
      </div>
      {/* Dragged onto the plan, as its row is: it is shown on what is under the pointer and given to it where let go. */}
      <div className="material-preview" title={t('Drag onto a wall, a floor or a shape to give it this material')} onPointerDown={(e) => material && pressMaterial(e, id, material.name)}>
        <HatchPreview pattern={material?.pattern && material.pattern.kind !== 'None' ? material.pattern : undefined} background={material?.fill ?? WALL_FILL} />
      </div>
      {library && material ? (
        <>
          <p className="hint">{t('A material of the library: duplicate it to make one of your own to change.')}</p>
          <h4 className="settings-heading">{t('Fill')}</h4>
          <div className="field">
            <span>{t('Color')}</span>
            <span className="field-value">
              <i className="material-color" style={{ background: material.fill ?? WALL_FILL }} />
              {material.fill ?? t('white')}
            </span>
          </div>
          <h4 className="settings-heading">{t('Hatch')}</h4>
          <div className="field">
            <span>{t('Pattern')}</span>
            <span className="field-value">
              {material.pattern && material.pattern.kind !== 'None' ? (
                <>
                  <PatternPicture pattern={material.pattern} />
                  {hatchName(material.pattern)}
                </>
              ) : (
                t('None')
              )}
            </span>
          </div>
        </>
      ) : (
        <>
          {material && <Field label={t('Name')} value={material.name} onCommit={(name: string) => name.trim() && change(id, { name: name.trim() })} />}
          {/* What is the material's and what is its hatch's, each under its heading: an opacity after the material's colour was taken for the material's. */}
          <h4 className="settings-heading">{t('Fill')}</h4>
          <div className="field">
            <span>{t('Color')}</span>
            <ColorChoice stored={material?.fill} fallback={WALL_FILL} unset={t('white')} commit={(fill) => change(id, { fill: fill as string | undefined })} />
          </div>
          <h4 className="settings-heading">{t('Hatch')}</h4>
          <HatchRows none value={material?.pattern} onChange={(pattern) => change(id, { pattern })} />
        </>
      )}
      <DefaultFor id={id} />
      <p className="hint">
        {tn(walls, 'One wall is made of it.', '{n} walls are made of it.')} {tn(floors, 'One floor is made of it.', '{n} floors are made of it.')}
        {builtIn && ` ${t('Every drawing has it: it cannot be deleted.')}`}
      </p>
      {material && (
        <div className="drill-actions">
          <button className={library ? 'pill drill-action' : 'text-button drill-action'} onClick={() => duplicate(material)}>
            <Copy size={13} /> {library ? t('Duplicate to edit') : t('Duplicate')}
          </button>
          {/* One that ships changed by a file or an agent, or the default changed: put back as it was. */}
          {factory && (
            <button className="text-button drill-action" title={t('Put it back as it comes with the app')} onClick={() => change(id, factory)}>
              <RotateCcw size={13} /> {t('Reset')}
            </button>
          )}
          {/* One of the library is not the drawing's to delete: what is made of it is changed where it is. */}
          {!isDefault && !library && own && (
            <button className="text-button drill-action" onClick={() => remove(doc, own, back)}>
              <Trash2 size={13} /> {t('Delete')}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
