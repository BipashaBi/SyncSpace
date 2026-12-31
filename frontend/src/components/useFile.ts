import { useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { RoomProvider } from './RoomProvider'
import type { Kind } from '../documents'
import { Account } from '../account'
export type { Cursor } from './RoomProvider'

export function useFile(roomId: string, kind: Kind) {
  const name = useContext(Account)
  const [provider] = useState(() => new RoomProvider(roomId, name, kind))
  const view = useSyncExternalStore(provider.subscribe, provider.snapshot)
  const editable =
    view.role !== 'viewer' && !['failed', 'unavailable', 'loading'].includes(view.status)
  const filename = view.title.trim() || 'Untitled ' + kind
  const unavailable = kind === 'document' ? 'Document unavailable' : 'File unavailable'
  const tabTitle = view.status === 'unavailable' ? unavailable : filename
  useEffect(() => {
    document.title = tabTitle
  }, [tabTitle])
  useEffect(() => {
    function beforeLeave(e: BeforeUnloadEvent) {
      if (provider.unsafeToClose()) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void provider.save()
      }
    }
    window.addEventListener('beforeunload', beforeLeave)
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('beforeunload', beforeLeave)
      window.removeEventListener('keydown', shortcut)
    }
  }, [provider])
  return {
    ...view,
    filename,
    kind,
    preview: !!provider.preview,
    provider,
    roomId,
    user: { name },
    editable,
    save: provider.save,
    rename: (value: string) => provider.rename(value),
  }
}

export type FileSession = ReturnType<typeof useFile>
