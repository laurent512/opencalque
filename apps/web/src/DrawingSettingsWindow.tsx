import { Modal } from './Modal'
import { drawingSettingsOps, GRID_DIVISIONS, ownTitleBlockOf, ownTitleBlockSize, startTitleBlockOps, TITLE_FIELDS, type TitleField, useOwnTitleBlockOps } from '@opencalque/core'
import { importTitleBlock, openComponent } from './actions'
import { msg, t, tn } from './i18n'
import { useMemo } from 'react'
import { clearOriginOps } from './ai/proposals'
import { registry } from './extensions'
import { usePrefs } from './prefs'
import { apply, useStore } from './store'
import { formatLength, imperialUnit, parseLength, parseNumber } from './units'
import type { GridSetting } from './view'
import { useWindows } from './windows'
import { Select } from './Select'

const close = () => useWindows.setState({ drawingSettingsOpen: false })

/** What the drawing says about itself, shown in the title block of every sheet. */
const INFO: [field: 'project' | 'client' | 'address' | 'author', label: string][] = [
  ['project', msg('Project')],
  ['client', msg('Client')],
  ['address', msg('Address')],
  ['author', msg('Author')],
]

/** What the strip down the right edge calls each entry on the sheet, in the usual words of US sheets: "Drawn by" for the author. */
const STRIP_CAPTIONS: Record<TitleField, string> = {
  project: msg('Project'),
  client: msg('Client'),
  address: msg('Address'),
  sheet: msg('Sheet title'),
  page: msg('Page'),
  author: msg('Drawn by'),
  scale: msg('Scale'),
  format: msg('Format'),
  date: msg('Date'),
  number: msg('Sheet no.'),
  revisions: msg('Revisions'),
}

/** The captions the strip is given when it is chosen, in the language in use: the drawing keeps them, as a table keeps its words. */
const stripLabels = (): Record<string, string> => Object.fromEntries(TITLE_FIELDS.map((field) => [field, t(STRIP_CAPTIONS[field])]))

/** The grid a drawing is given when its spacing is first fixed: a metre in tenths, or a foot in inches. */
const firstGrid = (): GridSetting => (imperialUnit() ? { spacing: 304.8, divisions: 12 } : { spacing: 1000, divisions: 10 })

/** Sets the drawing's grid, or with null gives it back to the zoom. */
const setGrid = (grid: GridSetting | null) => apply([{ op: 'set_document', settings: { grid } }])

/**
 * The grid the drawing is shown and snapped on: changing with the zoom (stored as nothing), or main
 * lines a length apart, each square divided into a number of finer ones, as a module of 910 mm
 * halved is drawn on. A length or a count that cannot be one is put back as it was.
 */
