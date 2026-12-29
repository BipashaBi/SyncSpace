import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { run } from './crdt.mjs'

function restore(state) {
  const doc = new Y.Doc()
  doc.get('root', Y.XmlText)
  Y.applyUpdate(doc, Buffer.from(state, 'base64'))
  return doc
}
function edit(state, fn) {
  const doc = restore(state)
  const clock = Y.encodeStateVector(doc)
  fn(doc, doc.get('root', Y.XmlText).toDelta()[0].insert)
  return Buffer.from(Y.encodeStateAsUpdate(doc, clock)).toString('base64')
}
const { state } = run({ seed: { blocks: [{ text: 'Hello' }] } })
test('same-position inserts converge in either order, including duplicates', () => {
  const inserts = Array.from({ length: 10 }, (_, i) =>
    edit(state, (_, p) => p.insert(3, String(i))),
  )
  const left = run({ state, updates: inserts })
  const right = run({ state, updates: [...inserts.reverse(), ...inserts] })
  const text = (r) =>
    restore(r.state)
      .get('root', Y.XmlText)
      .toDelta()[0]
      .insert.toDelta()
      .map((p) => (typeof p.insert === 'string' ? p.insert : ''))
      .join('')
  assert.ok(left.accepted.every(Boolean) && right.accepted.every(Boolean))
  assert.equal(text(left), text(right))
  assert.equal(text(left).length, 15)
  for (let i = 0; i < 10; i++) assert.equal(text(left).split(String(i)).length, 2)
})
test('invalid peer operations do not poison the rest of a batch', () => {
  const updates = [
    'not an update',
    edit(state, (_, p) => p.setAttribute('__tag', 'script')),
    edit(state, (_, p) => p.setAttribute('__style', 'background: url(https://example.invalid)')),
    edit(state, (_, p) => p.setAttribute('onclick', 'unsupported')),
    edit(state, (doc) => doc.getMap('other').set('unexpected', true)),
    edit(state, (_, p) => p.setAttribute('__style', 'font-size: 18px; font-family: Georgia;')),
    edit(state, (_, p) => p.insert(2, '<b>literal text</b>')),
  ]
  const result = run({ state, updates })
  assert.deepEqual(result.accepted, [false, false, false, false, false, true, true])
})
test('title and text formatting accepts only supported alignments and hex colours', () => {
  const title = (key, value) => edit(state, (doc) => doc.getMap('titleFormat').set(key, value))
  const text = (style) => edit(state, (_, p) => p.toDelta()[0].insert.set('__style', style))
  const updates = [
    title('align', 'end'),
    title('color', 'red'),
    title('other', '#112233'),
    title('color', ['#112233']),
    text('color: #fff;'),
    text('color: #000000; background: red'),
    text('color: url(https://example.invalid);'),
    title('align', 'center'),
    title('color', '#0f4C81'),
    text('font-size: 20px; color: #136def; font-family: Georgia;'),
  ]
  const result = run({ state, updates })
  assert.deepEqual(result.accepted, [
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
    true,
  ])
  assert.deepEqual(restore(result.state).getMap('titleFormat').toJSON(), {
    align: 'center',
    color: '#0f4C81',
  })
})
test('a missing predecessor cannot get a false acknowledgement', () => {
  const first = edit(state, (_, p) => p.insert(1, 'abc'))
  const next = run({ state, updates: [first] })
  const second = edit(next.state, (_, p) => p.insert(2, 'def'))
  assert.deepEqual(run({ state, updates: [second] }).accepted, [false])
  assert.deepEqual(run({ state, updates: [first, second] }).accepted, [true, true])
})

function mutate(kind, snapshot, action) {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, Buffer.from(snapshot, 'base64'))
  const clock = Y.encodeStateVector(doc)
  action(kind === 'presentation' ? doc.getArray('slides') : doc.getMap('cells'))
  return Buffer.from(Y.encodeStateAsUpdate(doc, clock)).toString('base64')
}
test('independent spreadsheet edits merge and invalid cells are rejected', () => {
  const kind = 'spreadsheet'
  const { state } = run({ seed: { kind } })
  const changes = [
    ['A1', '3'],
    ['B1', '4'],
    ['C1', '=A1+B1'],
    ['AA2', 'ignored'],
  ].map(([key, value]) => mutate(kind, state, (cells) => cells.set(key, value)))
  const result = run({ kind, state, updates: changes })
  assert.deepEqual(result.accepted, [true, true, true, false])
  const doc = new Y.Doc()
  Y.applyUpdate(doc, Buffer.from(result.state, 'base64'))
  assert.deepEqual(doc.getMap('cells').toJSON(), { A1: '3', B1: '4', C1: '=A1+B1' })
})
test('slide titles merge concurrently and the last slide cannot be deleted', () => {
  const kind = 'presentation'
  const { state } = run({ seed: { kind } })
  const changes = ['A', 'B'].map((v) =>
    mutate(kind, state, (slides) => slides.get(0).get('heading').insert(0, v)),
  )
  const invalid = mutate(kind, state, (slides) => slides.delete(0, 1))
  const result = run({ kind, state, updates: [...changes, invalid] })
  assert.deepEqual(result.accepted, [true, true, false])
  const doc = new Y.Doc()
  Y.applyUpdate(doc, Buffer.from(result.state, 'base64'))
  assert.equal(
    doc.getArray('slides').get(0).get('heading').toString().split('').sort().join(''),
    'AB',
  )
})

test('shared tables require a row, cells and supported formatting', () => {
  function table(change) {
    return edit(state, (doc) => {
      function add(parent, type) {
        const item = new Y.XmlText()
        parent.insertEmbed(0, item)
        item.setAttribute('__type', type)
        return item
      }
      const root = doc.get('root', Y.XmlText)
      const grid = add(root, 'table')
      const row = add(grid, 'tablerow')
      const cell = add(row, 'tablecell')
      cell.setAttribute('__headerState', 1)
      cell.setAttribute('__colSpan', 1)
      add(cell, 'paragraph')
      change({ root, grid, row, cell, add })
    })
  }
  const updates = [
    table(({ grid }) => grid.insert(0, 'invalid')),
    table(({ row, add }) => add(row, 'paragraph')),
    table(({ cell }) => cell.setAttribute('__colSpan', 500)),
    table(({ cell }) => cell.setAttribute('__backgroundColor', 'red')),
    table(({ cell, add }) => add(cell, 'table')),
    table(() => {}),
  ]
  assert.deepEqual(run({ state, updates }).accepted, [false, false, false, false, false, true])
})
