import AppearanceProvider from './components/AppearanceProvider'
import { lazy, Suspense, useEffect } from 'react'
import { Route, Routes, useLocation, Navigate } from 'react-router-dom'
import { Account } from './account'

import DocumentPage from './pages/DocumentPage'
import HomePage from './pages/HomePage'
import { kinds, sections, previewToken } from './documents'

const SettingsPage = lazy(() => import('./pages/SettingsPage'))

export default function App({ account }: { account: string }) {
  const current = useLocation()
  const preview = /^\/(docs|slides|sheets)\//.test(current.pathname) && !!previewToken()
  useEffect(() => {
    if (!preview && !account) location.reload()
  }, [account, preview])
  // Recheck dashboard and settings sessions after a remote sign-out. The
  // file editors have their own reconnect logic for pending offline edits.
  useEffect(() => {
    if (!account || !(current.pathname === '/' || current.pathname.startsWith('/settings'))) return
    const ctrl = new AbortController()
    async function check() {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      try {
        const res = await fetch('/api/session', { signal: ctrl.signal })
        if (res.ok && (await res.json()).username !== account) location.replace('/')
      } catch {
        /* Keep the current page during a network outage. */
      }
    }
    const id = window.setInterval(check, 45000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(id)
      ctrl.abort()
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [account, current.pathname])
  if (!preview && !account) return <a href="/">Sign in to SyncSpace</a>
  const username = preview ? '' : account || ''
  return (
    <AppearanceProvider key={username} username={username}>
      <Account.Provider value={username}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/settings" element={<Navigate to="/settings/profile" replace />} />
          <Route
            path="/settings/:section"
            element={
              <Suspense fallback={<main className="auth-page">Opening settings…</main>}>
                <SettingsPage />
              </Suspense>
            }
          />
          {kinds.map((kind) => (
            <Route
              key={kind}
              path={'/' + sections[kind] + '/:id'}
              element={
                <Suspense fallback={<main className="auth-page">Opening file…</main>}>
                  <DocumentPage kind={kind} />
                </Suspense>
              }
            />
          ))}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Account.Provider>
    </AppearanceProvider>
  )
}
