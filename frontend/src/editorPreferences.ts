import { createContext, useContext, type CSSProperties } from 'react'
import { type PreferenceStore, usePreferenceStore } from './preferenceStore'

export const fonts = ['Inter', 'Arial', 'Georgia', 'Verdana', 'monospace'] as const
export const sizes = [14, 16, 18, 20] as const
export const lineHeights = { tight: 1.4, standard: 1.78, relaxed: 2.1 }
export const zoomLevels = Array.from({ length: 10 }, (_, i) => 70 + 10 * i)

export const paperSizes = {
  A4: { name: 'A4', css: '210mm 297mm', width: '210mm', height: '297mm', dimensions: '210 × 297 mm' },
  A5: { name: 'A5', css: '148mm 210mm', width: '148mm', height: '210mm', dimensions: '148 × 210 mm' },
  LETTER: {
    name: 'US Letter',
    css: '8.5in 11in',
    width: '8.5in',
    height: '11in',
    dimensions: '8.5 × 11 in',
  },
  LEGAL: {
    name: 'US Legal',
    css: '8.5in 14in',
    width: '8.5in',
    height: '14in',
    dimensions: '8.5 × 14 in',
  },
} as const
export type EditorPreferences = {
  pageSize: keyof typeof paperSizes
  font: (typeof fonts)[number]
  size: (typeof sizes)[number]
  spacing: keyof typeof lineHeights
  zoom: number
  outline: boolean
  focus: boolean
  spellcheck: boolean
  words: boolean
  readingTime: boolean
  cursors: boolean
  typing: boolean
  thumbnails: boolean
  startSlide: 'first' | 'current'
  gridlines: boolean
  formulas: boolean
  enter: 'down' | 'right' | 'stay'
}

export const editorDefaults: EditorPreferences = {
  pageSize: 'A4',
  font: 'Inter',
  size: 16,
  spacing: 'standard',
  zoom: 100,
  outline: true,
  focus: false,
  spellcheck: true,
  words: true,
  readingTime: true,
  cursors: true,
  typing: true,
  thumbnails: true,
  startSlide: 'current',
  gridlines: true,
  formulas: false,
  enter: 'down',
}

export const EditorPreferencesContext = createContext<PreferenceStore<EditorPreferences> | null>(null)
export function useEditorPreferences() {
  return usePreferenceStore(useContext(EditorPreferencesContext)!)
}

// Use the same physical inset for Ctrl+P and the PDF download.
export function printMarginMM(size: EditorPreferences['pageSize']) {
  return size === 'A5' ? 15 : 20
}

export function documentStyle(p: EditorPreferences) {
  return {
    '--print-margin': printMarginMM(p.pageSize) + 'mm',
    '--paper-width': paperSizes[p.pageSize].width,
    '--paper-height': paperSizes[p.pageSize].height,
    '--writing-font': p.font,
    '--writing-size': p.size + 'px',
    '--writing-spacing': lineHeights[p.spacing],
  } as CSSProperties
}
