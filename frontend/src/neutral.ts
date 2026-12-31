// Shared by the lightweight sign-in page and the signed-in theme picker.
export const neutral = {
  id: 'neutral',
  name: 'Neutral',
  accent: '#2563eb',
  light: '#f3f4f6',
  dark: '#121212',
}
export function neutralColors(dark: boolean) {
  const accent = dark ? '#60a5fa' : neutral.accent
  const muted = dark ? '#9ca3af' : '#4b5563'
  return {
    '--base': dark ? neutral.dark : neutral.light,
    '--panel': dark ? '#1e1e1e' : '#ffffff',
    '--text': dark ? '#e5e7eb' : '#1f2937',
    '--muted': muted,
    '--placeholder': muted,
    '--line': dark ? '#2e2e2e' : '#e5e7eb',
    '--sky': accent,
    '--brand': accent,
    '--caret': accent,
    '--on-sky': dark ? '#111827' : '#ffffff',
    '--sky-hover': dark ? '#93c5fd' : '#1d4ed8',
    '--subtle': dark ? '#252525' : '#f9fafb',
    '--tint': dark ? '#1e3048' : '#eff4ff',
    '--hover': dark ? '#282828' : '#f3f4f6',
    '--alert': dark ? '#fda4af' : '#b91c1c',
  }
}

export function applyPalette(id: string, tokens: ReturnType<typeof neutralColors>) {
  const root = document.documentElement
  root.dataset.palette = id
  for (const [key, value] of Object.entries(tokens)) root.style.setProperty(key, value)
}
