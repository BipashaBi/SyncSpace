import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import WebSocket from 'ws'
import * as Y from 'yjs'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const n = Number(process.env.NUM_CLIENTS ?? 12)
assert(Number.isInteger(n) && n >= 2 && n <= 30)
const sockets = []
const timeout = AbortSignal.timeout(60000)
async function call(cookie, path, { method = 'GET', data, status = 200, origin = base } = {}) {
  const response = await fetch(base + '/api' + path, {
    method,
    signal: timeout,
    headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  assert.equal(response.status, status, method + ' ' + path + ' returned ' + response.status)
  return response
}
async function register() {
  const username = 'check_' + randomUUID().slice(0, 10)
  const res = await call('', '/register', { method: 'POST', data: { username, password: randomUUID() } })
  const cookie = res.headers.get('Set-Cookie')
  assert.match(cookie, /HttpOnly/i)
  return { username, cookie: cookie.split(';')[0] }
}
function dial(cookie, id, origin = base) {
  const ws = new WebSocket(base.replace(/^http/, 'ws') + '/api/ws?room=' + id, {
    headers: { Cookie: cookie, Origin: origin },
  })
  sockets.push(ws)
  return ws
}
async function denied(cookie, id, expected, origin) {
  const ws = dial(cookie, id, origin)
  await new Promise((resolve, reject) => {
    ws.once('open', () => reject(Error('unexpected WebSocket upgrade')))
    ws.once('error', reject)
    ws.once('unexpected-response', (_, r) => {
      r.resume()
      if (r.statusCode === expected) resolve()
      else reject(Error('HTTP ' + r.statusCode))
    })
    timeout.addEventListener('abort', () => reject(Error('upgrade timeout')), { once: true })
  })
}
async function join(cookie, id) {
  const socket = dial(cookie, id)
  const doc = new Y.Doc()
  const root = doc.get('root', Y.XmlText)
  const peer = { doc, root, socket, acks: 0, rejected: 0 }
  socket.on('message', (data) => {
    const msg = JSON.parse(data.toString())
    if (['state', 'update'].includes(msg.type)) Y.applyUpdate(doc, Buffer.from(msg.data, 'base64'))
    if (msg.type === 'ack') peer.acks++
    if (msg.type === 'rejected') peer.rejected++
  })
  await once(socket, 'message', { signal: timeout })
  return peer
}
function send(peer, fn) {
  const clock = Y.encodeStateVector(peer.doc)
  fn(peer.root.toDelta()[0].insert)
  const data = Buffer.from(Y.encodeStateAsUpdate(peer.doc, clock)).toString('base64')
  peer.socket.send(JSON.stringify({ type: 'update', data }))
}
function text(peer) {
  return peer.root
    .toDelta()[0]
    .insert.toDelta()
    .map((s) => (typeof s.insert === 'string' ? s.insert : ''))
    .join('')
}
async function until(predicate) {
  while (!predicate()) {
    timeout.throwIfAborted()
    await sleep(25)
  }
}
try {
  const owner = await register(),
    guest = await register()
  const { roomId: id } = await (
    await call(owner.cookie, '/documents', {
      method: 'POST',
      status: 201,
      data: { blocks: [{ text: 'seed' }] },
    })
  ).json()
  const path = '/documents/' + id
  await call('', path, { status: 401 })
  await call(guest.cookie, path, { status: 404 })
  assert.deepEqual(await (await call(guest.cookie, '/documents')).json(), [])
  await denied('', id, 401)
  await denied(guest.cookie, id, 404)
  await denied(owner.cookie, id, 403, 'https://other.invalid')
  const grant = (role) =>
    call(owner.cookie, path + '/access', { method: 'PUT', data: { username: guest.username, role } })
  await grant('viewer')
  await call(guest.cookie, path + '/access', {
    method: 'PUT',
    status: 403,
    data: { username: 'other', role: 'editor' },
  })
  const viewer = await join(guest.cookie, id)
  const closed = once(viewer.socket, 'close', { signal: timeout })
  send(viewer, (p) => p.insert(1, 'forbidden'))
  await closed
  assert.equal((await (await call(owner.cookie, path)).json()).document.revision, 0)
  await grant('editor')
  const removed = await join(guest.cookie, id)
  const revoked = once(removed.socket, 'close', { signal: timeout })
  await grant('remove')
  await revoked
  await denied(guest.cookie, id, 404)
  console.log(
    'PASS private list, API, handshake, origin, viewer write, owner-only ACL and live revocation',
  )

  const peers = await Promise.all(Array.from({ length: n }, () => join(owner.cookie, id)))
  const tokens = peers.map((_, i) => '[' + i + ']')
  const start = performance.now()
  for (const [i, p] of peers.entries()) send(p, (block) => block.insert(1, tokens[i]))
  const expected = tokens.join('').length + 4
  await until(() => peers.every((p) => p.acks === 1 && text(p).length === expected))
  const reference = text(peers[0])
  for (const peer of peers) {
    assert.equal(text(peer), reference)
    assert.ok(reference.endsWith('seed'))
    for (const token of tokens) assert.equal(text(peer).split(token).length, 2)
  }
  const elapsed = Math.round(performance.now() - start)
  const { document } = await (await call(owner.cookie, path)).json()
  assert.ok(document.revision >= 1 && document.revision < n)
  console.log(
    'PASS',
    n,
    'concurrent sockets,',
    document.revision,
    'Mongo revision(s),',
    elapsed,
    'ms until replicated and acknowledged:',
    reference,
  )
  for (const p of peers) p.socket.close()
  await sleep(400)
  const check = await join(owner.cookie, id)
  assert.equal(text(check), reference)
  send(check, (p) => p.setAttribute('__tag', 'script'))
  await until(() => check.rejected === 1)
  const last = await join(owner.cookie, id)
  assert.equal(text(last), reference)
  assert.equal(last.root.toDelta()[0].insert.getAttribute('__tag'), undefined)
  const expired = once(last.socket, 'close', { signal: timeout })
  await call(owner.cookie, '/logout', { method: 'POST', status: 204 })
  await expired
  await denied(owner.cookie, id, 401)
  console.log('PASS reopen, invalid node rejection and session shutdown')
} finally {
  for (const s of sockets) if (s.readyState === WebSocket.OPEN) s.close()
}
