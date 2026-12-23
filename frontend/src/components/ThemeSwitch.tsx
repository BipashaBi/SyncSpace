import { Moon, Sun } from 'lucide-react'
import { useAppearance, useDark } from '../appearance'

export default function ThemeSwitch() {
  const { prefs, change, status } = useAppearance()
  const dark = useDark(prefs.mode)
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode'
  const disabled = ['loading', 'unavailable', 'conflict'].includes(status)
  return (
    <button
      className="theme-switch"
      title={disabled ? 'Appearance settings pending' : label}
      aria-label={label}
      disabled={disabled}
      onClick={() => change({ mode: dark ? 'light' : 'dark' })}
    >
      {dark ? <Sun size={19} /> : <Moon size={18} />}
    </button>
  )
}
