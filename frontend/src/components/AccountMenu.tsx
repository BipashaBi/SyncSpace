import { settingPages } from '../workspaceOptions'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { usePreferences } from '../profile'

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => Array.from(s)[0])
    .join('')
    .toUpperCase()
}

export function Avatar({ name, photo }: { name: string; photo?: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {photo ? <img src={photo} width="36" height="36" alt="" /> : initials(name)}
    </span>
  )
}

export default function AccountMenu({ onLogout }: { onLogout: () => void }) {
  const { info, username } = usePreferences()
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const name = info?.profile.displayName || username
  useEffect(() => {
    if (!open) return
    function outside(e: Event) {
      if (!container.current?.contains(e.target as Node)) setOpen(false)
    }
    function keyboard(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', keyboard)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', keyboard)
    }
  }, [open])
  return (
    <div className="account-menu" ref={container}>
      <button
        className="account-toggle"
        aria-label={
          'Account settings for ' + (info?.profile.photo ? name : initials(name) + ' ' + name)
        }
        title="Account settings"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        ref={trigger}
      >
        <Avatar name={name} photo={info?.profile.photo} /> <span>{name}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <nav className="account-options" aria-label="Account">
          <div>
            <strong>{name}</strong>
            <small>@{username}</small>
          </div>
          {settingPages.map(([path, title]) => (
            <Link key={path} to={'/settings/' + path}>
              {title}
            </Link>
          ))}
          <button onClick={onLogout}>Sign out</button>
        </nav>
      )}
    </div>
  )
}
