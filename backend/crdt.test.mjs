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
test('file names and document headings are independent, including empty values', () => {
  const change = edit(state, (doc) => doc.getText('title').insert(0, 'Printed heading'))
  const blank = run({ state, updates: [change] })
  assert.equal(blank.title, '')
  const rename = edit(blank.state, (doc) => doc.getMap('file').set('name', 'Draft 2'))
  const named = run({ state: blank.state, updates: [rename] })
  assert.equal(named.title, 'Draft 2')
  assert.equal(restore(named.state).getText('title').toString(), 'Printed heading')
  const clear = edit(named.state, (doc) => doc.getText('title').delete(0, 'Printed heading'.length))
  assert.equal(run({ state: named.state, updates: [clear] }).title, 'Draft 2')
})
test('old snapshots retain both titles and a simultaneous explicit rename takes precedence', () => {
  // Build a pre-split snapshot without a file map.
  const old = new Y.Doc()
  old.getText('title').insert(0, 'Original')
  const root = old.get('root', Y.XmlText)
  root.setAttribute('__type', 'root')
  const paragraph = new Y.XmlText()
  root.insertEmbed(0, paragraph)
  paragraph.setAttribute('__type', 'paragraph')
  const state = Buffer.from(Y.encodeStateAsUpdate(old)).toString('base64')
  assert.equal(run({ state }).title, 'Original')
  const change = edit(state, (doc) => {
    const heading = doc.getText('title')
    doc.getMap('file').set('originalName', heading.toString())
    heading.insert(heading.length, ' heading')
  })
  assert.equal(run({ state, updates: [change] }).title, 'Original')
  const rename = edit(state, (doc) => doc.getMap('file').set('name', 'New file'))
  for (const updates of [
    [change, rename],
    [rename, change],
  ]) {
    const result = run({ state, updates })
    assert.deepEqual(result.accepted, [true, true])
    assert.equal(result.title, 'New file')
    assert.equal(restore(result.state).getText('title').toString(), 'Original heading')
  }
})
test('file metadata accepts only bounded single-line names', () => {
  const name = (key, value) => edit(state, (doc) => doc.getMap('file').set(key, value))
  const updates = [
    name('unknown', 'unexpected'),
    name('originalName', new Y.Text()),
    name('name', 'a'.repeat(513)),
    name('name', 'two\nlines'),
    name('name', 'Final report'),
  ]
  const result = run({ state, updates })
  assert.deepEqual(result.accepted, [false, false, false, false, true])
  assert.equal(result.title, 'Final report')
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

test('images require validated files in this document and support independent edits', () => {
  const id = 'b'.repeat(64)
  const imageIDs = [id]
  function image(attrs = {}, nested = false) {
    return edit(state, (doc, p) => {
      const node = new Y.XmlElement()
      const data = {
        __type: 'document-image',
        __fileId: id,
        __align: 'center',
        __percent: 60,
        __wrap: false,
        __caption: '',
        __alt: '',
        ...attrs,
      }
      for (const [key, value] of Object.entries(data)) node.setAttribute(key, value)
      const parent = nested ? p : doc.get('root', Y.XmlText)
      parent.insertEmbed(0, node)
    })
  }
  assert.deepEqual(run({ state, updates: [image()] }).accepted, [false])
  const updates = [
    image({ __fileId: 'a'.repeat(64) }),
    image({ __fileId: 'https://example.invalid/image.png' }),
    image({ src: 'x' }),
    image({ __percent: 101 }),
    image({ __alt: 'a'.repeat(301) }),
    image({ __align: 'justify' }),
    image({ __wrap: 'true' }),
    image({}, true),
    image(),
  ]
  const valid = run({ state, imageIDs, updates })
  assert.deepEqual(valid.accepted, [false, false, false, false, false, false, false, false, true])
  assert.deepEqual(valid.images, [id])
  const changes = [
    ['__caption', 'After rain'],
    ['__percent', 37],
  ].map(([key, value]) => edit(valid.state, (_, node) => node.setAttribute(key, value)))
  const merged = run({ state: valid.state, imageIDs, updates: changes })
  assert.deepEqual(merged.accepted, [true, true])
  const data = restore(merged.state).get('root', Y.XmlText).toDelta()[0].insert.getAttributes()
  assert.equal(data.__caption, 'After rain')
  assert.equal(data.__percent, 37)
})

test('page design stays within the document, including the letterhead logo', () => {
  const id = 'd'.repeat(64)
  const setting = (key, value) => edit(state, (doc) => doc.getMap('pageLayout').set(key, value))
  const logo = setting('logo', id)
  assert.deepEqual(run({ state, updates: [logo] }).accepted, [false])
  const result = run({
    state,
    imageIDs: [id],
    updates: [
      setting('header', 'x'.repeat(91)),
      setting('html', 'test'),
      setting('accent', 'red'),
      setting('numbers', true),
      setting('cover', 'invalid'),
      setting('contact', 'not\nsingle'),
      setting('organisation', 'Library'),
      setting('cover', 'band'),
      setting('accent', '#036294'),
      setting('header', 'Annual plan'),
      setting('footer', 'Draft'),
      setting('numbers', 'yes'),
      logo,
    ],
  })
  assert.deepEqual(result.accepted, [
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
    true,
    true,
    true,
    true,
    true,
  ])
  assert.deepEqual(result.images, [id])
  const clear = edit(result.state, (doc) => doc.getMap('pageLayout').delete('logo'))
  assert.deepEqual(run({ state: result.state, imageIDs: [id], updates: [clear] }).images, [])
})

test('column blocks require the right number of panes and breaks accept only known styles', () => {
  const grid = (kind, count) =>
    edit(state, (doc) => {
      const root = doc.get('root', Y.XmlText)
      const grid = new Y.XmlText()
      root.insertEmbed(0, grid)
      grid.setAttribute('__type', 'page-grid')
      grid.setAttribute('__layout', kind)
      for (let i = 0; i < count; i++) {
        const pane = new Y.XmlText()
        grid.insertEmbed(i, pane)
        pane.setAttribute('__type', 'page-pane')
        const para = new Y.XmlText()
        pane.insertEmbed(0, para)
        para.setAttribute('__type', 'paragraph')
      }
    })
  const line = (mode) =>
    edit(state, (doc) => {
      const item = new Y.XmlElement()
      doc.get('root', Y.XmlText).insertEmbed(0, item)
      item.setAttribute('__type', 'section-break')
      item.setAttribute('__break', mode)
    })
  const result = run({
    state,
    updates: [
      grid('right', 1),
      grid('two', 3),
      grid('unknown', 2),
      line('unknown'),
      grid('two', 2),
      grid('box', 1),
      grid('left', 2),
      grid('three', 3),
      line('continuous'),
      line('next'),
      line('page'),
    ],
  })
  assert.deepEqual(result.accepted, [
    false,
    false,
    false,
    false,
    true,
    true,
    true,
    true,
    true,
    true,
    true,
  ])
})
