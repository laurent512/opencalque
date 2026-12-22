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

/** The points of a polyline of a DXF, in order. */
export const polylinePoints = (entity: ReturnType<typeof dxfEntities>[number]): number[][] => {
  const xs = entity.codes.filter(([code]) => code === 10).map(([, value]) => Number(value))
  const ys = entity.codes.filter(([code]) => code === 20).map(([, value]) => Number(value))
  return xs.map((x, i) => [x, ys[i]])
}

/** The straight lines a DXF draws in model space, each as [x1, y1, x2, y2]: its lines, and each stretch of its polylines. */
export const dxfLines = (dxf: string): number[][] =>
  dxfEntities(dxf).flatMap((entity) => {
    if (entity.type === 'LINE') return [[10, 20, 11, 21].map((code) => Number(entity.value(code)))]
    if (entity.type !== 'LWPOLYLINE') return []
    const points = polylinePoints(entity)
    const closed = (Number(entity.value(70)) & 1) === 1
    return points.slice(0, closed ? undefined : -1).map((p, i) => [...p, ...points[(i + 1) % points.length]])
  })
