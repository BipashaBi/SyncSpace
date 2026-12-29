import * as Y from 'yjs'

const b64 = (bytes) => Buffer.from(bytes).toString('base64')
function requireValid(ok) {
  if (!ok) throw Error('Invalid shared content')
}

function create(seed) {
  const doc = new Y.Doc()
  const title = doc.getText('title')
  if (seed.title) title.insert(0, seed.title)
  if (seed.kind === 'spreadsheet') return doc
  if (seed.kind === 'presentation') {
    const slide = new Y.Map()
    slide.set('heading', new Y.Text())
    slide.set('body', new Y.Text())
    slide.set('theme', 'sky')
    doc.getArray('slides').push([slide])
    return doc
  }
  const root = doc.get('root', Y.XmlText)
  // One shared initial paragraph is essential. Two browsers independently
  // initializing an empty room would create two different block identities.
  doc.transact(() => {
    root.setAttribute('__type', 'root')
    for (const { heading, text } of seed.blocks?.length ? seed.blocks : [{}]) {
      const block = new Y.XmlText()
      root.insertEmbed(root.length, block)
      block.setAttribute('__type', heading ? 'heading' : 'paragraph')
      if (heading) block.setAttribute('__tag', 'h2')
      if (text) {
        const marker = new Y.Map()
        block.insertEmbed(0, marker)
        marker.set('__type', 'text')
        block.insert(1, text)
      }
    }
  })
  return doc
}

const blocks = new Set([
  'paragraph',
  'heading',
  'quote',
  'list',
  'listitem',
  'table',
  'tablerow',
  'tablecell',
])
function safeStyle(style) {
  return (
    typeof style === 'string' &&
    style.length < 256 &&
    style
      .split(';')
      .every(
        (part) =>
          !part.trim() ||
          /^(font-family:\s*(Arial|Inter|Georgia|Verdana|monospace)|font-size:\s*(12|14|16|18|20|24|28|32|40|48)px|color:\s*#[0-9a-f]{6})$/i.test(
            part.trim(),
          ),
      )
  )
}
function properties(attrs, expected) {
  const type = attrs.__type
  requireValid(
    expected === 'block'
      ? blocks.has(type)
      : expected === 'leaf'
        ? ['text', 'linebreak', 'tab'].includes(type)
        : type === expected,
  )
  for (const [key, val] of Object.entries(attrs)) {
    switch (key) {
      case '__type':
        break
      case '__tag':
        requireValid(
          type === 'heading'
            ? ['h1', 'h2', 'h3'].includes(val)
            : type === 'list' && ['ol', 'ul'].includes(val),
        )
        break
      case '__listType':
        requireValid(type === 'list' && ['number', 'bullet'].includes(val))
        break
      case '__style':
      case '__textStyle':
        requireValid(safeStyle(val))
        break
      case '__dir':
        requireValid([null, 'ltr', 'rtl'].includes(val))
        break
      case '__checked':
        requireValid(val === undefined || typeof val === 'boolean')
        break
      case '__rowStriping':
        requireValid(type === 'table' && val === false)
        break
      case '__frozenColumnCount':
      case '__frozenRowCount':
        requireValid(type === 'table' && val === 0)
        break
      case '__colWidths':
        requireValid(type === 'table' && val === undefined)
        break
      case '__height':
        requireValid(type === 'tablerow' && val === undefined)
        break
      case '__width':
      case '__verticalAlign':
        requireValid(type === 'tablecell' && val === undefined)
        break
      case '__headerState':
        requireValid(type === 'tablecell' && [0, 1, 2, 3].includes(val))
        break
      case '__backgroundColor':
        requireValid(type === 'tablecell' && val === null)
        break
      case '__rowSpan':
      case '__colSpan':
        requireValid(type === 'tablecell' && val === 1)
        break
      case '__format':
      case '__textFormat':
      case '__indent':
      case '__detail':
      case '__mode':
      case '__start':
      case '__value':
        requireValid(Number.isSafeInteger(val) && val >= 0 && val <= 1000000)
        break
      default:
        throw Error('Unknown Lexical property')
    }
  }
  return type
}
function checkTree(node, depth = 0) {
  requireValid(depth <= 32 && node instanceof Y.XmlText)
  const kind = properties(node.getAttributes(), depth ? 'block' : 'root')
  const container = kind === 'table' || kind === 'tablerow' || kind === 'tablecell'
  if (container) requireValid(node.length > 0)
  if (kind === 'table') requireValid(node.length <= 128)
  if (kind === 'tablerow') requireValid(node.length <= 32)
  for (const part of node.toDelta()) {
    requireValid(!part.attributes)
    const item = part.insert
    if (typeof item === 'string') {
      requireValid(depth > 0 && !container)
      continue
    }
    if (item instanceof Y.Map) {
      requireValid(depth > 0 && !container)
      properties(Object.fromEntries(item.entries()), 'leaf')
    } else {
      requireValid(item instanceof Y.XmlText)
      const child = item.getAttribute('__type')
      requireValid((kind === 'list') === (child === 'listitem'))
      requireValid((kind === 'table') === (child === 'tablerow'))
      requireValid((kind === 'tablerow') === (child === 'tablecell'))
      if (child === 'table') requireValid(kind === 'root')
      checkTree(item, depth + 1)
    }
  }
}

