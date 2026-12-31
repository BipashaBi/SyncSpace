import { version } from '../../package.json'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useWorkspaceOptions, expiryOptions, type WorkspaceOptions } from '../workspaceOptions'
import { useAppearance } from '../appearance'
import { message, settingsRequest, type Preferences } from '../profile'
import { api, fileURL, request, type Kind } from '../documents'

type Item = {
  id: string
  kind: Kind | 'upload'
  title: string
  bytes: number
  trashedAt?: string
  link?: string
  role?: 'viewer' | 'editor'
  expires?: string
}
type Event = {
  id: string
  kind: Kind
  file: string
  actor: string
  title: string
  at: string
  type: 'invitations' | 'comments' | 'mentions'
  read: boolean
}
type Inbox = { items: Event[]; mailReady: boolean }
const actions = {
  invitations: 'invited you to',
  comments: 'commented on',
  mentions: 'mentioned you in',
}
const date = (t: string) => new Date(t).toLocaleString()
const fmt = (n: number) =>
  n >= 1048576
    ? (n / 1048576).toFixed(2) + ' MB'
    : n >= 1024
      ? (n / 1024).toFixed(1) + ' KB'
      : n + ' B'

function useResource<T>(username: string, path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const reload = () => {
    setError('')
    setTick((n) => n + 1)
  }
  useEffect(() => {
    const abort = new AbortController()
    settingsRequest<T>(username, path, 'GET', undefined, abort.signal)
      .then((v) => {
        if (!abort.signal.aborted) setData(v)
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(message(e))
      })
    return () => abort.abort()
  }, [username, path, tick])
  async function run(fn: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
      reload()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const state = error ? (
    <div role="alert" className="option-error">
      {error}
      <button onClick={reload}>Retry</button>
    </div>
  ) : !data ? (
    <p role="status">Loading…</p>
  ) : null
  return { data, state, busy, run, reload }
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="settings-card appearance-card options-card">
      <h3>{title}</h3>
      {children}
    </section>
  )
}
function Toggle({
  title,
  hint,
  on,
  toggle,
  disabled = false,
}: {
  title: string
  hint: string
  on: boolean
  toggle: () => void
  disabled?: boolean
}) {
  return (
    <div className="appearance-row switch-row">
      <div>
        <strong>{title}</strong>
        <p>{hint}</p>
      </div>
      <button
        role="switch"
        aria-label={title}
        aria-checked={on}
        className="pref-switch"
        onClick={toggle}
        disabled={disabled}
      />
    </div>
  )
}
type Store = ReturnType<typeof useWorkspaceOptions>
function SaveStatus({ store }: { store: Pick<Store, 'status' | 'retry'> }) {
  const { status, retry } = store
  if (status === 'ready')
    return (
      <div className="options-save" role="status">
        Saved to account
      </div>
    )
  if (status === 'loading' || status === 'saving')
    return (
      <div className="options-save" role="status">
        {status === 'loading' ? 'Loading preferences…' : 'Saving…'}
      </div>
    )
  return (
    <div className="option-error" role="alert">
      {status === 'conflict'
        ? 'Settings changed in another session.'
        : status === 'failed'
          ? 'Changes haven’t saved.'
          : 'Preferences unavailable.'}
      <button onClick={retry}>{status === 'conflict' ? 'Reload settings' : 'Retry'}</button>
    </div>
  )
}

function Notifications({ info }: { info: Preferences }) {
  const store = useWorkspaceOptions()
  const { data, state, run, busy, reload } = useResource<Inbox>(info.username, '/inbox')
  const unread = data?.items.filter((i) => !i.read).map((i) => i.id) ?? []
  return (
    <>
      <Panel title="Notification preferences">
        {(
          [
            ['invitations', 'Invitations', 'When someone gives you access to a file.'],
            ['comments', 'Comments', 'When someone comments on a file you share.'],
            ['mentions', 'Mentions', 'When someone uses @' + info.username + ' in a comment.'],
          ] as const
        ).map(([key, title, hint]) => (
          <Toggle
            key={key}
            title={title}
            hint={hint}
            on={store.prefs[key]}
            toggle={() => store.change({ [key]: !store.prefs[key] })}
          />
        ))}
        <Toggle
          title="Email notifications"
          on={store.prefs.email}
          disabled={!store.prefs.email && (!data?.mailReady || !info.hasGoogle)}
          toggle={() => store.change({ email: !store.prefs.email })}
          hint={
            !data?.mailReady
              ? 'Email delivery is unavailable until the server has a mail provider.'
              : !info.hasGoogle
                ? 'Link a Google account in Account & Security to verify your address.'
                : 'Send a short notice to ' + info.googleEmail + ' for the activities above.'
          }
        />
      </Panel>
      <Panel title="Recent activity">
        <div className="options-actions">
          <button className="secondary" onClick={reload}>
            Refresh
          </button>
          <button
            className="text-action"
            disabled={busy || !unread.length}
            onClick={() =>
              run(() => settingsRequest(info.username, '/inbox', 'PUT', { ids: unread }))
            }
          >
            Mark all as read
          </button>
        </div>
        {state}
        {data?.items.length === 0 && (
          <p className="options-empty">Your inbox is empty. New activity will appear here.</p>
        )}
        {data?.items.map((item) => (
          <div key={item.id} className="inventory-row">
            <div>
              <Link to={fileURL(item.kind, item.file)}>
                {item.actor} {actions[item.type]} {item.title || 'an untitled file'}
              </Link>
              <p>{date(item.at)}</p>
            </div>
            {!item.read && (
              <button
                className="text-action"
                disabled={busy}
                onClick={() =>
                  run(() => settingsRequest(info.username, '/inbox', 'PUT', { ids: [item.id] }))
                }
              >
                Mark read
              </button>
            )}
          </div>
        ))}
      </Panel>
    </>
  )
}

