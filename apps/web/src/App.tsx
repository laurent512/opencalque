import { lazy, Suspense, useEffect, useState } from 'react'
import { About } from './About'
import { Feedback } from './Feedback'
import { watchAnswers } from './feedback/mine'
import { Notices } from './Notices'
import { PerfMonitor } from './PerfMonitor'
import { DrawingSettingsWindow } from './DrawingSettingsWindow'
import { startUp } from './actions'
import { startAutosave } from './autosave'
import { carriesFiles, openDropped } from './drop'
import { CommandPalette } from './CommandPalette'
import { DocumentTabs } from './DocumentTabs'
import { ContextMenu } from './ContextMenu'
import { handleKeyDown } from './commands'
import { ExportDialog } from './ExportDialog'
import { t } from './i18n'
import { Layout } from './Layout'
import { MenuBar } from './MenuBar'
import { startNativeMenu } from './nativeMenu'
import { platform } from './platform'
import { startRecovery } from './recovery'
import { Preferences } from './Preferences'
import { QuestionWindow } from './QuestionWindow'
import { SendToPageWindow } from './SendToPageWindow'
import { PanelMenu } from './panelMenu'
import { CarriedMaterial, EyedroppedMaterial } from './materialDrag'
import { isDirty, useStore } from './store'
import { useTabs } from './tabs'
import { watchScrubKey } from './ui'
import { startTips } from './Tip'
import { Welcome } from './Welcome'
import { Warehouse } from './WarehouseDialog'

/** What to try, the dev server's only: a build leaves it out, and its module with it. */
const DevNoteWindow = import.meta.env.DEV ? lazy(() => import('./DevNoteWindow').then((m) => ({ default: m.DevNoteWindow }))) : null

/**
 * Lets files be dropped anywhere on the window, from a file manager or the desktop. While they
 * are over it, a veil says what dropping will do; without this the browser would leave the app to
 * show the file instead.
 */
function DropTarget() {
  const [over, setOver] = useState(false)
  useEffect(() => {
    // Entering a child fires before leaving its parent, so what is counted is how deep the pointer is.
    let depth = 0
    const outside = (e: DragEvent) => carriesFiles(e.dataTransfer)
    const onEnter = (e: DragEvent) => {
      if (!outside(e)) return
      depth++
      setOver(true)
    }
    const onLeave = (e: DragEvent) => {
      if (!outside(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setOver(false)
    }
    const onOver = (e: DragEvent) => {
      if (outside(e)) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      if (!outside(e)) return
      depth = 0
      setOver(false)
      // The assistant's message box takes pictures for itself; anywhere else, the files are for the drawing.
      if ((e.target as Element | null)?.closest?.('.assistant-composer')) return
      e.preventDefault()
      // Dropped on the drawing, a picture lands where it was dropped.
      const canvas = document.querySelector('.stage canvas')
      const box = canvas?.getBoundingClientRect()
      const onDrawing = box && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom
      const { view } = useStore.getState()
      const at = onDrawing ? { x: (e.clientX - box.left - view.x) / view.zoom, y: (e.clientY - box.top - view.y) / view.zoom } : undefined
      openDropped([...(e.dataTransfer?.files ?? [])], at)
    }
    // Heard on the way down, before the panels: their own drag and drop (for rearranging them)
    // would otherwise swallow the files.
    const events = [['dragenter', onEnter], ['dragleave', onLeave], ['dragover', onOver], ['drop', onDrop]] as const
    for (const [name, handler] of events) window.addEventListener(name, handler, true)
    return () => {
      for (const [name, handler] of events) window.removeEventListener(name, handler, true)
    }
  }, [])
  if (!over) return null
  return (
    <div className="drop-veil">
      <p>{t('Drop a picture or a PDF to trace it, or a drawing to open it')}</p>
    </div>
  )
}

export function App() {
  const name = useStore((s) => s.doc.name)
  const dirty = useStore(isDirty)
  const fileName = useStore((s) => s.file?.name)
  // The desktop app asks before closing while any tab has unsaved changes, not only the one shown.
  const dirtyAside = useTabs((s) => Object.values(s.parked).some((kept) => isDirty(kept)))

  useEffect(() => {
    startUp()
    // The desktop app asks its own questions (before closing with unsaved changes, before reaching a new service); it needs the words in this language.
    platform.setDialogLabels({
      unsaved: t('You have unsaved changes.'),
      discard: t('Discard changes'),
      cancel: t('Cancel'),
      connect: t('Let the assistant connect to {origin}?'),
      connectDetail: t('OpenCalque reaches an AI service only at an address set in Preferences. Allow it if you entered this address yourself.'),
      allow: t('Allow'),
      deny: t('Do not allow'),
    })
  }, [])
  useEffect(startAutosave, [])
  useEffect(startRecovery, [])
  useEffect(watchAnswers, [])
  useEffect(watchScrubKey, [])
  useEffect(startTips, [])
  useEffect(startNativeMenu, [])
  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])
  useEffect(() => {
    platform.setDirty(dirty || dirtyAside)
  }, [dirty, dirtyAside])
  useEffect(() => {
    document.title = `${dirty ? '● ' : ''}${fileName ?? name} – OpenCalque`
  }, [dirty, fileName, name])

  return (
    <div className="app">
      <MenuBar />
      <DocumentTabs />
      <Layout />
      <CommandPalette />
      <Preferences />
      <ContextMenu />
      <Warehouse />
      <Welcome />
      <ExportDialog />
      <DrawingSettingsWindow />
      <About />
      <Feedback />
      <Notices />
      <PerfMonitor />
      {DevNoteWindow && (
        <Suspense fallback={null}>
          <DevNoteWindow />
        </Suspense>
      )}
      <QuestionWindow />
      <SendToPageWindow />
      <PanelMenu />
      <CarriedMaterial />
      <EyedroppedMaterial />
      <DropTarget />
    </div>
  )
}
