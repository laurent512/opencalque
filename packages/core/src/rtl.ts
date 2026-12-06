/**
 * Right-to-left text for writers that place letters one by one (the PDF writer, `pdf.ts`): a line
 * in Arabic or Hebrew, as typed, made into the signs to draw from left to right. A browser does
 * this itself for the canvas and SVG; a PDF has to be given it done.
 *
 * Arabic is shaped first: each letter takes the form its neighbours ask for (on its own, at the end
 * of a word, at its start, in its middle), as the Presentation Forms of Unicode have them, and lam
 * before alef becomes their one sign. Marks (vowels, Hebrew points) stay with their letter. Then the
 * line is put in the order it is read on the page, a simplified Unicode bidirectional algorithm
 * for one line: its direction is that of its first letter; Arabic and Hebrew are read right to left,
 * other letters and numbers left to right (a number keeps its digits, and the points or commas
 * between them, in order); what is neither (spaces, punctuation) goes with the letters on both sides
 * of it when they go the same way, else with the line; and brackets read right to left are turned.
 * Embeddings, isolates and explicit marks of direction are not followed.
 */

/** Each Arabic letter that changes form: its code, then its isolated, final, initial and medial forms (0: none), in hex. From Unicode's decompositions of the Presentation Forms, those Noto Sans Arabic draws. */
const FORMS =
  '621,fe80,0,0,0 622,fe81,fe82,0,0 623,fe83,fe84,0,0 624,fe85,fe86,0,0 625,fe87,fe88,0,0 626,fe89,fe8a,fe8b,fe8c 627,fe8d,fe8e,0,0 '+
  '628,fe8f,fe90,fe91,fe92 629,fe93,fe94,0,0 62a,fe95,fe96,fe97,fe98 62b,fe99,fe9a,fe9b,fe9c 62c,fe9d,fe9e,fe9f,fea0 62d,fea1,fea2,fea3,fea4 '+
  '62e,fea5,fea6,fea7,fea8 62f,fea9,feaa,0,0 630,feab,feac,0,0 631,fead,feae,0,0 632,feaf,feb0,0,0 633,feb1,feb2,feb3,feb4 '+
  '634,feb5,feb6,feb7,feb8 635,feb9,feba,febb,febc 636,febd,febe,febf,fec0 637,fec1,fec2,fec3,fec4 638,fec5,fec6,fec7,fec8 '+
  '639,fec9,feca,fecb,fecc 63a,fecd,fece,fecf,fed0 641,fed1,fed2,fed3,fed4 642,fed5,fed6,fed7,fed8 643,fed9,feda,fedb,fedc '+
  '644,fedd,fede,fedf,fee0 645,fee1,fee2,fee3,fee4 646,fee5,fee6,fee7,fee8 647,fee9,feea,feeb,feec 648,feed,feee,0,0 649,feef,fef0,fbe8,fbe9 '+
  '64a,fef1,fef2,fef3,fef4 671,fb50,fb51,0,0 677,fbdd,0,0,0 679,fb66,fb67,fb68,fb69 67a,fb5e,fb5f,fb60,fb61 67b,fb52,fb53,fb54,fb55 '+
  '67e,fb56,fb57,fb58,fb59 67f,fb62,fb63,fb64,fb65 680,fb5a,fb5b,fb5c,fb5d 683,fb76,fb77,fb78,fb79 684,fb72,fb73,fb74,fb75 '+
  '686,fb7a,fb7b,fb7c,fb7d 687,fb7e,fb7f,fb80,fb81 688,fb88,fb89,0,0 68c,fb84,fb85,0,0 68d,fb82,fb83,0,0 68e,fb86,fb87,0,0 691,fb8c,fb8d,0,0 '+
  '698,fb8a,fb8b,0,0 6a4,fb6a,fb6b,fb6c,fb6d 6a6,fb6e,fb6f,fb70,fb71 6a9,fb8e,fb8f,fb90,fb91 6ad,fbd3,fbd4,fbd5,fbd6 6af,fb92,fb93,fb94,fb95 '+
  '6b1,fb9a,fb9b,fb9c,fb9d 6b3,fb96,fb97,fb98,fb99 6ba,fb9e,fb9f,0,0 6bb,fba0,fba1,fba2,fba3 6be,fbaa,fbab,fbac,fbad 6c0,fba4,fba5,0,0 '+
  '6c1,fba6,fba7,fba8,fba9 6c5,fbe0,fbe1,0,0 6c6,fbd9,fbda,0,0 6c7,fbd7,fbd8,0,0 6c8,fbdb,fbdc,0,0 6c9,fbe2,fbe3,0,0 6cb,fbde,fbdf,0,0 '+
  '6cc,fbfc,fbfd,fbfe,fbff 6d0,fbe4,fbe5,fbe6,fbe7 6d2,fbae,fbaf,0,0 6d3,fbb0,fbb1,0,0 '

