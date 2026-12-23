import type { ReactNode } from 'react'
import { t } from './i18n'
import { blocks, inlines, type Block, type Inline } from './markdown'

/**
 * Markdown drawn as elements (`markdown.ts`): nothing in it is read as HTML. `link` lets a caller
 * draw some links or pictures its own way (the Feedback window shows the files of a report); it
 * returns undefined for those it leaves to the default.
 */
export function Markdown({ text, link }: { text: string; link?: (part: Extract<Inline, { type: 'link' | 'picture' }>, key: number) => ReactNode | undefined }) {
  const inline = (part: Inline, i: number): ReactNode => {
    switch (part.type) {
      case 'text':
        return part.text
      case 'strong':
        return <strong key={i}>{part.children.map(inline)}</strong>
      case 'em':
        return <em key={i}>{part.children.map(inline)}</em>
      case 'code':
        return <code key={i}>{part.text}</code>
      case 'link':
      case 'picture':
        return (
          link?.(part, i) ?? (
            <a key={i} href={part.href} target="_blank" rel="noreferrer">
              {part.type === 'link' ? part.children.map(inline) : t('Picture')}
            </a>
          )
        )
    }
  }
  const row = (cells: string[], align: (string | null)[], head: boolean) =>
    cells.map((cell, j) => {
      const style = align[j] ? { textAlign: align[j] as 'left' | 'center' | 'right' } : undefined
      return head ? (
        <th key={j} style={style}>
          {inlines(cell).map(inline)}
        </th>
      ) : (
        <td key={j} style={style}>
          {inlines(cell).map(inline)}
        </td>
      )
    })
  const block = (b: Block, i: number): ReactNode => {
    switch (b.type) {
      case 'paragraph':
        return <p key={i}>{inlines(b.text).map(inline)}</p>
      case 'heading':
        return <h4 key={i}>{inlines(b.text).map(inline)}</h4>
      case 'list': {
        const items = b.items.map((item, j) => <li key={j}>{inlines(item).map(inline)}</li>)
        return b.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>
      }
      case 'quote':
        return <blockquote key={i}>{b.blocks.map(block)}</blockquote>
      case 'code':
        return <pre key={i}>{b.text}</pre>
      case 'rule':
        return <hr key={i} />
      case 'table':
        // In a wrapper that scrolls sideways, so that a wide table does not widen a narrow panel.
        return (
          <div key={i} className="markdown-table">
            <table>
              <thead>
                <tr>{row(b.head, b.align, true)}</tr>
              </thead>
              <tbody>
                {b.rows.map((cells, j) => (
                  <tr key={j}>{row(cells, b.align, false)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )
    }
  }
  return <div className="markdown">{blocks(text).map(block)}</div>
}
