// Only the deployment controls the upstream. Never take it from a user URL or header.
function destination(incoming, origin) {
  const url = new URL(origin)
  const loopback = (name) => ['localhost', '127.0.0.1', '[::1]'].includes(name)
  const development = loopback(incoming.hostname) && loopback(url.hostname)
  if (
    (url.protocol !== 'https:' && !(development && url.protocol === 'http:')) ||
    (loopback(url.hostname) && !development) ||
    url.host === incoming.host ||
    url.username || url.password || url.pathname !== '/' || url.search || url.hash
  ) throw Error('Invalid BACKEND_ORIGIN')
  url.pathname = incoming.pathname
  url.search = incoming.search
  return url
}

function unavailable(message, status = 503) {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } })
}

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url)
    if (incoming.pathname !== '/api' && !incoming.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request)
    }

    let target
    try {
      target = destination(incoming, env.BACKEND_ORIGIN)
    } catch {
      return unavailable('The SyncSpace API is not configured. Contact the site owner.')
    }

    const upstream = new Request(target, request)
    upstream.headers.delete('Host')
    upstream.headers.delete('X-SyncSpace-Proxy')
    upstream.headers.delete('X-SyncSpace-Host')
    if (env.PROXY_SECRET) {
      upstream.headers.set('X-SyncSpace-Proxy', env.PROXY_SECRET)
      upstream.headers.set('X-SyncSpace-Host', incoming.host)
    }
    try {
      // Pass through browser cookies, WebSocket upgrades and Google redirects.
      // Never follow a redirect with private request headers.
      const response = await fetch(upstream, { redirect: 'manual', cache: 'no-store' })
      const type = response.headers.get('Content-Type') || ''
      if (response.status === 101 || (response.status >= 300 && response.status < 400)) {
        return response
      }
      if (response.status === 429) {
        return unavailable('SyncSpace is busy. Wait a minute and try again.', 429)
      }
      if (/^text\/html/i.test(type) ||
          (['/api/health', '/api/session', '/api/register', '/api/login'].includes(incoming.pathname)
            && !/^application\/json/i.test(type))) {
        return unavailable('The SyncSpace API returned an unexpected response. Contact the site owner.', 502)
      }
      return response
    } catch {
      return unavailable('The SyncSpace server is unavailable. Please try again shortly.', 502)
    }
  },
}