function sharedDoc(kind) {
  const doc = new Y.Doc()
  doc.getText('title')
  if (kind === 'presentation') doc.getArray('slides')
  else if (kind === 'spreadsheet') {
    doc.getMap('cells')
    doc.getMap('styles')
  } else {
    doc.get('root', Y.XmlText)
    doc.getMap('titleFormat')
  }
  return doc
}
function validate(doc, kind) {
  requireValid(!doc.store.pendingStructs && !doc.store.pendingDs)
  const only = (...keys) =>
    requireValid([...doc.share.keys()].every((k) => k === 'title' || keys.includes(k)))
  if (kind === 'presentation') {
    only('slides')
    const slides = doc.getArray('slides')
    requireValid(slides.length > 0 && slides.length <= 100)
    for (const slide of slides.toArray()) {
      requireValid(
        slide instanceof Y.Map &&
          slide.size === 3 &&
          ['sky', 'ocean', 'mint', 'sand'].includes(slide.get('theme')),
      )
      for (const key of ['heading', 'body']) {
        const text = slide.get(key)
        requireValid(
          text instanceof Y.Text &&
            text.length <= (key === 'heading' ? 160 : 2000) &&
            text.toDelta().every((part) => typeof part.insert === 'string' && !part.attributes),
        )
      }
    }
  } else if (kind === 'spreadsheet') {
    only('cells', 'styles')
    for (const key of ['cells', 'styles'])
      for (const [cell, value] of doc.getMap(key)) {
        requireValid(/^[A-Z]([1-9][0-9]?|100)$/.test(cell) && typeof value === 'string')
        requireValid(
          key === 'cells' ? value.length <= 2048 : ['bold', 'fill', 'both'].includes(value),
        )
      }
  } else {
    only('root', 'titleFormat')
    const format = doc.getMap('titleFormat')
    for (const [key, value] of format) {
      requireValid(
        typeof value === 'string' &&
          ((key === 'color' && /^#[0-9a-f]{6}$/i.test(value)) ||
            (key === 'align' && ['left', 'right', 'center', 'justify'].includes(value))),
      )
    }
    const root = doc.get('root', Y.XmlText)
    requireValid(root.length > 0)
    checkTree(root)
  }
  const title = doc.getText('title')
  requireValid(
    title.length <= 512 &&
      title.toDelta().every((p) => typeof p.insert === 'string' && !p.attributes),
  )
  return title.toString()
}

export function run({ state, seed, kind = seed?.kind, updates = [] }) {
  let snapshot = seed ? Y.encodeStateAsUpdate(create(seed)) : Buffer.from(state, 'base64')
  const accepted = [],
    deltas = []
  const doc = sharedDoc(kind)
  Y.applyUpdate(doc, snapshot)
  let title = validate(doc, kind)
  for (const raw of updates) {
    try {
      // Discard a bad candidate without contaminating other users in the same batch.
      const next = sharedDoc(kind)
      Y.applyUpdate(next, snapshot)
      const delta = Buffer.from(raw, 'base64')
      Y.applyUpdate(next, delta)
      const candidateTitle = validate(next, kind)
      const candidate = Y.encodeStateAsUpdate(next)
      requireValid(candidate.length <= 4 * 1024 * 1024)
      snapshot = candidate
      title = candidateTitle
      deltas.push(delta)
      accepted.push(true)
    } catch {
      accepted.push(false)
    }
  }
  return {
    state: b64(snapshot),
    title,
    accepted,
    delta: deltas.length ? b64(Y.mergeUpdates(deltas)) : undefined,
  }
}
