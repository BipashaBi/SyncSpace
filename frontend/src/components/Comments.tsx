import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MessageSquare, X } from 'lucide-react'
import type { FileSession } from './useFile'
import { request } from '../documents'
import { message } from '../profile'

type Note = { at: string; author: string; text: string }
export default function Comments({ doc }: { doc: FileSession }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [notes, setNotes] = useState<Note[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function load(post = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const data = await request('/documents/' + encodeURIComponent(doc.roomId) + '/comments', {
        method: post ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-SyncSpace-User': doc.user.name },
        body: post ? JSON.stringify({ text }) : undefined,
      })
      setNotes(data)
      if (post) setText('')
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button
        className="comments-button"
        aria-label="Comments"
        title="Comments"
        onClick={() => {
          dialog.current?.showModal()
          void load()
        }}
      >
        <MessageSquare size={16} />
        <span>Comments</span>
      </button>
      {createPortal(
        <dialog ref={dialog} aria-labelledby="comments-title" className="comments-dialog">
          <div className="prefs-dialog-header">
            <h2 id="comments-title">Comments</h2>
            <button
              className="tool"
              aria-label="Close comments"
              onClick={() => dialog.current?.close()}
            >
              <X size={18} />
            </button>
          </div>
          <div className="comments-content">
            <div className="inventory-row">
              <p>Visible to signed-in members of this file.</p>
              <button className="secondary" disabled={busy} onClick={() => load()}>
                Refresh
              </button>
            </div>
            {error && (
              <p role="alert" className="option-error">
                {error}
              </p>
            )}
            {busy && <p role="status">Updating…</p>}
            {!busy && !error && notes.length === 0 && (
              <p className="options-empty">No comments yet.</p>
            )}
            {doc.editable && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void load(true)
                }}
              >
                <textarea
                  aria-label="New comment"
                  aria-describedby="mention-help"
                  rows={3}
                  maxLength={1000}
                  value={text}
                  disabled={busy}
                  onChange={(e) => setText(e.target.value)}
                />
                <small id="mention-help">Type @ followed by a username to mention someone.</small>
                <button className="primary" disabled={busy || !text.trim()}>
                  Post comment
                </button>
              </form>
            )}
            {[...notes].reverse().map((n, i) => (
              <article key={i}>
                <strong>{n.author}</strong>
                <small>{new Date(n.at).toLocaleString()}</small>
                <div>{n.text}</div>
              </article>
            ))}
          </div>
        </dialog>,
        document.body,
      )}
    </>
  )
}
