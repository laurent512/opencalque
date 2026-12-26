import { ADDED_BY_COMMANDS, allCommands, execute } from './commands'
import { t } from './i18n'
import { SpeakerIconOf } from './panels/speakers'
import type { SpeakerId } from './ai/experts'

/*
 * Edit › Added by: what the Assistant, or one of its experts, added to the drawing through the
 * proposals the person approved, read from `origin` (`ai/history.ts`). One line a speaker, greyed
 * when it added nothing.
 */

export { ADDED_BY_COMMANDS }

export function AddedByList() {
  const commands = allCommands()
  return (
    <>
      {ADDED_BY_COMMANDS.map((id) => {
        const command = commands.find((c) => c.id === id)
        if (!command) return null
        const speaker = id.slice('assistant.selectAddedBy.'.length) as SpeakerId
        return (
          <button key={id} role="menuitem" disabled={command.when ? !command.when() : false} onClick={() => execute(command)}>
            <span className="menu-check" />
            <SpeakerIconOf id={speaker} size={14} />
            <span className="menu-title">{t(command.title)}</span>
          </button>
        )
      })}
    </>
  )
}