function Privacy({ info }: { info: Preferences }) {
  const { prefs, change } = useWorkspaceOptions()
  const { data, state, run, busy, reload } = useResource<Item[]>(info.username, '/links')
  const [copy, setCopy] = useState('')
  const [manual, setManual] = useState('')
  return (
    <>
      <Panel title="Sharing defaults">
        <div className="appearance-row">
          <div>
            <label htmlFor="invite-role">Invitation permission</label>
            <p>New files stay private until you share them.</p>
          </div>
          <select
            id="invite-role"
            value={prefs.role}
            onChange={(e) => change({ role: e.target.value as WorkspaceOptions['role'] })}
          >
            <option value="viewer">Can view</option>
            <option value="editor">Can edit</option>
          </select>
        </div>
        <div className="appearance-row">
          <div>
            <label htmlFor="expiry">Link expiration</label>
            <p>Applies to new viewer and editor links.</p>
          </div>
          <select
            id="expiry"
            value={prefs.days}
            onChange={(e) => change({ days: Number(e.target.value) })}
          >
            {expiryOptions.map(([days, name]) => (
              <option key={days} value={days}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </Panel>
      <Panel title="Active shared links">
        <p>
          Viewer links allow public reading and downloads. Editor links require sign-in. Revoking
          either link keeps direct invitations in place.
        </p>
        <div className="options-actions">
          <button
            className="secondary"
            onClick={() => {
              reload()
              setManual('')
              setCopy('')
            }}
          >
            Refresh links
          </button>
        </div>
        {state}
        {data?.length === 0 && <p className="options-empty">You have no active shared links.</p>}
        {manual && (
          <input
            readOnly
            aria-label="Copy link manually"
            value={manual}
            onFocus={(e) => e.target.select()}
          />
        )}
        {data?.map((f) => (
          <div className="inventory-row" key={f.id + f.role}>
            <div>
              <Link to={fileURL(f.kind as Kind, f.id)}>{f.title || 'Untitled ' + f.kind}</Link>
              <p>
                {f.role === 'editor' ? 'Editor link' : 'Viewer link'} ·{' '}
                {f.expires ? 'Expires ' + date(f.expires) : 'No expiration'}
              </p>
            </div>
            <div className="file-actions">
              <button
                className="secondary"
                onClick={async () => {
                  const url =
                    location.origin +
                    fileURL(f.kind as Kind, f.id) +
                    (f.role === 'editor' ? '#edit=' : '#view=') +
                    f.link
                  try {
                    await navigator.clipboard.writeText(url)
                    setCopy(f.link || '')
                    setManual('')
                  } catch {
                    setManual(url)
                  }
                }}
              >
                {copy === f.link ? 'Copied' : 'Copy link'}
              </button>
              <button
                className="text-action danger"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      f.role === 'editor'
                        ? 'Revoke the editor link and disconnect its editors?'
                        : 'Revoke the viewer link? Existing downloads will remain available.',
                    )
                  )
                    void run(async () => {
                      await request('/documents/' + encodeURIComponent(f.id) + '/link', {
                        method: 'PUT',
                        headers: {
                          'Content-Type': 'application/json',
                          'X-SyncSpace-User': info.username,
                        },
                        body: JSON.stringify({ enabled: false, role: f.role }),
                      })
                      setManual('')
                    })
                }}
              >
                Revoke
              </button>
            </div>
          </div>
        ))}
      </Panel>
    </>
  )
}

