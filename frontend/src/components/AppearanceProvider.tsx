import { applyPalette } from '../neutral'
import { OptionsContext, optionDefaults } from '../workspaceOptions'
import { EditorPreferencesContext, editorDefaults } from '../editorPreferences'
import { PreferenceStore } from '../preferenceStore'
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  activePalette,
  AppearanceContext,
  createAppearanceStore,
  colors,
  useDark,
} from '../appearance'

export default function AppearanceProvider({
  username,
  children,
}: {
  username: string
  children: ReactNode
}) {
  const [store] = useState(() => createAppearanceStore(username))
  const [options] = useState(() => new PreferenceStore(username, 'options', optionDefaults))
  useEffect(() => options.connect(), [options])
  const [editor] = useState(() => new PreferenceStore(username, 'editor', editorDefaults))
  useEffect(() => editor.connect(), [editor])
  const { prefs } = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const dark = useDark(prefs.mode)
  useEffect(() => store.connect(), [store])
  useLayoutEffect(() => {
    const root = document.documentElement
    Object.assign(root.dataset, {
      theme: dark ? 'dark' : 'light',
      font: prefs.font,
      size: prefs.size,
      density: prefs.density,
      contrast: String(prefs.contrast),
      motion: prefs.motion ? 'reduce' : 'normal',
    })
    const palette = activePalette(prefs)
    applyPalette(palette.id, colors(palette, dark, prefs.contrast))
  }, [prefs, dark])
  return (
    <AppearanceContext.Provider value={store}>
      <EditorPreferencesContext.Provider value={editor}>
        <OptionsContext.Provider value={options}>{children}</OptionsContext.Provider>
      </EditorPreferencesContext.Provider>
    </AppearanceContext.Provider>
  )
}
