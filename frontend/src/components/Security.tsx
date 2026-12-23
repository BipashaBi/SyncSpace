import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, Monitor, Smartphone } from 'lucide-react'
import { settingsRequest, message, type Preferences, type Device } from '../profile'

function PasswordField({ label, name }: { label: string; name: string }) {
  const [reveal, setReveal] = useState(false)
  const action = (reveal ? 'Hide ' : 'Show ') + label.toLowerCase()
  return (
    <div>
      <label htmlFor={'credential-' + name}>{label}</label>
      <div className="secret-input">
        <input
          id={'credential-' + name}
          type={reveal ? 'text' : 'password'}
          name={name}
          required
          minLength={name === 'current' ? 1 : 8}
          maxLength={72}
          autoComplete={name === 'current' ? 'current-password' : 'new-password'}
        />
        <button type="button" aria-label={action} title={action} onClick={() => setReveal(!reveal)}>
          {reveal ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </div>
  )
}
function timeText(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function Sessions({ username }: { username: string }) {
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    const load = async () => {
      if (document.hidden) return
      try {
        const list = await settingsRequest<Device[]>(
          username,
          '/sessions',
          'GET',
          undefined,
          ctrl.signal,
        )
        if (!ctrl.signal.aborted) {
          setDevices(list)
          setError('')
        }
      } catch (e) {
        if (!ctrl.signal.aborted) setError(message(e))
      }
    }
    void load()
    const timer = window.setInterval(load, 30000)
    document.addEventListener('visibilitychange', load)
    return () => {
      ctrl.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [username, refresh])
  async function end(device?: Device) {
    if (
      !confirm(
        device
          ? 'Sign out ' + device.device + '? Its open editors will disconnect.'
          : 'Sign out of every device, including this one? Unsynced edits may be left on those devices.',
      )
    )
      return
    setBusy(true)
    setError('')
    setStatus('')
    try {
      if (!device) {
        await settingsRequest(username, '/logout-all', 'POST')
        location.replace('/')
        return
      }
      await settingsRequest(username, '/sessions/' + device.id, 'DELETE')
      setDevices((old) => old?.filter((d) => d.id !== device.id) || [])
      setStatus('Session signed out.')
      setRefresh((n) => n + 1)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="settings-card session-card">
      <div className="security-row">
        <div>
          <h3>Active sessions</h3>
          <p>Browser and device names are approximate.</p>
        </div>
        <button
          className="text-action"
          disabled={busy}
          onClick={() => {
            setStatus('')
            setRefresh((v) => v + 1)
          }}
        >
          Refresh
        </button>
      </div>
      {!devices && !error && <p role="status">Loading sessions…</p>}
      {devices?.map((d) => (
        <div className="session-line" key={d.id}>
          <div className="device-symbol" aria-hidden="true">
            {/Android|iPhone|iPad/.test(d.device) ? <Smartphone size={20} /> : <Monitor size={20} />}
          </div>
          <div className="device-detail">
            <strong>{d.device}</strong>
            {d.current && <span className="current-session">This session</span>}
            <p>
              {d.method} · Signed in {timeText(d.started)}
            </p>
            {!d.current && <p>Last request {timeText(d.lastSeen)}</p>}
          </div>
          {!d.current && (
            <button className="text-action danger" disabled={busy} onClick={() => end(d)}>
              Sign out
            </button>
          )}
        </div>
      ))}
      {status && (
        <p role="status" className="account-success">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="account-error">
          {error}
        </p>
      )}
      <div className="all-out">
        <button className="secondary danger" disabled={busy} onClick={() => end()}>
          Sign out of all devices
        </button>
      </div>
    </section>
  )
}

type Action = 'password' | 'link' | 'unlink'
export default function Security({
  info,
  update,
}: {
  info: Preferences
  update: (v: Preferences) => void
}) {
  const { username, hasPassword, hasGoogle, googleAvailable, pendingGoogle } = info
  const [params, setParams] = useSearchParams()
  const [form, setForm] = useState<Action | null>(
    pendingGoogle ? (hasPassword ? 'link' : 'password') : null,
  )
  const [error, setError] = useState(
    params.has('signin')
      ? 'Google verification failed or was cancelled. Choose the matching account and try again.'
      : params.has('google') && !pendingGoogle
        ? 'Verification expired. Please try again.'
        : '',
  )
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  function resetURL() {
    if (params.size) setParams({}, { replace: true })
  }
  function open(action: Action) {
    setForm(action)
    setNotice('')
    setError('')
  }
  async function verify() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const url = await settingsRequest<string>(username, '/google/start', 'POST')
      location.assign(url)
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  async function cancel() {
    setError('')
    setBusy(true)
    try {
      if (pendingGoogle) {
        await settingsRequest(username, '/google/pending', 'DELETE')
        update({ ...info, pendingGoogle: undefined })
      }
      resetURL()
      setForm(null)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!form || busy) return
    const data = new FormData(e.currentTarget)
    const current = String(data.get('current') || '')
    const password = String(data.get('password') || '')
    setError('')
    setNotice('')
    if (form === 'password') {
      if (password !== data.get('repeat')) {
        setError('The new passwords do not match.')
        return
      }
      if (new TextEncoder().encode(password).length > 72 || !password.trim()) {
        setError('Use a nonblank password of 8 to 72 bytes.')
        return
      }
    }
    setBusy(true)
    try {
      const proof = pendingGoogle?.id
      if (form === 'password') {
        await settingsRequest(username, '/password', 'PUT', { current, password, proof })
      } else {
        await settingsRequest(username, '/google', 'PUT', { action: form, current, proof })
      }
      const result =
        form === 'password'
          ? hasPassword
            ? 'Password changed.'
            : 'Password added.'
          : form === 'link'
            ? 'Google connected.'
            : 'Google disconnected.'
      resetURL()
      setForm(null)
      setReload((n) => n + 1)
      update({
        ...info,
        hasPassword: true,
        hasGoogle: form === 'password' ? hasGoogle : form === 'link',
        googleEmail:
          form === 'password' ? info.googleEmail : form === 'link' ? pendingGoogle?.email || '' : '',
        pendingGoogle: undefined,
      })
      setNotice(result + ' Other sessions have been signed out.')
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const passwordAction = hasPassword ? 'Change password' : 'Set password'
  const providerAction = hasGoogle ? 'Disconnect Google' : 'Connect Google'
  const changeForm = form && (
    <form className="credentials" onSubmit={submit} key={form}>
      <fieldset disabled={busy}>
        <input
          className="login-handle"
          readOnly
          value={username}
          autoComplete="username"
          name="username"
          aria-label="Username"
          tabIndex={-1}
        />
        {pendingGoogle && (
          <p>
            Verified with Google as <strong>{pendingGoogle.email}</strong>. Confirm within five
            minutes.
          </p>
        )}
        {form === 'unlink' && (
          <p>After disconnecting, use your SyncSpace username and password to sign in.</p>
        )}
        {hasPassword && <PasswordField label="Current password" name="current" />}
        {form === 'password' && (
          <>
            <div className="password-pair">
              <PasswordField label="New password" name="password" />
              <PasswordField label="Confirm new password" name="repeat" />
            </div>
            <p>Use at least 8 characters, up to 72 bytes.</p>
          </>
        )}
        <p>Saving will sign out all other sessions, including any open editors on those devices.</p>
        {error && (
          <p className="account-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-buttons">
          <button className="text-action" type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="primary">
            {busy ? 'Saving…' : form === 'password' ? passwordAction : providerAction}
          </button>
        </div>
      </fieldset>
    </form>
  )
  return (
    <>
      {notice && (
        <p className="account-success" role="status">
          {notice}
        </p>
      )}
      {!form && error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
      <section className="settings-card sign-methods">
        <div className="security-row">
          <div>
            <h3>Password</h3>
            <p>
              {hasPassword
                ? 'Use your username and password to sign in.'
                : 'Verify your Google account to add a password.'}
            </p>
          </div>
          {form !== 'password' && (
            <button
              className="secondary"
              disabled={!!form || busy || (!hasPassword && !googleAvailable)}
              onClick={() => (hasPassword ? open('password') : verify())}
            >
              {hasPassword ? passwordAction : 'Verify with Google'}
            </button>
          )}
        </div>
        {form === 'password' && changeForm}
        <div className="security-row google-row">
          <div>
            <h3>Google sign-in</h3>
            {hasGoogle && <p>Connected{info.googleEmail ? ' as ' + info.googleEmail : ''}.</p>}
            {!googleAvailable ? (
              <p>Google sign-in is not configured for this address.</p>
            ) : (
              !hasGoogle && <p>Use Google to sign in to this workspace.</p>
            )}
            {hasGoogle && !hasPassword && <p>Add a password before disconnecting Google.</p>}
          </div>
          {!hasGoogle && googleAvailable && form !== 'link' && (
            <button className="secondary" disabled={!!form || busy} onClick={verify}>
              Connect Google
            </button>
          )}
          {hasGoogle && hasPassword && form !== 'unlink' && (
            <button className="secondary" disabled={!!form || busy} onClick={() => open('unlink')}>
              Disconnect Google
            </button>
          )}
        </div>
        {form && form !== 'password' && changeForm}
      </section>
      <Sessions key={reload} username={username} />
    </>
  )
}
