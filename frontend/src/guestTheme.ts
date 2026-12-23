export const guestThemeKey = 'syncspace-theme'
export function guestMode(): 'dark' | 'light' | 'system' {
  try {
    const mode = localStorage.getItem(guestThemeKey)
    if (mode === 'dark' || mode === 'light') return mode
  } catch {
    /* Storage is optional. */
  }
  return 'system'
}
