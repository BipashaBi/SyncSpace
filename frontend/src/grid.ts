export const columns = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
export const rows = Array.from({ length: 100 }, (_, i) => i + 1)
export const address = (col: number, row: number) => columns[col] + (row + 1)
export const validCell = /^[A-Z]([1-9][0-9]?|100)$/
const numeric = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/

// Only local arithmetic, cell references and bounded rectangular ranges.
// The parser is also the allowlist for formulas exported to Excel.
export function calculate(cells: Map<string, string>) {
  const cache = new Map<string, string | number>()
  const pending = new Set<string>()
  function value(key: string): string | number {
    if (cache.has(key)) return cache.get(key)!
    if (!validCell.test(key)) return '#REF!'
    if (pending.has(key)) return '#CYCLE!'
    if (pending.size > 80) return '#LIMIT!'
    const raw = cells.get(key) || ''
    if (!raw.startsWith('=')) return numeric.test(raw) && Number.isFinite(+raw) ? Number(raw) : raw
    pending.add(key)
    const expression = raw.slice(1).toUpperCase().replace(/\s+/g, '')
    let pos = 0
    function read(addr: string) {
      const val = value(addr)
      if (typeof val === 'string' && val.startsWith('#')) throw Error(val)
      return val
    }
    function reference() {
      const addr = expression.slice(pos).match(/^[A-Z]\d{1,3}/)?.[0]
      if (!addr || !validCell.test(addr)) throw Error('#REF!')
      pos += addr.length
      return addr
    }
    function atom(): number {
      const tail = expression.slice(pos)
      const token = tail.match(/^(?:\d+\.?\d*|\.\d+)/)?.[0]
      if (token) {
        pos += token.length
        return Number(token)
      }
      if (tail[0] === '-') {
        pos++
        return -atom()
      }
      if (tail[0] === '(') {
        pos++
        const inner = sum()
        if (expression[pos++] !== ')') throw Error()
        return inner
      }
      const fn = tail.match(/^(SUM|AVERAGE|MIN|MAX|COUNT)\(/)
      if (fn) {
        pos += fn[0].length
        const start = reference()
        const end = expression[pos] === ':' ? (pos++, reference()) : start
        if (expression[pos++] !== ')') throw Error()
        const values: number[] = []
        const a = start.charCodeAt(0) - 65,
          b = end.charCodeAt(0) - 65,
          top = +start.slice(1),
          bottom = +end.slice(1)
        for (let c = Math.min(a, b); c <= Math.max(a, b); c++)
          for (let r = Math.min(top, bottom); r <= Math.max(top, bottom); r++) {
            const v = read(address(c, r - 1))
            if (typeof v === 'number') values.push(v)
          }
        if (fn[1] === 'COUNT') return values.length
        if (fn[1] === 'MIN') return values.length ? Math.min(...values) : 0
        if (fn[1] === 'MAX') return values.length ? Math.max(...values) : 0
        const total = values.reduce((a, b) => a + b, 0)
        return fn[1] === 'SUM' ? total : total / values.length
      }
      const v = read(reference())
      if (typeof v === 'string' && v !== '') throw Error('#VALUE!')
      return Number(v)
    }
    function product() {
      let n = atom()
      while (expression[pos] === '*' || expression[pos] === '/') {
        const op = expression[pos++],
          right = atom()
        if (op === '/' && right === 0) throw Error('#DIV/0!')
        n = op === '*' ? n * right : n / right
      }
      return n
    }
    function sum() {
      let n = product()
      while (expression[pos] === '+' || expression[pos] === '-') {
        const op = expression[pos++],
          right = product()
        n = op === '+' ? n + right : n - right
      }
      return n
    }
    try {
      if (expression.length > 512) throw Error('#LIMIT!')
      const v = sum()
      if (pos !== expression.length || !Number.isFinite(v)) throw Error()
      cache.set(key, Number(v.toPrecision(14)))
    } catch (e) {
      cache.set(key, e instanceof Error && e.message.startsWith('#') ? e.message : '#ERROR!')
    } finally {
      pending.delete(key)
    }
    return cache.get(key)!
  }
  return value
}
export const colors = {
  sky: ['E0F4FF', '073B5A', '0EA5E9'],
  ocean: ['092D49', 'F1FAFF', '38BDF8'],
  mint: ['DAF7EE', '09463E', '0C9989'],
  sand: ['FFF0D9', '66371D', 'EB8841'],
}
export type Palette = keyof typeof colors
