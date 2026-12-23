import { useContext, useEffect, useState } from 'react'
import { Account } from './account'
import { api } from './documents'

export type Profile = { displayName: string; email: string; bio: string; photo: string }
export type Preferences = {
  username: string
  profile: Profile
  version: number
  hasPassword: boolean
  googleAvailable: boolean
  hasGoogle: boolean
  googleEmail: string
  pendingGoogle?: { id: string; email: string }
}
export type Device = {
  id: string
  device: string
  method: string
  started: string
  lastSeen: string
  current: boolean
}

export function message(e: unknown) {
  return e instanceof Error ? e.message : 'Could not reach SyncSpace. Please try again.'
}

export async function settingsRequest<T>(
  username: string,
  path = '',
  method = 'GET',
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(api + '/account' + path, {
    method,
    body: data === undefined ? undefined : JSON.stringify(data),
    headers: { 'Content-Type': 'application/json', 'X-SyncSpace-User': username },
    signal,
  })
  if (res.status === 401) {
    location.replace('/')
    throw Error('Sign in again.')
  }
  if (res.status === 204) return undefined as T
  const result = await res.json()
  if (!res.ok) throw Error(result.error || 'Could not finish this request.')
  return result
}

export function usePreferences() {
  const username = useContext(Account)
  const [info, setInfo] = useState<Preferences | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!username) return
    const ctrl = new AbortController()
    settingsRequest<Preferences>(username, '', 'GET', undefined, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setInfo(data)
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(message(e))
      })
    return () => ctrl.abort()
  }, [username])
  return { info, setInfo, error, username }
}

// The original stays on this device. Exporting pixels to JPEG discards EXIF data.
export async function resizePhoto(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw Error('Choose a JPG, PNG or WebP image up to 5 MB.')
  const image = await createImageBitmap(file).catch(() => {
    throw Error('Could not open that photo. Try another image.')
  })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 144
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('Photo editing is unavailable in this browser.')
    ctx.fillStyle = '#d5efff'
    ctx.fillRect(0, 0, 144, 144)
    const size = Math.min(image.width, image.height)
    ctx.drawImage(
      image,
      (image.width - size) / 2,
      (image.height - size) / 2,
      size,
      size,
      0,
      0,
      144,
      144,
    )
    return canvas.toDataURL('image/jpeg', 0.85)
  } finally {
    image.close()
  }
}
