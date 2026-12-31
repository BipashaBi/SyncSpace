import { apiResponse, request } from './api'
import { guestMode, guestThemeKey } from './guestTheme'
import { applyPalette, neutral, neutralColors } from './neutral'

// Sign-in needs no React, editor, fonts or export libraries. Keep the HTML form
// in place until we know which workspace (if any) belongs to this session.
const page = document.querySelector<HTMLElement>('#signin')!
const loading = document.querySelector<HTMLElement>('#loading')!
const form = page.querySelector('form')!
const submit = form.querySelector('button')!
const switchAccount = page.querySelector<HTMLButtonElement>('.switch-account')!
const theme = page.querySelector<HTMLButtonElement>('.theme-switch')!
const google = page.querySelector<HTMLButtonElement>('.google')!
const system = matchMedia('(prefers-color-scheme: dark)')
let mode = guestMode()

function applyTheme() {
  const dark = mode === 'system' ? system.matches : mode === 'dark'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  applyPalette(neutral.id, neutralColors(dark))
  theme.title = dark ? 'Switch to light mode' : 'Switch to dark mode'
  theme.setAttribute('aria-label', theme.title)
}

function message(text: string) {
  const error = form.querySelector<HTMLElement>('.error')!
  error.hidden = !text
  error.textContent = text
}

async function openWorkspace(username: string) {
  system.removeEventListener('change', applyTheme)
  page.hidden = true
  loading.textContent = 'Opening SyncSpace…'
  loading.hidden = false
  try {
    const { mount } = await import('./main')
    mount(username)
  } catch {
    loading.textContent = 'Unable to load SyncSpace. Check your connection and reload the page.'
  }
}

function showLogin(googleEnabled: boolean) {
  document.title = 'Sign in'
  system.addEventListener('change', applyTheme)
  theme.onclick = () => {
    mode = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    applyTheme()
    try {
      localStorage.setItem(guestThemeKey, mode)
    } catch {
      // The browser can block optional local preferences.
    }
  }
  document.getElementById('oauth')!.hidden = !googleEnabled
  google.onclick = () => {
    // Keep the capability in this tab while Google redirects through the callback.
    if (/^#edit=[a-f0-9]{64}$/.test(location.hash)) {
      try {
        sessionStorage.setItem('syncspace:edit:' + location.pathname, location.hash)
      } catch {
        message('Sign in with a password or reopen the editor link after Google sign-in.')
        return
      }
    }
    location.assign('/api/auth/google/start?next=' + encodeURIComponent(location.pathname))
  }
  if (new URLSearchParams(location.search).get('signin') === 'failed') {
    message('Google sign-in was cancelled or failed. Try again.')
  }
  if (location.hash.startsWith('#edit=')) {
    page.querySelector('p')!.textContent = 'Sign in or create an account to edit this shared file.'
  }
  let register = false
  switchAccount.onclick = () => {
    register = !register
    document.title = register ? 'Create your account' : 'Sign in'
    message('')
    page.querySelector('h1')!.textContent = register
      ? 'Create your account'
      : 'Sign in to SyncSpace'
    const password = form.querySelector<HTMLInputElement>('[name=password]')!
    password.autocomplete = register ? 'new-password' : 'current-password'
    document.getElementById('password-help')!.hidden = !register
    password.value = ''
    submit.querySelector('span')!.textContent = register ? 'Create account' : 'Sign in'
    switchAccount.textContent = register
      ? 'Already registered? Sign in'
      : 'New here? Create an account'
    form.querySelector('input')!.focus()
  }
  form.onsubmit = async (event) => {
    event.preventDefault()
    if (submit.disabled) return
    submit.disabled = switchAccount.disabled = google.disabled = true
    message('')
    try {
      const name = await request(register ? '/register' : '/login', {
        method: 'POST',
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      })
      if (typeof name !== 'string' || !name) throw Error('Unexpected response from SyncSpace.')
      form.reset()
      await openWorkspace(name)
    } catch (err) {
      message(
        err instanceof Error && !(err instanceof TypeError || err instanceof SyntaxError)
          ? err.message
          : 'The SyncSpace server is unavailable. Please try again shortly.',
      )
      submit.disabled = switchAccount.disabled = google.disabled = false
    }
  }
  loading.hidden = true
  page.hidden = false
}

async function start() {
  applyTheme()
  const key = 'syncspace:edit:' + location.pathname
  try {
    const pending = sessionStorage.getItem(key)
    sessionStorage.removeItem(key)
    if (!location.hash && pending && /^#edit=[a-f0-9]{64}$/.test(pending))
      history.replaceState(null, '', location.pathname + location.search + pending)
  } catch {
    // Password sign-in also works without session storage.
  }
  const preview =
    /^\/(docs|slides|sheets)\//.test(location.pathname) &&
    new URLSearchParams(location.hash.slice(1)).get('view')
  // Use the preloaded response on every route, including public file links.
  // Read-only links open independently of the visitor's account.
  const status = fetch('/api/session', { signal: AbortSignal.timeout(75000) })
  if (preview) {
    void status.catch(() => {})
    return openWorkspace('')
  }
  const timer = window.setTimeout(() => {
    loading.textContent = 'Connecting to SyncSpace… Starting the server can take a minute.'
    loading.hidden = false
  }, 700)
  try {
    const session = await apiResponse(await status)
    if (typeof session?.username !== 'string' || typeof session?.google !== 'boolean') {
      throw Error('SyncSpace received an invalid session response. Contact the site owner.')
    }
    if (session.username) return openWorkspace(session.username)
    showLogin(session.google)
  } catch (err) {
    // Do not send passwords until the API responds with a valid session.
    loading.hidden = true
    page.hidden = false
    form.hidden = true
    theme.hidden = true
    page.querySelector('h1')!.textContent = 'Unable to connect to SyncSpace'
    document.title = 'Unable to connect'
    const info = page.querySelector('p')!
    info.setAttribute('role', 'alert')
    info.textContent =
      err instanceof Error && err.name === 'Error'
        ? err.message
        : 'The server may still be starting. Please try again in a minute.'
    switchAccount.textContent = 'Try again'
    switchAccount.onclick = () => location.reload()
  } finally {
    clearTimeout(timer)
  }
}
void start()
