import { useWorkspaceOptions } from '../workspaceOptions'
import { useContext, useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  FileText,
  Plus,
  Presentation,
  Sheet,
  Search,
  X,
  ArrowDownWideNarrow,
  Files,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Account } from '../account'
import AccountMenu from '../components/AccountMenu'
import ThemeSwitch from '../components/ThemeSwitch'
import {
  kinds,
  fileURL,
  type Kind,
  api,
  request,
  templateKeys,
  templates,
  type Template,
} from '../documents'
import Brand from '../components/Brand'

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const icons = { document: FileText, presentation: Presentation, spreadsheet: Sheet }
const labels = {
  document: 'Blank document',
  presentation: 'New presentation',
  spreadsheet: 'New spreadsheet',
}
type Doc = { kind: Kind; owner: string; roomId: string; title: string; updatedAt: string }

export default function HomePage() {
  const {
    prefs: { shortcuts },
  } = useWorkspaceOptions()
  const username = useContext(Account)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [documents, setDocuments] = useState<Doc[]>([])
  const [status, setStatus] = useState('loading')
  const [filter, setFilter] = useState<Kind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const search = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    document.title = 'My workspace · SyncSpace'
    const controller = new AbortController()
    fetch(api + '/documents', { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw Error()
        return res.json()
      })
      .then((data) => {
        setDocuments(data ?? [])
        setStatus('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!shortcuts) return
    function shortcut(e: KeyboardEvent) {
      if (e.key === '/' && document.activeElement !== search.current && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        search.current?.focus()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('keydown', shortcut)
    }
  }, [shortcuts])

  async function create(template?: Template, kind: Kind = 'document') {
    if (busy) return
    setBusy(true)
    const model = template && templates[template]
    const blocks = model
      ? [
          { text: model.intro },
          ...model.sections.flatMap(([heading, text]) =>
            heading ? [{ heading: true, text: heading }, { text }] : [{ text }],
          ),
        ]
      : []
    try {
      const doc = await request('/documents', {
        method: 'POST',
        body: JSON.stringify({ kind, title: model?.title || '', blocks }),
      })
      navigate(fileURL(kind, doc.roomId))
    } catch {
      setError('Could not create the file. Check your connection or sign in again.')
      setBusy(false)
    }
  }
  async function logout() {
    try {
      await request('/logout', { method: 'POST' })
      location.replace('/')
    } catch {
      setError('Could not sign out. Check your connection.')
    }
  }
  const visible = documents
    .filter((doc) => filter === 'all' || (doc.kind || 'document') === filter)
    .filter((doc) =>
      (doc.title || 'Untitled ' + (doc.kind || 'document'))
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
  if (sort === 'title')
    visible.sort((a, b) =>
      (a.title || 'Untitled document').localeCompare(b.title || 'Untitled document'),
    )

  return (
    <div className="home">
      <header className="topbar">
        <Brand />
        <label className="search">
          <Search size={18} />
          <input
            ref={search}
            placeholder="Search all files"
            aria-label="Search all files"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('')
            }}
          />
          {query ? (
            <button aria-label="Clear search" onClick={() => setQuery('')}>
              <X size={16} />
            </button>
          ) : (
            shortcuts && <kbd>/</kbd>
          )}
        </label>
        <div className="account-actions">
          <ThemeSwitch />
          <AccountMenu onLogout={logout} />
        </div>
      </header>
      <main className="library">
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {!query && (
          <>
            <h1>My workspace</h1>
            <div className="create-cards">
              {kinds.map((kind) => {
                const Icon = icons[kind]
                return (
                  <button
                    className={'create-card ' + kind}
                    key={kind}
                    disabled={busy}
                    onClick={() => create(undefined, kind)}
                  >
                    <Icon size={24} />
                    <span>{labels[kind]}</span>
                    <span className="card-art" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                    <Plus size={18} />
                  </button>
                )
              })}
            </div>
            <h2>Document templates</h2>
            <div className="templates">
              {templateKeys.map((key) => (
                <button onClick={() => create(key)} key={key}>
                  <span className={'preview ' + key} aria-hidden="true">
                    <span className="mini">
                      <b>{templates[key].title}</b>
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                  </span>
                  {templates[key].title}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="list-title">
          <h2>{query ? 'Search results' : 'Recent files'}</h2>
          <label>
            <ArrowDownWideNarrow size={17} />
            <select aria-label="Sort files" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recent">Last edited</option>
              <option value="title">Title A–Z</option>
            </select>
          </label>
        </div>
        <nav className="file-filter" aria-label="File type">
          {(['all', ...kinds] as const).map((type) => (
            <button key={type} aria-pressed={type === filter} onClick={() => setFilter(type)}>
              {type === 'all' ? 'All files' : type[0].toUpperCase() + type.slice(1) + 's'}
            </button>
          ))}
        </nav>
        <section className="documents" aria-label="Files">
          {status === 'loading' ? (
            <p role="status">Loading files…</p>
          ) : status === 'error' ? (
            <p role="alert">
              Couldn’t load files. <button onClick={() => location.reload()}>Try again</button>
            </p>
          ) : !visible.length ? (
            <div className="empty">
              <Files size={30} />
              <strong>
                {query
                  ? 'No matching files'
                  : filter === 'all'
                    ? 'No files yet'
                    : 'No ' + filter + 's yet'}
              </strong>
              {query ? (
                <button onClick={() => setQuery('')}>Clear search</button>
              ) : (
                'Create a file above to get started.'
              )}
            </div>
          ) : (
            visible.map((doc) => {
              const Icon = icons[doc.kind] || FileText
              return (
                <Link key={doc.roomId} to={fileURL(doc.kind, doc.roomId)}>
                  <Icon aria-label={doc.kind || 'document'} size={19} />
                  <strong>{doc.title || 'Untitled ' + (doc.kind || 'document')}</strong>
                  {doc.owner !== username && <small>Shared by {doc.owner}</small>}
                  <time>{doc.updatedAt && dateFormat.format(new Date(doc.updatedAt))}</time>
                  <ArrowUpRight size={17} />
                </Link>
              )
            })
          )}
        </section>
      </main>
    </div>
  )
}