function GridSettings({ grid }: { grid: GridSetting | undefined }) {
  usePrefs((prefs) => prefs.unit)
  const divisions = grid?.divisions ?? 1
  return (
    <section>
      <h3>{t('Grid')}</h3>
      <label className="pref-field">
        <span>{t('Spacing')}</span>
        <Select
          value={grid ? 'fixed' : 'zoom'}
          onChange={(value) => setGrid(value === 'fixed' ? firstGrid() : null)}
          options={[
            { value: 'zoom', label: t('Changes with the zoom') },
            { value: 'fixed', label: t('Always the same') },
          ]}
        />
      </label>
      {grid && (
        <>
          <label className="pref-field">
            <span>{t('Main lines every')}</span>
            <input
              key={`spacing ${grid.spacing} ${formatLength(grid.spacing)}`}
              defaultValue={formatLength(grid.spacing)}
              onBlur={(e) => {
                const spacing = parseLength(e.target.value)
                if (spacing !== null && Number.isFinite(spacing) && spacing > 0 && spacing !== grid.spacing) setGrid({ ...grid, spacing })
                else e.target.value = formatLength(grid.spacing)
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </label>
          <label className="pref-field">
            <span>{t('Divided into')}</span>
            <input
              key={`divisions ${divisions}`}
              inputMode="numeric"
              defaultValue={String(divisions)}
              onBlur={(e) => {
                const count = Math.round(parseNumber(e.target.value))
                if (Number.isFinite(count) && count >= 1 && count <= GRID_DIVISIONS && count !== divisions) setGrid({ spacing: grid.spacing, ...(count > 1 ? { divisions: count } : {}) })
                else e.target.value = String(divisions)
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </label>
        </>
      )}
      <p className="hint">
        {grid && divisions > 1
          ? t('Finer lines every {length}. Drawing, moving and snapping go by them; zoomed out, only the main lines show.', { length: formatLength(grid.spacing / divisions) })
          : grid
            ? t('Drawing, moving and snapping go by the main lines.')
            : t('The lines get finer as you zoom in, every tenth one darker.')}
      </p>
      {grid && <p className="hint">{t('Type *2 in any length for two main lines ({length}).', { length: formatLength(grid.spacing * 2) })}</p>}
    </section>
  )
}

/**
 * How the title blocks of all the sheets are laid out: one of the two the app lays out, or the
 * drawing's own (`ownTitleBlockOf`), which starts from one to change and may be taken from a file.
 * Going back to one of the app's keeps the drawing's own aside, to come back to.
 */
function TitleBlockLayout() {
  const doc = useStore((s) => s.doc)
  const own = ownTitleBlockOf(doc)
  const size = useMemo(() => ownTitleBlockSize(doc, registry), [doc])
  const layout = own?.titleBlock ? 'own' : (doc.settings?.titleBlock?.layout ?? 'corner')
  const choose = (next: string) => {
    if (next === 'own') return apply(own ? useOwnTitleBlockOps(doc, true) : startTitleBlockOps(t('Title block'), stripLabels()).ops)
    return apply([...useOwnTitleBlockOps(doc, false), ...drawingSettingsOps(doc, { titleBlock: next === 'strip' ? { layout: 'strip', labels: stripLabels() } : {} })])
  }
  return (
    <>
      <label className="pref-field">
        <span>{t('Title block')}</span>
        <Select
          value={layout}
          onChange={choose}
          options={[
            { value: 'corner', label: t('In the bottom right corner') },
            { value: 'strip', label: t('Down the right edge, with captions') },
            { value: 'own', label: t('One of your own') },
          ]}
        />
      </label>
      {own?.titleBlock && (
        <div className="own-title-block">
          <div className="own-title-block-actions">
            <button
              className="text-button"
              onClick={() => {
                close()
                openComponent(own.id)
              }}
            >
              {t('Edit the title block')}
            </button>
            <button className="text-button" title={t('From an OpenCalque drawing with a title block of its own, or from a DXF drawn in millimetres of paper. It replaces this one.')} onClick={() => void importTitleBlock()}>
              {t('Take one from a file…')}
            </button>
            {size && <span>{t('{width} × {height} mm', { width: Math.round(size.width), height: Math.round(size.height) })}</span>}
          </div>
          <p className="hint">{t('Drawn once, in millimetres of paper, and set in the bottom right corner of every sheet, inside its border. In its texts, fields such as {project}, {sheet}, {scale} or {number} say each sheet’s own.')}</p>
        </div>
      )}
    </>
  )
}

/**
 * Who added or changed what, written on objects when the person approves a proposal of the
 * Assistant (`origin`), and taken out of the whole drawing at once, for whoever wants to hand the
 * file over without it: one step of the undo history.
 */
function AssistantHistory() {
  const doc = useStore((s) => s.doc)
  const ops = useMemo(() => clearOriginOps(doc), [doc])
  return (
    <section>
      <h3>{t('Assistant')}</h3>
      <p className="hint">
        {ops.length > 0
          ? tn(ops.length, 'The file says which object the Assistant added or changed, and when: {n} object.', 'The file says which objects the Assistant added or changed, and when: {n} objects.')
          : t('No object of this drawing says it was added or changed by the Assistant.')}
      </p>
      {ops.length > 0 && (
        <button className="text-button" onClick={() => apply(ops)}>
          {t('Clear the experts’ history')}
        </button>
      )}
    </section>
  )
}

/**
 * What belongs to the drawing rather than to one object or to the user: what it says about itself
 * in title blocks, how the title blocks of all its sheets are laid out, and the grid it is drawn
 * on. How it writes its numbers is not here: it is the user's, from the preferences (`followNumbers`).
 */
export function DrawingSettingsWindow() {
  const open = useWindows((s) => s.drawingSettingsOpen)
  const doc = useStore((s) => s.doc)
  if (!open) return null
  const info = (field: (typeof INFO)[number][0]) => doc.info?.[field] ?? ''
  const write = (field: (typeof INFO)[number][0], text: string) => text.trim() !== info(field) && apply([{ op: 'set_document', info: { [field]: text.trim() || null } }])
  return (
    <Modal label={t('Drawing settings')} className="drawing-settings" onClose={close}>
      <header>
        <h2>{t('Drawing settings')}</h2>
        <button className="text-button" onClick={close}>
          {t('Done')}
        </button>
      </header>
      <section>
        <h3>{t('Project')}</h3>
        {INFO.map(([field, label]) => (
          <label key={field} className="pref-field">
            <span>{t(label)}</span>
            {field === 'address' ? (
              <textarea key={`${doc.id} ${info(field)}`} rows={2} defaultValue={info(field)} onBlur={(e) => write(field, e.target.value)} />
            ) : (
              <input
                key={`${doc.id} ${info(field)}`}
                defaultValue={info(field)}
                placeholder={field === 'project' ? doc.name : undefined}
                onBlur={(e) => write(field, e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
            )}
          </label>
        ))}
        <TitleBlockLayout />
        <p className="hint">{t('Shown in the title block of every sheet, and where a text says {project}, {client}, {address} or {author}.')}</p>
      </section>
      <GridSettings key={doc.id} grid={doc.settings?.grid} />
      <AssistantHistory />
    </Modal>
  )
}
