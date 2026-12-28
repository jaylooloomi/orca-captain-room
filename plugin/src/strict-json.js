// Test bridge shared by the worker fixtures and the headless HTML panel.
export function strictJson(value) {
  const ancestors = new Set()
  function visit(v, path) {
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)) return
    if (typeof v !== 'object' || ancestors.has(v)) throw new TypeError('Non-JSON value at ' + path)
    ancestors.add(v)
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) visit(v[i], path + '[' + i + ']')
    } else {
      const proto = Object.getPrototypeOf(v)
      if (proto !== Object.prototype && proto !== null) throw new TypeError('Non-JSON object at ' + path)
      for (const key of Object.keys(v)) visit(v[key], path + '.' + key)
    }
    ancestors.delete(v)
  }
  visit(value, '$')
  return value
}
