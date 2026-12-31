import { neutral, neutralColors } from './neutral.ts'
import { guestMode, guestThemeKey } from './guestTheme.ts'
import { PreferenceStore, usePreferenceStore } from './preferenceStore.ts'
import { createContext, useContext, useSyncExternalStore } from 'react'

export type Palette = {
  id: string
  name: string
  accent: string
  light: string
  dark: string
}
export const presets: Palette[] = [
  neutral,
  { id: 'sky', name: 'Sky Blue', accent: '#49c4fc', light: '#eff8fe', dark: '#091725' },
  { id: 'ocean', name: 'Ocean', accent: '#427bfa', light: '#eef3ff', dark: '#0c1530' },
  { id: 'mint', name: 'Mint', accent: '#2dcfb0', light: '#e9faf6', dark: '#08221f' },
  { id: 'forest', name: 'Forest', accent: '#68b263', light: '#f1f8ed', dark: '#122012' },
  { id: 'peach', name: 'Peach', accent: '#ff9057', light: '#fff4ec', dark: '#281912' },
  { id: 'rose', name: 'Rose', accent: '#f37696', light: '#fff2f6', dark: '#29141e' },
  { id: 'honey', name: 'Honey', accent: '#f6ba28', light: '#fffaea', dark: '#261e0d' },
  { id: 'graphite', name: 'Graphite', accent: '#8593a5', light: '#f3f4f7', dark: '#171a20' },
]

export type Appearance = {
  mode: 'system' | 'dark' | 'light'
  theme: string
  font: 'inter' | 'system' | 'serif' | 'mono'
  size: 'small' | 'standard' | 'large'
  density: 'compact' | 'comfortable'
  contrast: boolean
  motion: boolean
  custom: Palette[]
}
export const defaults: Appearance = {
  mode: 'system',
  theme: neutral.id,
  font: 'inter',
  size: 'standard',
  density: 'comfortable',
  contrast: false,
  motion: false,
  custom: [],
}
export function activePalette(p: Appearance) {
  return [...presets, ...p.custom].find((c) => c.id === p.theme) ?? presets[0]
}

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
}
function mix(a: string, b: string, t: number) {
  const end = rgb(b)
  return (
    '#' +
    rgb(a)
      .map((n, i) =>
        Math.round(n + (end[i] - n) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => {
    const n = v / 255
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function colors(p: Palette, dark: boolean, high: boolean) {
  const fixed = p.id === neutral.id ? neutralColors(dark) : undefined
  if (fixed && !high) return fixed
  // High contrast adapts the active blue with the same rules as any other accent.
  const seed = fixed?.['--sky'] ?? p.accent
  const white = '#ffffff',
    black = '#000000'
  const ink = dark ? white : black
  const backdrop = dark ? black : white
  // Keep the two modes readable even when the chosen background is mid-tone.
  const raw = dark ? p.dark : p.light
  let base = raw
  for (let i = 1; i <= 20 && (dark ? luminance(base) > 0.05 : luminance(base) < 0.74); i++)
    base = mix(raw, backdrop, i / 20)
  const panel =
    fixed?.['--panel'] ?? (dark ? mix(base, mix(seed, white, 0.35), high ? 0.035 : 0.09) : white)
  const tint = mix(panel, seed, dark ? (high ? 0.09 : 0.18) : 0.21)
  const subtle = mix(panel, dark ? white : base, dark ? 0.04 : 0.76)
  const hover = mix(panel, seed, high ? 0.06 : 0.11)
  const surfaces = [base, panel, tint, subtle, hover].map(luminance)
  const limit = dark ? Math.max(...surfaces) : Math.min(...surfaces)
  function readable(color: string, ratio = high ? 7 : 4.5) {
    for (let i = 0; i < 20; i++) {
      const value = mix(color, ink, i / 20)
      const l = luminance(value)
      if ((dark ? (l + 0.05) / (limit + 0.05) : (limit + 0.05) / (l + 0.05)) >= ratio) return value
    }
    return ink
  }
  const onAccent = luminance(seed) > 0.179 ? black : white
  const accent = high ? readable(seed) : seed
  const foreground = high ? backdrop : onAccent
  return {
    '--base': base,
    '--panel': panel,
    '--subtle': subtle,
    '--tint': tint,
    '--hover': hover,
    '--text': high ? ink : readable(mix(ink, mix(seed, '#889db0', 0.35), dark ? 0.17 : 0.23), 7),
    '--muted': readable(mix(ink, mix(seed, '#8998aa', 0.75), 0.74)),
    '--brand': readable(dark ? mix(seed, white, 0.23) : seed),
    '--line': high
      ? readable(mix(panel, ink, 0.15), 3)
      : mix(panel, mix(ink, seed, 0.4), dark ? 0.24 : 0.16),
    '--placeholder': readable(mix(panel, ink, 0.42)),
    '--alert': readable(dark ? '#ff96a5' : '#af2543'),
    '--sky': accent,
    '--caret': !fixed && (dark || seed.toLowerCase() === white) ? black : accent,
    '--sky-hover': mix(accent, foreground === black ? white : black, 0.19),
    '--on-sky': foreground,
  }
}

export function createAppearanceStore(username: string) {
  return new PreferenceStore<Appearance>(
    username,
    'appearance',
    username ? defaults : { ...defaults, mode: guestMode() },
    (prefs) => localStorage.setItem(guestThemeKey, prefs.mode),
  )
}
export const AppearanceContext = createContext<PreferenceStore<Appearance> | null>(null)
export function useAppearance() {
  return usePreferenceStore(useContext(AppearanceContext)!)
}

const system = window.matchMedia('(prefers-color-scheme: dark)')
function subscribeMode(notify: () => void) {
  system.addEventListener('change', notify)
  return () => system.removeEventListener('change', notify)
}
export function useDark(mode: Appearance['mode']) {
  const dark = useSyncExternalStore(subscribeMode, () => system.matches)
  return mode === 'system' ? dark : mode === 'dark'
}
