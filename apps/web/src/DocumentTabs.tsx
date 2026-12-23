import { Plus, X } from 'lucide-react'
import { executeById, useShortcutLabel } from './commands'
import { t } from './i18n'
import { closeTab } from './actions'
import { apply, isDirty, useStore, type Session } from './store'
import { EditableText } from './ui'
import { switchTab, useTabs } from './tabs'

/**
 * The strip of the drawings open in the window, under the menu bar, from the second one opened
 * (#132): a tab each, its name (renamed by a double-click) and a dot while it has unsaved changes, a cross to close it (and the
 * middle button), and a + for a new drawing. With one drawing open, nothing is shown.
 */
export function DocumentTabs() {
  const order = useTabs((s) => s.order)
  const active = useTabs((s) => s.active)
  const parked = useTabs((s) => s.parked)
  // The drawing shown, as the menu bar reads it: its name and whether it is saved, not every change of it.
  const shownName = useStore((s) => s.doc.name)
  const shownDirty = useStore(isDirty)
  const shownFile = useStore((s) => s.file)
  const closeKey = useShortcutLabel('file.closeTab')
  const newKey = useShortcutLabel('file.new')
  if (order.length < 2) return null
  return (
    <nav className="doc-tabs" aria-label={t('Open drawings')} role="tablist">
      {order.map((id) => {
        const kept: Session | undefined = parked[id]
        if (id !== active && !kept) return null
        const name = (id === active ? shownName : kept.doc.name).trim() || t('Untitled')
        const dirty = id === active ? shownDirty : isDirty(kept)
        const file = id === active ? shownFile : kept.file
        return (
          <div
            key={id}
            className={`doc-tab${id === active ? ' active' : ''}`}
            role="tab"
            aria-selected={id === active}
            title={file?.name ?? name}
            onPointerDown={(e) => e.button === 0 && switchTab(id)}
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => e.button === 1 && closeTab(id)}
          >
            {/* Renamed in place by a double-click, as in the menu bar: the first click shows the tab, the second opens the field. */}
            <span className="doc-tab-name">
              <EditableText value={name} onChange={(next) => useTabs.getState().active === id && apply([{ op: 'set_document', name: next }])} />
            </span>
            {dirty && (
              <span className="doc-tab-dirty faint" aria-label={t('Unsaved changes')}>
                ●
              </span>
            )}
            <button
              className="doc-tab-close"
              title={id === active && closeKey ? `${t('Close the drawing')} (${closeKey})` : t('Close the drawing')}
              aria-label={t('Close the drawing')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => closeTab(id)}
            >
              <X size={12} />
            </button>
          </div>
        )
      })}
      <button className="doc-tab-new" title={newKey ? `${t('New drawing')} (${newKey})` : t('New drawing')} aria-label={t('New drawing')} onClick={() => executeById('file.new')}>
        <Plus size={14} />
      </button>
    </nav>
  )
}
