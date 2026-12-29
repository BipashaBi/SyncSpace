import { useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { request } from '../documents'
import { expiryOptions } from '../workspaceOptions'

type Role = 'viewer' | 'editor'
export type Links = {
  link?: string
  expires?: string
  editLink?: string
  editExpires?: string
}

function CopyField({ label, url }: { label: string; url: string }) {
  const field = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState('Copy')
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('Copied')
    } catch {
      field.current?.focus()
      field.current?.select()
      setStatus('Copy manually')
    }
  }
  return (
    <div className="share-copy">
      <input
        ref={field}
        readOnly
        aria-label={label}
        value={url}
        onFocus={(e) => e.target.select()}
      />
      <button
        className="primary"
        type="button"
        onClick={copy}
        aria-label={status + ' ' + label.toLowerCase()}
        aria-live="polite"
      >
        {status === 'Copied' ? <Check size={15} /> : <Copy size={15} />}
        {status}
      </button>
    </div>
  )
}

export function PrivateLink() {
  return (
    <div className="link-controls">
      <strong>Invited people</strong>
      <p>This address only works for people who already have access.</p>
      <CopyField label="Private link" url={location.origin + location.pathname} />
    </div>
  )
}

export function ShareLinks({
  initial,
  days,
  endpoint,
  username,
}: {
  initial: Links
  days: number
  endpoint: string
  username: string
}) {
  const [links, setLinks] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [duration, setDuration] = useState(days)
  async function change(role: Role, enabled: boolean) {
    if (busy) return
    if (
      !enabled &&
      !confirm(
        role === 'viewer'
          ? 'Revoke the viewer link? Existing downloads will remain available.'
          : 'Revoke the editor link and disconnect anyone using it?',
      )
    )
      return
    setError('')
    setBusy(true)
    try {
      const { token, expires } = await request(endpoint + '/link', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-SyncSpace-User': username },
        body: JSON.stringify({ enabled, days: duration, role }),
      })
      setLinks((current) =>
        role === 'viewer'
          ? { ...current, link: token, expires }
          : { ...current, editLink: token, editExpires: expires },
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update link access.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="link-controls" aria-label="Share by link">
      <div className="link-heading">
        <strong>Share by link</strong>
        {(!links.link || !links.editLink) && (
          <label>
            Link expiration
            <select
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              disabled={busy}
            >
              {expiryOptions.map(([n, label]) => (
                <option value={n} key={n}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {(['viewer', 'editor'] as const).map((role) => {
        const edit = role === 'editor'
        const label = edit ? 'Editor link' : 'Viewer link'
        const token = edit ? links.editLink : links.link
        const expires = edit ? links.editExpires : links.expires
        const url = location.origin + location.pathname + (edit ? '#edit=' : '#view=') + token
        return (
          <div key={role} className="permission-row">
            <div className="link-heading">
              <strong>{label}</strong>
              <button
                type="button"
                className={'text-action' + (token ? ' danger' : '')}
                aria-label={(token ? 'Revoke ' : 'Create ') + role + ' link'}
                disabled={busy}
                onClick={() => change(role, !token)}
              >
                {token ? 'Revoke' : 'Create link'}
              </button>
            </div>
            <p>
              {edit
                ? 'Anyone with this link can sign in and edit. Share it only with people you trust.'
                : 'Anyone with this link can read and download the last saved version without signing in.'}
            </p>
            {token && (
              <>
                <CopyField key={token} label={label} url={url} />
                <p>{expires ? 'Expires ' + new Date(expires).toLocaleString() : 'No expiration'}</p>
              </>
            )}
          </div>
        )
      })}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
