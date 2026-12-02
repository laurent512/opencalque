/**
 * Whether two results are the same value: numbers, strings, booleans and null by value (NaN equal
 * to itself), arrays and plain objects part by part, maps by their entries in order. What a query
 * gives is a value, so this is how two of them compare, whatever objects hold them; a function is
 * equal only to itself.
 */
export function equalValues(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') return Number.isNaN(a) && Number.isNaN(b)
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!equalValues(a[i], b[i])) return false
    return true
  }
  if (Array.isArray(b)) return false
  if (a instanceof Map) {
    if (!(b instanceof Map) || a.size !== b.size) return false
    const [left, right] = [[...a], [...b]]
    for (let i = 0; i < left.length; i++) if (!equalValues(left[i][0], right[i][0]) || !equalValues(left[i][1], right[i][1])) return false
    return true
  }
  if (b instanceof Map || Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false
    if (!equalValues((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false
  }
  return true
}
