import { describe, expect, it } from 'vitest'
import { stepsOf } from './devNote'

describe('a note of what to try, as its window shows it', () => {
  it('takes its first heading as its title and its list as the steps', () => {
    const note = stepsOf('## #135 : la note\n\nCe qui change.\n\n1. Ouvrir **View**.\n2. Cliquer.\n   Puis attendre.\n- Regarder `x`.\n')
    expect(note).toEqual({ title: '#135 : la note', intro: ['Ce qui change.'], steps: ['Ouvrir **View**.', 'Cliquer.\nPuis attendre.', 'Regarder `x`.'] })
  })
  it('has no steps, or no title, when the note has none', () => {
    expect(stepsOf('Rien à essayer.')).toEqual({ title: null, intro: ['Rien à essayer.'], steps: [] })
    expect(stepsOf('')).toEqual({ title: null, intro: [], steps: [] })
  })
})
