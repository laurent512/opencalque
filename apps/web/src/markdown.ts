/**
 * Markdown, as far as the answers the app shows use it: the replies to a report (Feedback) and
 * what the Assistant's model writes. Read into blocks and inline parts, which `Markdown` (`MarkdownText.tsx`) draws
 * as elements, never as HTML. Nothing here touches the DOM, so the site's worker can import it.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong' | 'em'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] }
  /** A picture, shown as a link to it: the app's pages load no pictures from elsewhere. */
  | { type: 'picture'; href: string }

/** How a column of a table is aligned, as its delimiter row says (`:--`, `:-:`, `--:`). */
export type Align = 'left' | 'center' | 'right' | null

export type Block =
  | { type: 'paragraph' | 'heading'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'code'; text: string }
  | { type: 'rule' }
  /** Every row has as many cells as the head. */
  | { type: 'table'; align: Align[]; head: string[]; rows: string[][] }

const LINK = /^https?:\/\/\S+$/
const INLINE =
  /(`+)([^]+?)\1|!\[[^\]\n]*\]\(([^)\s]+)\)|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^]+?)\*\*|(?<![\p{L}\p{N}_*])_([^_\n]+)_(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}*])\*([^*\n]+)\*(?![\p{L}\p{N}*])|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"’”])/gu

/** The inline parts of a text: bold, italic, code, links. Anything else, HTML included, stays text. */
export function inlines(text: string, depth = 0): Inline[] {
  const out: Inline[] = []
  const plain = (s: string) => {
    if (!s) return
    const last = out[out.length - 1]
    if (last?.type === 'text') last.text += s
    else out.push({ type: 'text', text: s })
  }
  // Deep nesting is no use to anyone: past a few levels the rest is text.
  if (depth > 4) return [{ type: 'text', text }]
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    plain(text.slice(at, m.index))
    at = m.index + m[0].length
    const [whole, , code, picture, label, href, strong, under, star, bare] = m
    if (code !== undefined) out.push({ type: 'code', text: code.trim() || code })
    else if (picture !== undefined) LINK.test(picture) ? out.push({ type: 'picture', href: picture }) : plain(whole)
    else if (label !== undefined) LINK.test(href) ? out.push({ type: 'link', href, children: inlines(label, depth + 1) }) : plain(whole)
    else if (strong !== undefined) out.push({ type: 'strong', children: inlines(strong, depth + 1) })
    else if (under !== undefined || star !== undefined) out.push({ type: 'em', children: inlines(under ?? star, depth + 1) })
    else if (bare !== undefined) out.push({ type: 'link', href: bare, children: [{ type: 'text', text: bare }] })
  }
  plain(text.slice(at))
  return out
}

const BULLET = /^ {0,3}[-*+] +(.*)$/
const NUMBERED = /^ {0,3}\d{1,9}[.)] +(.*)$/
const FENCE = /^ {0,3}(`{3,}|~{3,})/
/** The row under a table's head: dashes in each cell, a colon at the side it is aligned to. */
const DELIMITER = /^ {0,3}\|? *:?-+:? *(\| *:?-+:? *)*\|? *$/

/** The cells of a row of a table, split at each `|` that is neither escaped nor inside code. */
function cells(line: string): string[] {
  const row = line.trim().replace(/^\|/, '')
  const out: string[] = []
  let cell = ''
  let ticks = 0
  for (let i = 0; i < row.length; i++) {
    const c = row[i]
    if (c === '\\' && row[i + 1] === '|') {
      cell += '|'
      i++
    } else if (c === '`') {
      let run = 1
      while (row[i + run] === '`') run++
      ticks = ticks === 0 ? run : ticks === run ? 0 : ticks
      cell += row.slice(i, i + run)
      i += run - 1
    } else if (c === '|' && ticks === 0) {
      out.push(cell.trim())
      cell = ''
    } else cell += c
  }
  // A row ends with a `|` or without one: no empty cell after the last.
  if (cell.trim() || !row.trimEnd().endsWith('|')) out.push(cell.trim())
  return out
}

/** Whether the lines at `i` start a table: a row with a `|`, then the delimiter row, with as many cells. */
function tableAt(lines: string[], i: number): boolean {
  const head = lines[i]
  const under = lines[i + 1]
  if (!head?.includes('|') || under === undefined || !under.includes('-') || !DELIMITER.test(under)) return false
  if (!under.includes('|') && !head.trim().startsWith('|')) return false
  return cells(head).length === cells(under).length
}

/** The blocks of a text: paragraphs, headings, lists, quotes, code, rules, tables. */
export function blocks(text: string, depth = 0): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const fence = line.match(FENCE)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].trimStart().startsWith(fence[1])) body.push(lines[i++])
      i++
      out.push({ type: 'code', text: body.join('\n') })
      continue
    }
    if (tableAt(lines, i)) {
      const head = cells(line)
      const align = cells(lines[i + 1]).map((c): Align => (c.startsWith(':') ? (c.endsWith(':') ? 'center' : 'left') : c.endsWith(':') ? 'right' : null))
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        const row = cells(lines[i++])
        rows.push(head.map((_, n) => row[n] ?? ''))
      }
      out.push({ type: 'table', align, head, rows })
      continue
    }
    if (/^ {0,3}([-*_])( *\1){2,} *$/.test(line)) {
      out.push({ type: 'rule' })
      i++
      continue
    }
    const heading = line.match(/^ {0,3}#{1,6} +(.*?)[ #]*$/)
    if (heading) {
      out.push({ type: 'heading', text: heading[1] })
      i++
      continue
    }
    if (/^ {0,3}>/.test(line)) {
      const quoted: string[] = []
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) quoted.push(lines[i++].replace(/^ {0,3}> ?/, ''))
      out.push(depth < 3 ? { type: 'quote', blocks: blocks(quoted.join('\n'), depth + 1) } : { type: 'paragraph', text: quoted.join('\n') })
      continue
    }
    const listed = BULLET.test(line) ? BULLET : NUMBERED.test(line) ? NUMBERED : null
    if (listed) {
      const items: string[] = []
      while (i < lines.length && lines[i].trim()) {
        const item = lines[i].match(listed)
        if (item) items.push(item[1])
        else if (/^\s/.test(lines[i]) && items.length > 0) items[items.length - 1] += `\n${lines[i].trim()}`
        else break
        i++
      }
      out.push({ type: 'list', ordered: listed === NUMBERED, items })
      continue
    }
    const paragraph: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !FENCE.test(lines[i]) &&
      !/^ {0,3}(>|#{1,6} )/.test(lines[i]) &&
      !BULLET.test(lines[i]) &&
      !NUMBERED.test(lines[i]) &&
      // A table may follow a line of text with no blank line between, as models often write it.
      !(paragraph.length > 0 && tableAt(lines, i))
    )
      paragraph.push(lines[i++])
    out.push({ type: 'paragraph', text: paragraph.join('\n') })
  }
  return out
}
