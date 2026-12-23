// Run with Node 22.12+ and --experimental-strip-types.
import test from 'node:test'
import assert from 'node:assert/strict'
import { calculate } from '../frontend/src/grid.ts'

test('arithmetic, cell references and range functions', () => {
  const get = calculate(new Map(Object.entries({
    A1: '12', B1: '8', C1: '=A1*B1', A2: '3', B2: '4', C2: '=A2*B2',
    C3: '=SUM(C1:C2)', D1: '=AVERAGE(A1:B2)', D2: '=COUNT(A1:A8)',
    D3: '=(MIN(A1:B2)+MAX(A1:B2))/3', D4: '=A1+B1*2',
  })))
  assert.equal(get('C3'), 108)
  assert.equal(get('D1'), 6.75)
  assert.equal(get('D2'), 2)
  assert.equal(get('D3'), 5)
  assert.equal(get('D4'), 28)
})
test('cycles, invalid references, external functions and division by zero', () => {
  const get = calculate(new Map(Object.entries({
    A1: '=A2', A2: '=A1', A3: '=Z101', A4: '=1/0', A5: '=WEBSERVICE("https://example.invalid")',
  })))
  assert.equal(get('A1'), '#CYCLE!')
  assert.equal(get('A3'), '#REF!')
  assert.equal(get('A4'), '#DIV/0!')
  assert.ok(String(get('A5')).startsWith('#'))
})
