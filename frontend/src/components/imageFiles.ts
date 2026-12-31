import { createContext } from 'react'
import { api, apiResponse } from '../api'
import type { Attachment, RoomProvider } from './RoomProvider'

export function attachmentAccess(roomId: string, provider: RoomProvider) {
  const headers: Record<string, string> = {}
  if (provider.preview) headers['X-SyncSpace-View'] = provider.preview
  else if (provider.editToken) headers['X-SyncSpace-Edit'] = provider.editToken
  return { url: api + '/documents/' + encodeURIComponent(roomId) + '/attachments', headers }
}

// Scope the cache to this editor instance. Never persist bytes in the outbox or
// encode a share token into a DOM URL, clipboard item or document update.
export function imageCache(roomId: string, provider: RoomProvider) {
  const { url, headers } = attachmentAccess(roomId, provider)
  const sources = new Map<string, Promise<string>>()
  async function read(file: Attachment) {
    if (!file.imageType || !['image/jpeg', 'image/png'].includes(file.imageType))
      throw Error('Unsupported image.')
    const res = await fetch(url + '/' + encodeURIComponent(file.id), { headers, cache: 'no-store' })
    if (!res.ok || !res.headers.get('content-type')?.startsWith('application/octet-stream'))
      throw Error('Image unavailable.')
    const blob = new Blob([await res.arrayBuffer()], { type: file.imageType })
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  }
  return {
    load(file: Attachment) {
      const cached = sources.get(file.id)
      if (cached) return cached
      const result = read(file).catch((e) => {
        sources.delete(file.id)
        throw e
      })
      sources.set(file.id, result)
      return result
    },
    retain(files: Attachment[]) {
      for (const id of sources.keys()) if (!files.some((f) => f.id === id)) sources.delete(id)
    },
  }
}

export const ImageContext = createContext<{
  files: Attachment[]
  cache: ReturnType<typeof imageCache>
  selected: string
  select: (key: string) => void
} | null>(null)

export async function uploadImage(file: File, roomId: string, provider: RoomProvider) {
  if (!file.size || file.size > 5 * 1024 * 1024) throw Error('Choose a nonempty image up to 5 MB.')
  if (
    file.type &&
    !['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png'].includes(file.type.toLowerCase()) &&
    !/\.(png|jpe?g)$/i.test(file.name)
  )
    throw Error('Choose a PNG, JPG or JPEG image.')
  const { url, headers } = attachmentAccess(roomId, provider)
  const name = file.name || 'Pasted image.' + (file.type === 'image/png' ? 'png' : 'jpg')
  const result = await apiResponse(
    await fetch(url + '?inline=1&name=' + encodeURIComponent(name), {
      method: 'POST',
      headers,
      body: file,
    }),
  )
  if (!result?.imageType || !/^[a-f0-9]{64}$/.test(result.id))
    throw Error('This server only supports attachments. Update the backend to insert images.')
  return result as Attachment
}
