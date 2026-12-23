import { useWorkspaceOptions, expiryOptions } from '../workspaceOptions'
import { useEditorPreferences } from '../editorPreferences'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Check,
  ChevronRight,
  Cloud,
  CloudCheck,
  CloudOff,
  Copy,
  Link2,
  LoaderCircle,
  Printer,
  Download,
  Users,
  X,
} from 'lucide-react'
import { request } from '../documents'
import ThemeSwitch from './ThemeSwitch'
import type { FileSession } from './useFile'
import Brand from './Brand'

export default function EditorNavbar({ doc }: { doc: FileSession }) {
  const { prefs } = useEditorPreferences()
  const { prefs: options, status: optionsStatus } = useWorkspaceOptions()
  const [days, setDays] = useState(0)
  const [expires, setExpires] = useState<string | null>(null)
  const navigate = useNavigate()
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [people, setPeople] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState('')
  const [person, setPerson] = useState('')
  const [role, setRole] = useState('editor')
  const endpoint = '/documents/' + encodeURIComponent(doc.roomId)
  async function change(username: string, role: string) {
    setProblem('')
    try {
      setPeople(
        await request(endpoint + '/access', {
          method: 'PUT',
          body: JSON.stringify({ username, role }),
        }),
      )
      setPerson('')
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not change access')
    }
  }
  const [copy, setCopy] = useState('Copy link')
  const [link, setLink] = useState('')
  const [publishing, setPublishing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [mode, setMode] = useState<'invite' | 'public'>('invite')
  const url =
    location.origin + location.pathname + (mode === 'public' && link ? '#view=' + link : '')
  const filename = doc.title || 'Untitled ' + doc.kind
  const format = { document: 'PDF', spreadsheet: 'Excel', presentation: 'PowerPoint' }[doc.kind]
  async function download() {
    setExporting(true)
    try {
      const { downloadFile } = await import('../export')
      await downloadFile(doc, filename.replace(/[<>:"/\\|?*]/g, '_').slice(0, 120), prefs.pageSize)
    } catch (e) {
      console.error(e)
      window.alert('Could not download this file. Please retry when connected.')
    } finally {
      setExporting(false)
    }
  }
  async function changeLink(enabled: boolean) {
    setProblem('')
    setPublishing(true)
    try {
      const token = await request(endpoint + '/link', {
        method: 'PUT',
        body: JSON.stringify({ enabled, days }),
      })
      setLink(token)
      setExpires(enabled && days ? new Date(Date.now() + days * 86400000).toISOString() : null)
      setMode(token ? 'public' : 'invite')
      setCopy('Copy link')
    } catch {
      setProblem('Could not change link access. Please try again.')
    } finally {
      setPublishing(false)
    }
  }
  const loading = doc.status === 'loading' || doc.status === 'unavailable'
  const text = {
    saved: 'Saved',
    saving: 'Saving…',
    failed: 'Sync paused',
    offline: 'Offline',

    loading: 'Opening…',
    unavailable: 'Unavailable',
  }[doc.status]
  const Icon =
    doc.status === 'saved'
      ? CloudCheck
      : doc.status === 'failed'
        ? CloudOff
        : doc.status === 'saving'
          ? LoaderCircle
          : Cloud

  async function leave() {
    if (loading || (await doc.save()) || window.confirm('Edits are not synced. Leave this page?'))
      navigate('/')
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setCopy('Copied')
    } catch {
      field.current?.select()
      setCopy('Copy manually')
    }
  }
  return (
    <header className="topbar">
      <button aria-label="SyncSpace – Back to documents" title="Back to documents" onClick={leave}>
        <Brand />
      </button>
      <ChevronRight className="crumb" size={16} />
      <button
        className="filename"
        title={doc.editable ? 'Edit title' : filename}
        onClick={() => {
          const title = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('#doc-title')
          title?.focus()
          title?.select()
        }}
      >
        {filename}
      </button>
      {!doc.preview && (
        <button
          className={'save ' + doc.status}
          aria-live="polite"
          title={text}
          disabled={doc.status !== 'failed' && doc.status !== 'saving'}
          onClick={() => (doc.status === 'failed' ? location.reload() : doc.save())}
        >
          <Icon size={17} />
          <span>{text}</span>
        </button>
      )}
      <div className="spacer" />
      {!doc.preview && (
        <div className="peers" title={doc.user.name + ' (you)'}>
          <Users size={16} />
          {doc.online || '–'}
          <span>{doc.online ? 'online' : 'Connecting'}</span>
        </div>
      )}
      <ThemeSwitch />
      <button
        className="tool download"
        title={'Download ' + format}
        aria-label={'Download ' + format}
        onClick={download}
        disabled={loading || exporting}
      >
        {exporting ? <LoaderCircle size={17} /> : <Download size={17} />}
        <span>{format}</span>
      </button>
      {doc.kind === 'document' && (
        <button
          className="tool print"
          title="Print or save as PDF"
          aria-label="Print or save as PDF"
          onClick={() => window.print()}
          disabled={loading}
        >
          <Printer size={18} />
        </button>
      )}
      {doc.preview ? (
        <span className="readonly">View only</span>
      ) : (
        <>
          <button
            className="primary"
            disabled={
              optionsStatus === 'loading' ||
              loading ||
              doc.status === 'failed' ||
              doc.status === 'offline'
            }
            onClick={async () => {
              if (!(await doc.save())) return
              setProblem('')
              if (doc.role === 'owner') {
                try {
                  const meta = await request(endpoint)
                  setPeople(meta.access || {})
                  setRole(options.role)
                  setDays(options.days)
                  setExpires(meta.expires || null)
                  setLink(meta.link || '')
                  setMode('invite')
                } catch {
                  setPeople({})
                  setLink('')
                  setMode('invite')
                  setProblem('Could not load access list.')
                }
              }
              setCopy('Copy link')
              dialog.current?.showModal()
            }}
          >
            <Link2 size={17} /> Share
          </button>
          <dialog
            ref={dialog}
            aria-labelledby="share-title"
            onClick={(e) => {
              if (e.target === dialog.current) dialog.current?.close()
            }}
          >
            <div className="share-body">
              <button aria-label="Close" className="tool" onClick={() => dialog.current?.close()}>
                <X size={19} />
              </button>
              <h2 id="share-title">Share {doc.kind}</h2>
              <p className="self-name">
                Your username is <strong>{doc.user.name}</strong>
              </p>
              <p>
                {doc.role === 'owner'
                  ? 'Invite people by their SyncSpace username.'
                  : 'Only the owner can change access.'}{' '}
                Invited collaborators sign in to work together.
              </p>
              {doc.role === 'owner' && (
                <>
                  <form
                    className="invite"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void change(person, role)
                    }}
                  >
                    <input
                      aria-label="Username"
                      placeholder="Username"
                      value={person}
                      onChange={(e) => setPerson(e.target.value)}
                      required
                    />
                    <select
                      aria-label="Access"
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                    >
                      <option value="editor">Can edit</option>
                      <option value="viewer">Can view</option>
                    </select>
                    <button className="primary">Invite</button>
                  </form>
                  {Object.entries(people).map(([name, access]) => (
                    <div key={name} className="person">
                      <span>{name}</span>
                      <select
                        aria-label={'Access for ' + name}
                        value={access}
                        onChange={(e) => change(name, e.target.value)}
                      >
                        <option value="editor">Can edit</option>
                        <option value="viewer">Can view</option>
                        <option value="remove">Remove</option>
                      </select>
                    </div>
                  ))}
                  {problem && (
                    <p className="error" role="alert">
                      {problem}
                    </p>
                  )}
                </>
              )}
              {doc.role === 'owner' && (
                <div className="link-controls">
                  <label>
                    <input
                      type="checkbox"
                      checked={!!link}
                      disabled={publishing}
                      onChange={(e) => changeLink(e.target.checked)}
                    />{' '}
                    Anyone with the link can view
                  </label>
                  {!link && (
                    <label>
                      Link expiration
                      <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                        {expiryOptions.map(([n, label]) => (
                          <option value={n} key={n}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {link && expires && <p>Expires {new Date(expires).toLocaleString()}</p>}
                  {link && (
                    <>
                      <p>
                        No sign-in required for the view link. Viewers see the last saved version on
                        refresh. Uncheck to revoke it.
                      </p>
                      <select
                        aria-label="Link type"
                        value={mode}
                        onChange={(e) => {
                          setMode(e.target.value === 'public' ? 'public' : 'invite')
                          setCopy('Copy link')
                        }}
                      >
                        <option value="invite">Private link for invited people</option>
                        <option value="public">Anyone with the link · View only</option>
                      </select>
                    </>
                  )}
                </div>
              )}
              <input
                ref={field}
                value={url}
                readOnly
                aria-label="File link"
                onFocus={(e) => e.target.select()}
              />
              <button className="primary" onClick={copyLink}>
                {copy === 'Copied' ? <Check size={17} /> : <Copy size={17} />}
                {copy}
              </button>
            </div>
          </dialog>
        </>
      )}
    </header>
  )
}
