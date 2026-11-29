import { useState } from 'react'
import { eventKey, formatKey, keysOf, keyUsedBy, RESERVED_KEYS, setShortcut, useCommands, type Command } from './commands'
import { t } from './i18n'
import { toast } from './windows'

/** How many keys one command may have, as many as a file of shortcuts may give it. */
const MAX_KEYS = 8

/**
 * The keys of a command, each a button: clicked, it waits for the keys to put in its place
 * (Backspace takes it away, Esc leaves it), and a + beside them waits for one more. A key another
 * command has is not taken at once: a toast says which command has it, and it is taken when
 * pressed again.
 */
export function ShortcutKeys({ command, title }: { command: Command; title: string }) {
  const overrides = useCommands((s) => s.overrides)
  const keys = keysOf(command, overrides)
  /** Which key is being changed (its index), or `add` for one more; null when none is. */
  const [slot, setSlot] = useState<number | 'add' | null>(null)
  /** A key pressed that another command has, waiting to be pressed again to be taken. */
  const [pending, setPending] = useState<string | null>(null)

  const stop = () => {
    setSlot(null)
    setPending(null)
  }
  const start = (next: number | 'add') => {
    setPending(null)
    setSlot(slot === next ? null : next)
  }

  const record = (e: React.KeyboardEvent) => {
    if (slot === null) return
    e.preventDefault()
    e.stopPropagation()
    const key = eventKey(e.nativeEvent)
    if (!key) return
    const replacing = slot === 'add' ? undefined : keys[slot]
    if (key === 'Escape') return stop()
    if (key === 'Backspace' || key === 'Delete') {
      if (replacing !== undefined) setShortcut(command.id, null, replacing)
      return stop()
    }
    if (RESERVED_KEYS.includes(key)) return toast(t('{key} is reserved and cannot be reassigned', { key: formatKey(key) }))
    if (keys.includes(key)) return stop()
    const owners = keyUsedBy(key, command.id)
    if (owners.length > 0 && pending !== key) {
      setPending(key)
      return toast(t('{key} is used by {commands}: press it again to take it', { key: formatKey(key), commands: owners.map((one) => t(one.title)).join(', ') }))
    }
    const taken = setShortcut(command.id, key, replacing)
    if (taken.length > 0) toast(t('{key} was removed from: {commands}', { key: formatKey(key), commands: taken.map((one) => t(one)).join(', ') }))
    stop()
  }

  /** What a button shows while it waits for keys: the key another command has, once pressed (a toast says which). */
  const waiting = () => (pending ? formatKey(pending) : t('Press keys…'))

  const button = (at: number | 'add', label: string, className = 'palette-keys', aria?: string) => (
    <button
      key={at}
      className={`${className}${slot === at ? ' recording' : ''}`}
      title={at === 'add' && keys.length > 0 ? t('Add another shortcut') : title}
      aria-label={slot === at ? undefined : aria}
      onClick={(e) => {
        e.stopPropagation()
        start(at)
      }}
      onKeyDown={record}
      onBlur={() => slot === at && stop()}
    >
      {slot === at ? waiting() : label}
    </button>
  )

  if (keys.length === 0) return button('add', t('Set shortcut'))
  return (
    <span className="shortcut-keys">
      {keys.map((key, i) => button(i, formatKey(key)))}
      {(keys.length < MAX_KEYS || slot === 'add') && button('add', '+', 'shortcut-add', t('Add another shortcut'))}
    </span>
  )
}
