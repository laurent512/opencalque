import { describe, expect, it } from 'vitest'
import { blocks, inlines } from './markdown'

describe('Markdown as answers are written', () => {
  it('reads paragraphs, headings, lists, quotes, code and rules', () => {
    const text = [
      'Danke für Ihre Meldung!',
      '',
      '- **Türen**: Art',
      '- **Fenster**: Flügel',
      '  und Verglasung',
      '',
      '1. Worum geht es?',
      '2. Wie oft?',
      '',
      '> 1. Ca. 3 bis 4.',
      '> Ja.',
      '',
      '---',
      '',
      '### Recent errors',
      '',
      '````',
      'TypeError: x',
      '```',
      '````',
    ].join('\n')
    expect(blocks(text)).toEqual([
      { type: 'paragraph', text: 'Danke für Ihre Meldung!' },
      { type: 'list', ordered: false, items: ['**Türen**: Art', '**Fenster**: Flügel\nund Verglasung'] },
      { type: 'list', ordered: true, items: ['Worum geht es?', 'Wie oft?'] },
      { type: 'quote', blocks: [{ type: 'list', ordered: true, items: ['Ca. 3 bis 4.'] }, { type: 'paragraph', text: 'Ja.' }] },
      { type: 'rule' },
      { type: 'heading', text: 'Recent errors' },
      { type: 'code', text: 'TypeError: x\n```' },
    ])
  })

  it('reads bold, italics, code and links, and keeps anything else as text', () => {
    expect(inlines('**Wand** and _here_ `Shift+X` [2.2.0](https://github.com/o/r/releases/tag/v2.2.0) <b>no</b>')).toEqual([
      { type: 'strong', children: [{ type: 'text', text: 'Wand' }] },
      { type: 'text', text: ' and ' },
      { type: 'em', children: [{ type: 'text', text: 'here' }] },
      { type: 'text', text: ' ' },
      { type: 'code', text: 'Shift+X' },
      { type: 'text', text: ' ' },
      { type: 'link', href: 'https://github.com/o/r/releases/tag/v2.2.0', children: [{ type: 'text', text: '2.2.0' }] },
      { type: 'text', text: ' <b>no</b>' },
    ])
  })

  it('links only web addresses', () => {
    expect(inlines('[click](javascript:alert(1))')).toEqual([{ type: 'text', text: '[click](javascript:alert(1))' }])
    expect(inlines('see https://opencalque.com.')).toEqual([
      { type: 'text', text: 'see ' },
      { type: 'link', href: 'https://opencalque.com', children: [{ type: 'text', text: 'https://opencalque.com' }] },
      { type: 'text', text: '.' },
    ])
    expect(inlines('![Picture 1 taken in the app](https://opencalque.com/api/feedback/files/a/picture-1.png)')).toEqual([{ type: 'picture', href: 'https://opencalque.com/api/feedback/files/a/picture-1.png' }])
  })

  it('leaves underscores inside words alone', () => {
    expect(inlines('snake_case_name')).toEqual([{ type: 'text', text: 'snake_case_name' }])
  })

  it('reads tables, aligned as their delimiter row says, after a line of text or not', () => {
    const text = ['Here are the rooms:', '| Room | Area |', '|:-----|-----:|', '| **Kitchen** | 12.5 m² |', '| Bath `a|b` | 4 m² | extra |', '| Hall |', '', 'Total 18.5 m².'].join('\n')
    expect(blocks(text)).toEqual([
      { type: 'paragraph', text: 'Here are the rooms:' },
      {
        type: 'table',
        align: ['left', 'right'],
        head: ['Room', 'Area'],
        rows: [
          ['**Kitchen**', '12.5 m²'],
          ['Bath `a|b`', '4 m²'],
          ['Hall', ''],
        ],
      },
      { type: 'paragraph', text: 'Total 18.5 m².' },
    ])
    expect(blocks('a | b\n--- | :-:\n1 | 2')).toEqual([{ type: 'table', align: [null, 'center'], head: ['a', 'b'], rows: [['1', '2']] }])
    expect(blocks('| a \\| b | c |\n|---|---|')).toEqual([{ type: 'table', align: [null, null], head: ['a | b', 'c'], rows: [] }])
  })

  it('reads no table where the delimiter row does not match its head', () => {
    expect(blocks('a | b\n---')).toEqual([{ type: 'paragraph', text: 'a | b\n---' }])
    expect(blocks('| a | b |\n|---|')).toEqual([{ type: 'paragraph', text: '| a | b |\n|---|' }])
  })
})
