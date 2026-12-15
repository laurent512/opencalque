/** The entities of a DXF, as code and value pairs: each its type and its first value for a code. */
export function dxfEntities(dxf: string): { type: string; value: (code: number) => string | undefined; codes: [number, string][] }[] {
  const rows = dxf.split('\n').map((row) => row.trim())
  const pairs: [number, string][] = []
  for (let i = 0; i + 1 < rows.length; i += 2) pairs.push([Number(rows[i]), rows[i + 1]])
  const start = pairs.findIndex(([code, value], i) => code === 2 && value === 'ENTITIES' && pairs[i - 1]?.[1] === 'SECTION')
  const out: ReturnType<typeof dxfEntities> = []
  for (let i = start + 1; i < pairs.length && pairs[i][1] !== 'ENDSEC'; i++) {
    if (pairs[i][0] !== 0) continue
    const codes: [number, string][] = []
    for (let j = i + 1; j < pairs.length && pairs[j][0] !== 0; j++) codes.push(pairs[j])
    out.push({ type: pairs[i][1], codes, value: (code) => codes.find(([each]) => each === code)?.[1] })
  }
  return out
}

/** The lines of a DXF, each as [x1, y1, x2, y2]. */
export const dxfLines = (dxf: string): number[][] => dxfEntities(dxf).filter((entity) => entity.type === 'LINE').map((entity) => [10, 20, 11, 21].map((code) => Number(entity.value(code))))
