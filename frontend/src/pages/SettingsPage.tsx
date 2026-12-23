import { settingPages } from '../workspaceOptions'
import MoreSettings from '../components/MoreSettings'
import EditorPreferencesPanel from '../components/EditorPreferencesPanel'
import AppearancePanel from '../components/AppearancePanel'
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { Link, Navigate, NavLink, useParams } from 'react-router-dom'
import { Check, Copy } from 'lucide-react'
import { Avatar } from '../components/AccountMenu'
import Brand from '../components/Brand'
import ThemeSwitch from '../components/ThemeSwitch'
import Security from '../components/Security'
import {
  usePreferences,
  message,
  resizePhoto,
  settingsRequest,
  type Preferences,
  type Profile,
} from '../profile'

type Props = { info: Preferences; update: (data: Preferences) => void }
function ProfileForm({
  info,
  update,
  reportDirty,
}: Props & { reportDirty: (value: boolean) => void }) {
  const [draft, setDraft] = useState(info.profile)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const username = useRef<HTMLInputElement>(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify(info.profile)
  useEffect(() => {
    reportDirty(dirty)
    if (!dirty) return
    const confirmLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', confirmLeave)
    return () => window.removeEventListener('beforeunload', confirmLeave)
  }, [dirty, reportDirty])
  function change(field: keyof Profile, value: string) {
    setDraft((prev) => ({ ...prev, [field]: value }))
    setError('')
    setSaved(false)
  }
  async function choose(file?: File) {
    if (!file) return
    setBusy(true)
    setSaved(false)
    try {
      change('photo', await resizePhoto(file))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !dirty) return
    setBusy(true)
    try {
      const data = await settingsRequest<Pick<Preferences, 'profile' | 'version'>>(
        info.username,
        '/profile',
        'PUT',
        { profile: draft, version: info.version },
      )
      update({ ...info, ...data })
      setDraft(data.profile)
      setError('')
      setSaved(true)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(info.username)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      username.current?.focus()
      username.current?.select()
    }
  }
  return (
    <form className="settings-card profile-form" onSubmit={submit}>
      <fieldset disabled={busy}>
        <div className="photo-row">
          <Avatar name={draft.displayName.trim() || info.username} photo={draft.photo} />
          <div>
            <h3>Profile photo</h3>
            <p>JPG, PNG or WebP up to 5 MB. Cropped to a square.</p>
            <div className="photo-controls">
              <button className="secondary" type="button" onClick={() => picker.current?.click()}>
                {draft.photo ? 'Change photo' : 'Upload photo'}
              </button>
              <input
                hidden
                type="file"
                ref={picker}
                aria-label="Profile photo"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  void choose(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              {draft.photo && (
                <button type="button" className="text-action" onClick={() => change('photo', '')}>
                  Remove photo
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="profile-fields">
          <label>
            Display name
            <input
              autoComplete="name"
              value={draft.displayName}
              maxLength={60}
              onChange={(e) => change('displayName', e.target.value)}
            />
          </label>
          <div>
            <label htmlFor="fixed-handle">Username</label>
            <div className="fixed-handle">
              <input id="fixed-handle" ref={username} value={info.username} readOnly />
              <button
                type="button"
                aria-label={copied ? 'Username copied' : 'Copy username'}
                title="Copy username"
                onClick={copy}
              >
                {copied ? <Check size={17} /> : <Copy size={16} />}
              </button>
            </div>
            <p>Used for sharing. Your username is permanent.</p>
          </div>
          <div className="full">
            <label>
              Contact email
              <input
                type="email"
                autoComplete="email"
                value={draft.email}
                maxLength={254}
                onChange={(e) => change('email', e.target.value)}
              />
            </label>
            <p>
              Private to you. Changing it leaves your sign-in and linked Google account unchanged.
            </p>
          </div>
          <div className="full">
            <div className="bio-caption">
              <label htmlFor="profile-bio">Bio</label>
              <span>{draft.bio.length} / 300</span>
            </div>
            <textarea
              id="profile-bio"
              rows={4}
              maxLength={300}
              value={draft.bio}
              onChange={(e) => change('bio', e.target.value)}
            />
          </div>
        </div>
      </fieldset>
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-foot">
        <span aria-live="polite">{saved ? 'Profile saved' : dirty ? 'Unsaved changes' : ''}</span>
        <button
          className="text-action"
          type="button"
          disabled={busy || (!dirty && !error)}
          onClick={() => {
            setDraft(info.profile)
            setError('')
            setSaved(false)
          }}
        >
          Cancel
        </button>
        <button type="submit" className="primary" disabled={busy || !dirty}>
          {busy ? 'Working…' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}

export default function SettingsPage() {
  const { section } = useParams()
  const editor = section === 'editor'
  const appearance = section === 'appearance'
  const security = section === 'security'
  const { info, setInfo, error, username } = usePreferences()
  const [dirty, setDirty] = useState(false)
  const page = settingPages.find(([path]) => path === section)
  const heading = page?.[1] ?? 'Settings'
  useEffect(() => {
    document.title = heading + ' · SyncSpace'
  }, [heading])
  if (!page) return <Navigate to="/settings/profile" replace />
  function leave(e: MouseEvent<HTMLAnchorElement>) {
    if (e.ctrlKey || e.metaKey || e.currentTarget.pathname === location.pathname) return
    if (dirty && !confirm('Discard unsaved profile changes?')) e.preventDefault()
    else setDirty(false)
  }
  const name = info?.profile.displayName || username
  return (
    <div className="settings-page">
      <header className="topbar">
        <Link to="/" onClick={leave} aria-label="SyncSpace home">
          <Brand />
        </Link>
        <div className="settings-header-actions">
          <Link to="/" onClick={leave}>
            Back to workspace
          </Link>
          <ThemeSwitch />
        </div>
      </header>
      <main className="settings-layout">
        <aside>
          <h1>Settings</h1>
          <div className="settings-person">
            <Avatar name={name} photo={info?.profile.photo} />
            <div>
              <strong>{name}</strong>
              <span>@{username}</span>
            </div>
          </div>
          <nav aria-label="Settings">
            {settingPages.map(([path, title]) => (
              <NavLink key={path} to={'/settings/' + path} onClick={leave}>
                {title}
              </NavLink>
            ))}
          </nav>
        </aside>
        <section className={editor ? 'settings-content editor-settings' : 'settings-content'}>
          <h2>{heading}</h2>
          <p>{page[2]}</p>
          {editor ? (
            <EditorPreferencesPanel />
          ) : appearance ? (
            <AppearancePanel />
          ) : error ? (
            <div role="alert" className="settings-card">
              {error}{' '}
              <button className="secondary" onClick={() => location.reload()}>
                Reload
              </button>
            </div>
          ) : !info ? (
            <div className="settings-card" role="status">
              Loading settings…
            </div>
          ) : section !== 'profile' && !security ? (
            <MoreSettings key={section} section={page[0]} info={info} />
          ) : security ? (
            <Security info={info} update={setInfo} />
          ) : (
            <ProfileForm info={info} update={setInfo} reportDirty={setDirty} />
          )}
        </section>
      </main>
    </div>
  )
}