/** Lam followed by these alefs is one sign: isolated, and final (after a letter that joins it). */
const LAM_ALEF: Record<number, [number, number]> = { 0x622: [0xfef5, 0xfef6], 0x623: [0xfef7, 0xfef8], 0x625: [0xfef9, 0xfefa], 0x627: [0xfefb, 0xfefc] }
const LAM = 0x644

let forms: Map<number, number[]> | null = null
const formsOf = (code: number) => {
  forms ??= new Map(FORMS.trim().split(/\s+/).map((row) => {
    const [code, ...each] = row.split(',').map((hex) => parseInt(hex, 16))
    return [code, each]
  }))
  return forms.get(code)
}

/** Marks that sit on a letter and take no room: vowels and other signs of Arabic and Hebrew, and any other combining mark. */
const isMark = (char: string) => /\p{M}/u.test(char)
/** Whether a character is of a script written right to left (Hebrew, Arabic and those near them), not counting their digits. */
const isRtl = (code: number) =>
  ((code >= 0x590 && code <= 0x8ff) || (code >= 0xfb1d && code <= 0xfdff) || (code >= 0xfe70 && code <= 0xfefe) || (code >= 0x10800 && code <= 0x10fff) || (code >= 0x1e800 && code <= 0x1efff)) && !isDigit(code)
const isDigit = (code: number) => (code >= 0x30 && code <= 0x39) || (code >= 0x660 && code <= 0x669) || (code >= 0x6f0 && code <= 0x6f9)

/** Whether a line has anything written right to left, which `visualLine` would change. */
export const hasRtl = (text: string): boolean => [...text].some((char) => isRtl(char.codePointAt(0)!))

/** How a character joins its neighbours: on both sides (D), only to the one before it (R), or to none (U); a mark is passed over (T); a tatweel or a zero-width joiner joins on both sides with no form of its own (C). */
function joining(char: string): 'D' | 'R' | 'U' | 'T' | 'C' {
  if (isMark(char)) return 'T'
  const code = char.codePointAt(0)!
  if (code === 0x640 || code === 0x200d) return 'C'
  const each = formsOf(code)
  return !each ? 'U' : each[2] || each[3] ? 'D' : each[1] ? 'R' : 'U'
}

/** One sign to draw, and where in the line as typed it comes from (its first character). */
export interface Sign {
  text: string
  from: number
}

/** The Arabic of a line in the forms its letters take, each sign with where it comes from; lam and alef make one sign, from the lam. */
function shape(chars: string[]): Sign[] {
  const kinds = chars.map(joining)
  // The nearest character before or after `i` that is not a mark.
  const near = (i: number, by: 1 | -1) => {
    for (let j = i + by; j >= 0 && j < chars.length; j += by) if (kinds[j] !== 'T') return j
    return -1
  }
  const joinsAfter = (j: number) => j >= 0 && (kinds[j] === 'D' || kinds[j] === 'C')
  const joinsBefore = (j: number) => j >= 0 && (kinds[j] === 'D' || kinds[j] === 'R' || kinds[j] === 'C')
  const signs: Sign[] = []
  for (let i = 0; i < chars.length; i++) {
    const code = chars[i].codePointAt(0)!
    const before = near(i, -1)
    const joined = joinsAfter(before)
    // Lam then alef (marks between them allowed): one sign, final when the letter before joins it.
    const next = near(i, 1)
    if (code === LAM && next >= 0 && LAM_ALEF[chars[next].codePointAt(0)!]) {
      const pair = LAM_ALEF[chars[next].codePointAt(0)!]
      signs.push({ text: String.fromCodePoint(pair[joined ? 1 : 0]), from: i })
      // The marks between them stay, after the sign; the alef is in it.
      for (let j = i + 1; j < next; j++) signs.push({ text: chars[j], from: j })
      i = next
      continue
    }
    const each = formsOf(code)
    if (!each || kinds[i] === 'T') {
      signs.push({ text: chars[i], from: i })
      continue
    }
    const after = kinds[i] === 'D' && joinsBefore(next)
    const [isolated, final, initial, medial] = each
    const form = joined && after && medial ? medial : joined && final ? final : after && initial ? initial : isolated
    signs.push({ text: String.fromCodePoint(form || code), from: i })
  }
  return signs
}

/**
 * The runs of a line (pieces set apart in it, or the whole line as one) in the order they show,
 * each made of its own signs: a run in a part read right to left comes where it shows, turned
 * round, and a run that the order cuts apart (a number in it) is as many pieces.
 */
