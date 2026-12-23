export const api = '/api'
export async function request(path: string, init?: RequestInit) {
  const res = await fetch(api + path, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (res.status === 204) return
  const value = await res.json()
  if (!res.ok) throw Error(value.error || 'Request failed')
  return value
}
