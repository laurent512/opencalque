import { create } from 'zustand'
import { Markdown } from '../feedback/MyReports'
import { showPanel } from '../dock'

const useNote = /* @__PURE__ */ create(() => ({ text: '' }))

/** Keep reading even when the panel is closed, so a changed note brings it forward again. */
export function watchDevNote(): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout>
  let previous: string | undefined
  const read = async () => {
    try {
      const response = await fetch('/__dev-note', { cache: 'no-store' })
      const text = response.ok ? await response.text() : ''
      if (!stopped && text !== previous) {
        previous = text
        useNote.setState({ text })
        showPanel('devNote')
      }
    } catch {
      // The dev server may be restarting.
    } finally {
      if (!stopped) timer = setTimeout(read, 1000)
    }
  }
  void read()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

export function DevNotePanel() {
  const text = useNote((s) => s.text)
  return <div style={{ padding: 8 }}><Markdown text={text} /></div>
}