export function visualRuns<R extends { text: string }>(runs: R[]): R[] {
  const owner = runs.flatMap((run, r) => [...run.text].map(() => r))
  const out: R[] = []
  let last = -1
  for (const { text, from } of visualLine(runs.map((run) => run.text).join(''))) {
    const r = owner[from]
    if (r === last) out[out.length - 1] = { ...out[out.length - 1], text: out[out.length - 1].text + text }
    else out.push({ ...runs[r], text })
    last = r
  }
  return out
}

/** Brackets and their like, which a part read right to left shows turned. */
const MIRRORED: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«', '‹': '›', '›': '‹' }

/**
 * A line as it is to be drawn from left to right: its signs (Arabic shaped, marks after their
 * letter), in the order they show on the page, each with where it comes from in the line as typed.
 * A line with nothing written right to left comes back as it is, a sign a character.
 */
export function visualLine(text: string): Sign[] {
  const chars = [...text]
  if (!chars.some((char) => isRtl(char.codePointAt(0)!))) return chars.map((char, from) => ({ text: char, from }))
  const signs = shape(chars)
  // How each sign reads: right to left (R), left to right (L), a number (N), a mark (M, as its letter), or neither (-).
  const kind = signs.map(({ text }) => {
    const code = text.codePointAt(0)!
    return isMark(text) ? 'M' : isRtl(code) ? 'R' : isDigit(code) ? 'N' : /\p{L}/u.test(text) ? 'L' : '-'
  })
  // A point, a comma, a colon or a slash between two digits is part of the number.
  for (let i = 1; i + 1 < kind.length; i++) if (kind[i] === '-' && kind[i - 1] === 'N' && kind[i + 1] === 'N' && /^[.,:/٫٬]$/.test(signs[i].text)) kind[i] = 'N'
  const first = kind.find((k) => k === 'R' || k === 'L')
  const rtl = first === 'R'
  // A number reads as the letters before it do (the line, with none): right to left among Arabic or Hebrew.
  let strong: 'R' | 'L' = rtl ? 'R' : 'L'
  const side: ('R' | 'L' | '-')[] = kind.map((k) => {
    if (k === 'R' || k === 'L') return (strong = k)
    return k === 'N' ? strong : '-'
  })
  // What is neither goes with the letters on both sides when they read the same way, else with the line.
  for (let i = 0; i < side.length; i++) {
    if (side[i] !== '-' || kind[i] === 'M') continue
    let j = i
    while (j < side.length && side[j] === '-' && kind[j] !== 'M') j++
    const before = i > 0 ? side[i - 1] : rtl ? 'R' : 'L'
    const after = j < side.length ? side[j] : rtl ? 'R' : 'L'
    const resolved = before === after && before !== '-' ? before : rtl ? 'R' : 'L'
    for (let k = i; k < j; k++) side[k] = resolved
    i = j - 1
  }
  // Levels: a line read right to left is at 1, what reads left to right in it at 2; else 0 and 1. Numbers among Arabic or Hebrew are a level above them.
  const level = signs.map((_, i) => {
    if (kind[i] === 'M') return -1
    if (kind[i] === 'N') return side[i] === 'R' ? 2 : rtl ? 2 : 0
    return side[i] === 'R' ? 1 : rtl ? 2 : 0
  })
  for (let i = 0; i < level.length; i++) if (level[i] < 0) level[i] = i > 0 ? level[i - 1] : rtl ? 1 : 0
  // Spaces at the end of the line stay at its end.
  for (let i = level.length - 1; i >= 0 && /^\s$/u.test(signs[i].text); i--) level[i] = rtl ? 1 : 0
  // Each letter with its marks, kept together and in that order.
  const clusters: { signs: Sign[]; level: number }[] = []
  signs.forEach((sign, i) => {
    if (kind[i] === 'M' && clusters.length > 0) clusters[clusters.length - 1].signs.push(sign)
    else clusters.push({ signs: [sign], level: level[i] })
  })
  // From the highest level down to the lowest odd one, every stretch at least that high is turned round.
  const highest = Math.max(...clusters.map((c) => c.level))
  const lowestOdd = Math.min(...clusters.map((c) => c.level).filter((l) => l % 2 === 1))
  for (let at = highest; at >= lowestOdd; at--) {
    for (let i = 0; i < clusters.length; i++) {
      if (clusters[i].level < at) continue
      let j = i
      while (j < clusters.length && clusters[j].level >= at) j++
      clusters.splice(i, j - i, ...clusters.slice(i, j).reverse())
      i = j
    }
  }
  return clusters.flatMap(({ signs, level }) => (level % 2 === 1 ? signs.map((sign) => (MIRRORED[sign.text] ? { ...sign, text: MIRRORED[sign.text] } : sign)) : signs))
}
