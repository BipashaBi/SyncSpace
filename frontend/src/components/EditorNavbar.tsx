import { PrivateLink, ShareLinks, type Links } from './ShareLinks'
import { useWorkspaceOptions } from '../workspaceOptions'
import { useEditorPreferences } from '../editorPreferences'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChevronRight,
  Cloud,
  CloudCheck,
  CloudOff,
  Link2,
  LoaderCircle,
  Pencil,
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
  const [links, setLinks] = useState<Links | null>(null)
  const navigate = useNavigate()
  const dialog = useRef<HTMLDialogElement>(null)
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
  const [exporting, setExporting] = useState(false)
  const { filename } = doc
  const format = { document: 'PDF', spreadsheet: 'Excel', presentation: 'PowerPoint' }[doc.kind]
  const loading = doc.status === 'loading' || doc.status === 'unavailable'
  async function download(print = false) {
    if (loading || exporting) return
    // Reserve the tab during the click or key event, before loading PDF fonts.
    // If pop-ups are blocked, download the same document for printing.
    const preview = print ? window.open('', '_blank') : null
    setExporting(true)
    try {
      if (preview) {
        preview.opener = null
        preview.document.title = filename
        preview.document.body.textContent = 'Preparing your PDF…'
      }
      const { downloadFile } = await import('../export')
      await downloadFile(
        doc,
        filename.replace(/[<>:"/\\|?*]/g, '_').slice(0, 120),
        prefs.pageSize,
        preview,
      )
    } catch (e) {
      preview?.close()
      console.error(e)
      window.alert(
        e instanceof Error && e.message === 'Image unavailable'
          ? 'An image could not load. Reconnect or retry the image before exporting.'
          : 'Could not download this file. Please retry when connected.',
      )
    } finally {
      setExporting(false)
    }
  }
  useEffect(() => {
    if (doc.kind !== 'document') return
    function printShortcut(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== 'p' ||
        event.defaultPrevented
      )
        return
      event.preventDefault()
      if (!event.repeat) void download(true)
    }
    window.addEventListener('keydown', printShortcut, true)
    return () => window.removeEventListener('keydown', printShortcut, true)
  })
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
  return (
    <header className="topbar">
      <button aria-label="SyncSpace – Back to documents" title="Back to documents" onClick={leave}>
        <Brand />
      </button>
      <ChevronRight className="crumb" size={16} />
      {!doc.heading.trim() && <h1 className="visually-hidden">{filename}</h1>}
      <label className="filename" title={doc.editable ? 'Rename ' + filename : filename}>
        <input
          id="file-title"
          aria-label={doc.kind === 'document' ? 'Document title' : 'File title'}
          value={doc.title}
          placeholder={'Untitled ' + doc.kind}
          readOnly={!doc.editable}
          spellCheck={prefs.spellcheck}
          maxLength={256}
          onChange={(e) => doc.rename(e.currentTarget.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            const value = e.currentTarget.value
            if (value !== value.trim()) doc.rename(value.trim())
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !doc.editable) return
            if (e.key === 'Enter') {
              e.preventDefault()
              if (doc.kind === 'document') document.getElementById('doc-title')?.focus()
              else e.currentTarget.blur()
            }
          }}
        />
        {doc.editable && <Pencil size={13} aria-hidden="true" />}
      </label>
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
        onClick={() => download()}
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
          onClick={() => download(true)}
          disabled={loading || exporting}
        >
          <Printer size={18} />
        </button>
      )}
      {doc.preview ? (
        <span className="readonly">View only</span>
      ) : doc.provider.editToken ? (
        <span className="readonly">Editor link</span>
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
                  setLinks(meta)
                } catch {
                  setPeople({})
                  setLinks(null)
                  setProblem('Could not load access list.')
                }
              }
              dialog.current?.showModal()
            }}
          >
            <Link2 size={17} /> Share
          </button>
          <dialog
            className="share-dialog"
            ref={dialog}
            onClose={() => setLinks(null)}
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
              {doc.role === 'owner' && links && (
                <ShareLinks
                  initial={links}
                  days={options.days}
                  endpoint={endpoint}
                  username={doc.user.name}
                />
              )}
              <PrivateLink />
            </div>
          </dialog>
        </>
      )}
    </header>
  )
}