function Storage({ info }: { info: Preferences }) {
  const { data, state, busy, run, reload } = useResource<Item[]>(info.username, '/storage')
  const files = data ?? []
  const [tab, setTab] = useState('Files')
  const totals = ['Files', 'Uploads', 'Trash'].map((label) => {
    const items = files.filter(
      (f) => (f.trashedAt ? 'Trash' : f.kind === 'upload' ? 'Uploads' : 'Files') === label,
    )
    return { label, items, size: items.reduce((n, f) => n + f.bytes, 0) }
  })
  const current = totals.find((t) => t.label === tab)!
  const total = totals.reduce((n, t) => n + t.size, 0)
  function manage(f: Item, action: 'trash' | 'restore' | 'delete') {
    if (
      action === 'delete' &&
      !confirm('Permanently delete “' + (f.title || 'Untitled') + '”? This cannot be undone.')
    )
      return
    if (
      action === 'trash' &&
      !confirm(
        f.kind === 'upload'
          ? 'Move this upload to trash?'
          : 'Move this file to trash? All invitations and public links will be revoked.',
      )
    )
      return
    void run(() =>
      settingsRequest(
        info.username,
        '/storage/' + (f.kind === 'upload' ? 'uploads' : 'files') + '/' + f.id + '/' + action,
        'POST',
      ),
    )
  }
  return (
    <>
      <Panel title="Storage usage">
        <div className="usage-total">
          {fmt(total)} <span>stored</span>
        </div>
        <div className="usage-bar" aria-hidden="true">
          {totals.map((t) => (
            <span key={t.label} style={{ width: (total ? (100 * t.size) / total : 0) + '%' }} />
          ))}
        </div>
        <div className="usage-legend">
          {totals.map((t) => (
            <span key={t.label}>
              {t.label} <strong>{fmt(t.size)}</strong>
            </span>
          ))}
        </div>
        <p>
          Includes your saved editor data and private uploads, including items in trash. Files shared
          with you are excluded.
        </p>
      </Panel>
      <Panel title="Manage storage">
        <div className="options-actions">
          <button className="secondary" onClick={reload}>
            Refresh
          </button>
          <label className="upload-trigger">
            Upload file
            <input
              type="file"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                void run(async () => {
                  if (f.size === 0 || f.size > 5 * 1024 * 1024)
                    throw Error('Choose a nonempty file up to 5 MB.')
                  const r = await fetch(api + '/account/uploads?name=' + encodeURIComponent(f.name), {
                    method: 'POST',
                    headers: {
                      'X-SyncSpace-User': info.username,
                      'Content-Type': 'application/octet-stream',
                    },
                    body: f,
                  })
                  if (!r.ok) throw Error((await r.json()).error || 'Upload failed.')
                  setTab('Uploads')
                })
              }}
            />
          </label>
        </div>
        <p>Uploads are private downloads up to 5 MB per file.</p>
        <div className="editor-tabs" role="group" aria-label="Storage category">
          {totals.map((t) => (
            <button aria-pressed={t.label === tab} key={t.label} onClick={() => setTab(t.label)}>
              {t.label} ({t.items.length})
            </button>
          ))}
        </div>
        {state}
        {busy && <p role="status">Updating storage…</p>}
        {tab === 'Trash' && <p>Restored items are private. Deleting an item here is permanent.</p>}
        {data && !current.items.length && (
          <p className="options-empty">
            {tab === 'Trash'
              ? 'Trash is empty.'
              : tab === 'Uploads'
                ? 'You have no uploads.'
                : 'You have no files here yet.'}
          </p>
        )}
        {current.items.map((f) => (
          <div className="inventory-row" key={f.id}>
            <div>
              <strong>{f.title || 'Untitled ' + f.kind}</strong>
              <p>
                {f.kind} · {fmt(f.bytes)}
                {f.trashedAt ? ' · Trashed ' + date(f.trashedAt) : ''}
              </p>
            </div>
            <div className="file-actions">
              {f.trashedAt ? (
                <>
                  <button className="secondary" disabled={busy} onClick={() => manage(f, 'restore')}>
                    Restore
                  </button>
                  <button
                    className="text-action danger"
                    disabled={busy}
                    onClick={() => manage(f, 'delete')}
                  >
                    Delete forever
                  </button>
                </>
              ) : (
                <>
                  {f.kind === 'upload' ? (
                    <a href={api + '/account/uploads/' + f.id} download>
                      Download
                    </a>
                  ) : (
                    <Link to={fileURL(f.kind, f.id)}>Open</Link>
                  )}
                  <button
                    className="text-action danger"
                    disabled={busy}
                    onClick={() => manage(f, 'trash')}
                  >
                    Move to trash
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </Panel>
    </>
  )
}

function Accessibility() {
  const appearance = useAppearance()
  const options = useWorkspaceOptions()
  return (
    <>
      <Panel title="Display and motion">
        <p>These options also update Appearance.</p>
        <Toggle
          title="Higher contrast"
          hint="Make text and borders more distinct."
          on={appearance.prefs.contrast}
          toggle={() => appearance.change({ contrast: !appearance.prefs.contrast })}
        />
        <Toggle
          title="Reduce motion"
          hint="Minimize animations. Your device’s reduced motion setting is always respected."
          on={appearance.prefs.motion}
          toggle={() => appearance.change({ motion: !appearance.prefs.motion })}
        />
        <Link to="/settings/appearance" className="option-link">
          Change text size and font
        </Link>
      </Panel>
      <Panel title="Keyboard shortcuts">
        <Toggle
          title="Quick shortcuts"
          hint="Enable the workspace search and document view shortcuts."
          on={options.prefs.shortcuts}
          toggle={() => options.change({ shortcuts: !options.prefs.shortcuts })}
        />
        {(
          [
            ['Search workspace', '/'],
            ['Toggle focus mode', 'Alt + Shift + F'],
            ['Toggle outline', 'Alt + Shift + O'],
            ['Save changes', 'Ctrl / ⌘ + S'],
            ['Bold, italic or underline', 'Ctrl / ⌘ + B, I or U'],
            ['Close a dialog or leave focus mode', 'Esc'],
          ] as const
        ).map(([action, keys], i) => (
          <div className="key-row" key={action}>
            <span>{action}</span>
            <kbd>{i < 3 && !options.prefs.shortcuts ? 'Off' : keys}</kbd>
          </div>
        ))}
      </Panel>
    </>
  )
}
function Help() {
  const repo = 'https://github.com/BipashaBi/SyncSpace'
  return (
    <>
      <Panel title="User guide">
        {[
          [
            'Create and edit',
            'Choose a file in the workspace. Rename it in the top bar. In documents, press Enter to move from the file name to the heading on the page. The heading prints with your content. Wait for Saved before closing a file.',
          ],
          [
            'Invite collaborators',
            'In Share, enter the other person’s username. Choose Can edit or Can view. Create a viewer link for public reading or an editor link for signed-in collaborators. Revoke links under Privacy & Sharing.',
          ],
          [
            'Comment and mention',
            'Open Comments in the file footer. Type @ followed by a collaborator’s username to notify them. Comments are visible to signed-in members of that file.',
          ],
          [
            'Print and export',
            'Choose PDF to download a document. Ctrl+P or the printer button opens a clean PDF. Set paper size in Editor Preferences. If you print the webpage through the browser menu, turn off headers and footers.',
          ],
          [
            'Recover a file',
            'Open Storage, select Trash and choose Restore. Reinvite collaborators if needed.',
          ],
          [
            'Work offline',
            'Keep the open file in the same browser. Reconnect and wait for Saved. Avoid clearing browser data while edits are pending.',
          ],
        ].map(([title, body]) => (
          <details key={title}>
            <summary>{title}</summary>
            <p>{body}</p>
          </details>
        ))}
      </Panel>
      <Panel title="About SyncSpace">
        <div className="inventory-row">
          <div>
            <strong>SyncSpace</strong>
            <p>Version {version} · Development build</p>
          </div>
          <a href={repo} target="_blank" rel="noreferrer">
            GitHub repository
          </a>
        </div>
        <div className="inventory-row">
          <div>
            <strong>Feedback</strong>
            <p>GitHub issues are public. Leave out private links and personal details.</p>
          </div>
          <a href={repo + '/issues/new'} target="_blank" rel="noreferrer">
            Share feedback
          </a>
        </div>
      </Panel>
    </>
  )
}
export default function MoreSettings({ section, info }: { section: string; info: Preferences }) {
  const store = useWorkspaceOptions()
  const appearance = useAppearance()
  const sync = section === 'accessibility' && appearance.status !== 'ready' ? appearance : store
  return (
    <div className="option-panels">
      {section === 'help' ? (
        <Help />
      ) : section === 'storage' ? (
        <Storage info={info} />
      ) : (
        <>
          <SaveStatus store={sync} />
          {!['loading', 'unavailable', 'conflict'].includes(sync.status) &&
            (section === 'privacy' ? (
              <Privacy info={info} />
            ) : section === 'notifications' ? (
              <Notifications info={info} />
            ) : (
              <Accessibility />
            ))}
        </>
      )}
    </div>
  )
}
