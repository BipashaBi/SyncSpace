import type * as Y from 'yjs'
export const defaults = {
  cover: '',
  coverTitle: '',
  subtitle: '',
  byline: '',
  header: '',
  footer: '',
  numbers: '',
  organisation: '',
  contact: '',
  logo: '',
  accent: '#2563eb',
}
export type PageLayout = typeof defaults
export type Field = keyof PageLayout
export function pageLayout(doc: Y.Doc): PageLayout {
  return { ...defaults, ...doc.getMap<string>('pageLayout').toJSON() }
}
export function changeLayout(doc: Y.Doc, values: Partial<PageLayout>) {
  const map = doc.getMap<string>('pageLayout')
  doc.transact(() => {
    for (const [key, raw] of Object.entries(values)) {
      const val = raw.trim()
      if (!val) map.delete(key)
      else if (val !== map.get(key)) map.set(key, val)
    }
  })
}
