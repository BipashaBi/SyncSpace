import { useRef, useState } from 'react'
import { Download, ImagePlus, File, Paperclip, Trash2, Upload, X } from 'lucide-react'
import { attachmentAccess } from './imageFiles'
import { apiResponse } from '../api'
import type { FileSession } from './useFile'
import type { Attachment } from './RoomProvider'

const MB = 1024 * 1024
function size(bytes: number) {
  return bytes < MB ? Math.ceil(bytes / 1024) + ' KB' : (bytes / MB).toFixed(1) + ' MB'
}

export default function Attachments({
  doc,
  insert,
}: {
  doc: FileSession
  insert: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const files = doc.attachments
  const total = files.reduce((sum, file) => sum + file.bytes, 0)
  const { url, headers } = attachmentAccess(doc.roomId, doc.provider)

  async function run(message: string, action: () => Promise<void>) {
    if (busy) return
    setBusy(message)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach SyncSpace. Try again.')
    } finally {
      setBusy('')
    }
  }
  function upload(list: FileList | null) {
    if (!list?.length || !doc.editable) return
    const batch = Array.from(list)
    void run('Uploading…', async () => {
      if (batch.some((file) => !file.size || file.size > 5 * MB))
        throw Error('Choose nonempty files up to 5 MB each.')
      if (
        files.length + batch.length > 20 ||
        batch.reduce((sum, file) => sum + file.size, total) > 8 * MB
      )
        throw Error('Choose up to 20 files and 8 MB in total per document.')
      for (const file of batch) {
        setBusy('Uploading ' + file.name + '…')
        await apiResponse(
          await fetch(url + '?name=' + encodeURIComponent(file.name), {
            method: 'POST',
            headers,
            body: file,
          }),
        )
      }
    })
  }
  function download(file: Attachment) {
    void run('Downloading…', async () => {
      const response = await fetch(url + '/' + file.id, { headers })
      if (!response.ok) {
        await apiResponse(response)
        return
      }
      if (!response.headers.get('content-type')?.startsWith('application/octet-stream'))
        throw Error('Download unavailable.')
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await response.blob())
      a.download = file.name
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    })
  }
  function remove(file: Attachment) {
    if (!confirm('Remove “' + file.name + '” from this document for everyone?')) return
    void run('Removing…', async () => {
      await apiResponse(await fetch(url + '/' + file.id, { method: 'DELETE', headers }))
    })
  }
  return (
    <>
      <button
        type="button"
        className="tool attachment-trigger"
        title="Attachments"
        aria-label={'Attachments (' + files.length + ')'}
        aria-haspopup="dialog"
        onClick={() => {
          setError('')
          dialog.current?.showModal()
        }}
      >
        <Paperclip size={17} />
        {files.length > 0 && <span>{files.length}</span>}
      </button>
      <dialog ref={dialog} className="document-dialog attachment-dialog" aria-label="Attachments">
        <div className="document-dialog-header">
          <Paperclip size={20} />
          <h2>Attachments</h2>
          <button
            className="tool"
            aria-label="Close attachments"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        {doc.editable ? (
          <>
            <p>
              Anyone with access to this document can download these files. The PDF includes images
              on the page and in the letterhead. Removing an image from the page keeps its file
              here.
            </p>
            <input
              ref={input}
              hidden
              type="file"
              multiple
              aria-label="Choose attachments"
              onChange={(e) => {
                upload(e.target.files)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              className="attachment-drop"
              data-drag={drag}
              disabled={!!busy || doc.status === 'offline'}
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDrag(true)
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDrag(false)
                upload(e.dataTransfer.files)
              }}
            >
              <Upload size={22} />
              <strong>Attach files</strong>
              <span>Choose files or drop them here</span>
            </button>
            <p className="attachment-limit">
              5 MB per file · {size(total)} of 8 MB used · {files.length} of 20 files
            </p>
          </>
        ) : (
          <p>
            {files.length
              ? 'Download files shared with this document.'
              : 'No files are attached to this document.'}
          </p>
        )}
        {doc.status === 'offline' && <p role="status">Reconnect to manage attachments.</p>}
        {busy && <p role="status">{busy}</p>}
        {error && <p role="alert">{error}</p>}
        {files.length > 0 && (
          <ul className="attachment-list">
            {files.map((file) => (
              <li key={file.id}>
                <File size={18} />
                <div>
                  <bdi>{file.name}</bdi>
                  <small>{size(file.bytes)}</small>
                </div>
                {doc.editable && file.imageType && (
                  <button
                    className="tool"
                    title="Insert into document"
                    aria-label={'Insert ' + file.name + ' into document'}
                    disabled={!!busy || doc.status === 'offline'}
                    onClick={() => {
                      dialog.current?.close()
                      insert(file.id)
                    }}
                  >
                    <ImagePlus size={17} />
                  </button>
                )}
                <button
                  className="tool"
                  title="Download"
                  aria-label={'Download ' + file.name}
                  disabled={!!busy}
                  onClick={() => download(file)}
                >
                  <Download size={17} />
                </button>
                {doc.editable && (
                  <button
                    className="tool"
                    title="Remove"
                    aria-label={'Remove ' + file.name}
                    disabled={!!busy || doc.status === 'offline'}
                    onClick={() => remove(file)}
                  >
                    <Trash2 size={17} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </>
  )
}
