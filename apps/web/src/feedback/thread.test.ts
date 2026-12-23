import { describe, expect, it } from 'vitest'
import { commentBody, issueBody } from './report'
import { readable, REPLY_MARK, replyBody, speakerOf } from './thread'

describe('what the person reads of their thread', () => {
  it('leaves out the environment and the notes written for maintainers', () => {
    const body = issueBody({ kind: 'idea', title: 'Styles', description: 'Wall types, please', environment: { Version: '2.1.0', Language: 'de' } })
    expect(readable(body)).toBe('Wall types, please')
    const named = commentBody({ kind: 'idea', title: '#30 Antworten', description: 'Ja', environment: {} })
    expect(readable(named)).toBe('**#30 Antworten**\n\nJa')
    expect(readable(replyBody('Thanks, it works'))).toBe('Thanks, it works')
    // What was attached shows for itself, without a heading over it.
    expect(readable(replyBody('', '### Attached\n\n![Picture 1 taken in the app](https://x/picture-1.png)'))).toBe('![Picture 1 taken in the app](https://x/picture-1.png)')
  })

  it('shows a name written with @ as it was typed', () => {
    expect(readable(replyBody('ask @someone'))).toBe('ask @someone')
  })

  it('tells the person’s replies from reports that only named the issue, the project and anyone else', () => {
    const bot = 'opencalque-feedback[bot]'
    expect(speakerOf({ user: { login: bot }, body: replyBody('yes') }, bot)).toEqual({ from: 'you' })
    expect(speakerOf({ user: { login: bot }, body: commentBody({ kind: 'bug', title: '#30 still', description: '', environment: {} }) }, bot)).toEqual({ from: 'app' })
    expect(speakerOf({ user: { login: 'laurent512' }, author_association: 'OWNER', body: 'Danke' }, bot)).toEqual({ from: 'team' })
    // Someone on GitHub copying the mark is still someone on GitHub.
    expect(speakerOf({ user: { login: 'visitor' }, author_association: 'NONE', body: `me ${REPLY_MARK}` }, bot)).toEqual({ from: 'someone', name: 'visitor' })
  })
})
