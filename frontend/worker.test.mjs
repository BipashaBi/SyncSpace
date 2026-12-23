import assert from 'node:assert/strict'
import test from 'node:test'
import worker from './worker.mjs'

const site = 'https://app.example'
const api = 'https://api.example'
const env = { BACKEND_ORIGIN: api }
const session = () => new Request(site + '/api/session')

test('leaves pages, shared links and static assets with Cloudflare', async () => {
  const assets = { fetch: request => new URL(request.url).pathname }
  for (const path of ['/', '/docs/abc', '/assets/app.js', '/apiary']) {
    assert.equal(await worker.fetch(new Request(site + path), { ASSETS: assets }), path)
  }
})

test('rejects misconfigured destinations before sending credentials', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  for (const value of [undefined, 'bad', site, api + '/api', api + '?x=y',
    'http://api.example', 'https://user:pass@api.example', 'http://127.0.0.1:8080']) {
    const response = await worker.fetch(session(), { BACKEND_ORIGIN: value })
    assert.equal(response.status, 503)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.match((await response.json()).error, /configured/)
  }
  assert.equal(network.mock.callCount(), 0)
})

test('preserves the body, query, origin and session cookies without accepting spoofed proxy headers', async t => {
  const data = JSON.stringify({ username: 'test' })
  let received
  t.mock.method(globalThis, 'fetch', async (request, init) => {
    received = { request, init, body: await request.text() }
    return Response.json('test', { headers: { 'Set-Cookie': 'session=test; HttpOnly; Secure' } })
  })
  const response = await worker.fetch(new Request(site + '/api/register?next=%2Fdocs', {
    method: 'POST', body: data, headers: {
      Origin: site, Cookie: 'session=old', 'Content-Type': 'application/json',
      'X-SyncSpace-Proxy': 'untrusted', 'X-SyncSpace-Host': 'bad.example',
    },
  }), env)
  const { request, init, body } = received
  assert.equal(request.url, api + '/api/register?next=%2Fdocs')
  assert.equal(request.method, 'POST')
  assert.equal(body, data)
  assert.equal(request.headers.get('Origin'), site)
  assert.equal(request.headers.get('Cookie'), 'session=old')
  assert.equal(request.headers.get('X-SyncSpace-Proxy'), null)
  assert.equal(request.headers.get('X-SyncSpace-Host'), null)
  assert.equal(init.redirect, 'manual')
  assert.equal(init.cache, 'no-store')
  assert.match(response.headers.get('Set-Cookie'), /HttpOnly/)
  assert.equal(await response.json(), 'test')
})

test('passes the authenticated public host and returns the original OAuth redirect', async t => {
  const redirect = Response.redirect('https://accounts.example/', 302)
  let headers
  t.mock.method(globalThis, 'fetch', async request => {
    headers = request.headers
    return redirect
  })
  const result = await worker.fetch(new Request(site + '/api/auth/google/start'), {
    ...env, PROXY_SECRET: 'test-only',
  })
  assert.equal(result, redirect)
  assert.equal(headers.get('X-SyncSpace-Host'), 'app.example')
  assert.equal(headers.get('X-SyncSpace-Proxy'), 'test-only')
})

test('returns JSON for a static fallback, network failure or busy service and keeps API errors', async t => {
  for (const [upstream, status] of [
    [new Response('<html>', { headers: { 'Content-Type': 'text/html' } }), 502],
    [new Response('404 page not found', { status: 404 }), 502],
    [null, 502],
    [new Response('busy', { status: 429 }), 429],
    [Response.json({ error: 'Origin denied' }, { status: 403 }), 403],
  ]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => {
      if (!upstream) throw new Error('offline')
      return upstream
    })
    const response = await worker.fetch(session(), env)
    assert.equal(response.status, status)
    assert.ok((await response.json()).error)
    mock.mock.restore()
  }
})
