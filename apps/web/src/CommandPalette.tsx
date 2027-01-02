import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { allCommands, execute, isCustomised, resetShortcut, useCommands, type Command } from './commands'
import { searchCommands } from './commandSearch'
import { t } from './i18n'
import { ShortcutKeys } from './ShortcutKeys'

const close = () => useCommands.setState({ paletteOpen: false })

/**
 * Lists every command, filtered as you type, the closest first. Enter runs the highlighted one. Clicking a command's
 * shortcut records a new one for it.
 */
export function CommandPalette() {
  const open = useCommands((s) => s.paletteOpen)
  const overrides = useCommands((s) => s.overrides)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  // Opened again, it starts from an empty search, cleared while it renders: cleared in an effect, after
  // the field was shown with the last search, it wiped what was typed at once, and Enter ran another command.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setQuery('')
      setIndex(0)
    }
  }

  // `overrides` is a dependency so the shortcuts shown stay current after a change.
  const commands = useMemo(() => (open ? searchCommands(allCommands(), query) : []), [open, query, overrides])
  const active = Math.min(index, commands.length - 1)

  useEffect(() => {
    list.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null

  const run = (command: Command) => {
    close()
    execute(command)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') close()
    else if (e.key === 'ArrowDown') setIndex(Math.min(active + 1, commands.length - 1))
    else if (e.key === 'ArrowUp') setIndex(Math.max(active - 1, 0))
    else if (e.key === 'Enter' && commands[active]) run(commands[active])
    else return
    e.preventDefault()
  }

  return (
    <div className="palette-backdrop" onMouseDown={close}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <input
          autoFocus
          placeholder={t('Type a command…')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setIndex(0)
          }}
        />
        <div className="palette-list" ref={list}>
          {commands.length === 0 && <p className="hint">{t('No command matches “{query}”.', { query })}</p>}
          {commands.map((command, i) => {
            const unavailable = command.when ? !command.when() : false
            return (
              <div
                key={command.id}
                className={`palette-row${i === active ? ' active' : ''}${unavailable ? ' unavailable' : ''}`}
                onMouseMove={() => setIndex(i)}
                onClick={() => run(command)}
              >
                <span className="faint">{t(command.category)}</span>
                <span className="palette-title">{t(command.title)}</span>
                {isCustomised(command.id) && (
                  <button
                    className="palette-reset"
                    title={t('Restore the default shortcut')}
                    aria-label={t('Restore the default shortcut')}
                    onClick={(e) => {
                      e.stopPropagation()
                      resetShortcut(command.id)
                    }}
                  >
                    <RotateCcw size={12} />
                  </button>
                )}
                <ShortcutKeys command={command} title={t('Click, then press the new shortcut. Backspace removes it, Esc cancels.')} />
              </div>
            )
          })}
        </div>
        <footer className="palette-footer">{t('↑↓ to move · Enter to run · click a shortcut to change it · Esc to close')}</footer>
      </div>
    </div>
  )
}
