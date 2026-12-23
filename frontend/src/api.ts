export const api = '/api'
export async function apiResponse(res: Response) {
  if (res.status === 204) return
  if (!res.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw Error('SyncSpace could not reach its API. Please contact the site owner.')
  }
  const value = await res.json()
  if (!res.ok) throw Error(value?.error || 'The server could not complete this request.')
  return value
}

export async function request(path: string, init?: RequestInit) {
  const res = await fetch(api + path, { headers: { 'Content-Type': 'application/json' }, ...init })
  return apiResponse(res)
}
