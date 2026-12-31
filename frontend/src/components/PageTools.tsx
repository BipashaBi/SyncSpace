import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import {
  Columns2,
  NotebookText,
  FileText,
  Building2,
  X,
  PanelsTopLeft,
  ArrowDownToLine,
  SeparatorHorizontal,
  FilePlus2,
} from 'lucide-react'
import type { FileSession } from './useFile'
import { changeLayout, type Field, type PageLayout } from '../pageLayout'
import { $applyLayout, $location, type LayoutAction, type Location } from './layoutActions'
import { imageCache } from './imageFiles'

type Props = { doc: FileSession; layout: PageLayout }
const pages = ['Layout', 'Cover page', 'Header & footer', 'Letterhead'] as const
const icons = [Columns2, NotebookText, FileText, Building2]
const choices = [
  ['single', 'One column'],
  ['two', 'Two columns'],
  ['three', 'Three columns'],
  ['left', 'Left sidebar'],
  ['right', 'Right sidebar'],
  ['box', 'Callout box'],
] as const
const breaks = [
  ['page', 'Page break', FilePlus2],
  ['next', 'Section on next page', ArrowDownToLine],
  ['continuous', 'Continuous section', SeparatorHorizontal],
] as const

export function CoverPage({ layout: l, title }: { layout: PageLayout; title: string }) {
  return (
    <div
      className="cover-design"
      data-cover={l.cover}
      style={{ '--ink': l.accent } as CSSProperties}
    >
      <div className="cover-rule" />
      <h1>{l.coverTitle || title || 'Untitled document'}</h1>
      {l.subtitle && <p>{l.subtitle}</p>}
      {l.byline && <div className="cover-byline">{l.byline}</div>}
    </div>
  )
}

export function RunningHeader({
  doc,
  layout: l,
  cache,
}: Props & { cache: ReturnType<typeof imageCache> }) {
  const [result, setResult] = useState<{ id: string; src: string }>()
  const file = doc.attachments.find((f) => f.id === l.logo)
  useEffect(() => {
    let active = true
    if (file)
      cache.load(file).then(
        (src) => {
          if (active) setResult({ id: file.id, src })
        },
        () => {
          if (active) setResult({ id: file.id, src: '' })
        },
      )
    return () => {
      active = false
    }
  }, [cache, file])
  if (!l.header && !l.organisation && !l.contact && !l.logo) return null
  const src = result?.id === l.logo ? result.src : ''
  return (
    <div className="running-header" style={{ borderColor: l.accent }}>
      {l.logo &&
        (src ? (
          <img alt="" src={src} />
        ) : (
          <span role="status">
            {file && result?.id !== l.logo ? 'Loading logo…' : 'Logo unavailable'}
          </span>
        ))}
      {(l.organisation || l.contact) && (
        <div>
          <strong>{l.organisation}</strong>
          <small>{l.contact}</small>
        </div>
      )}
      {l.header && <span>{l.header}</span>}
    </div>
  )
}

export default function PageTools({ doc, layout }: Props) {
  const [editor] = useLexicalComposerContext()
  const dialog = useRef<HTMLDialogElement>(null)
  const pos = useRef<Location>(undefined)
  const [location, setLocation] = useState<Location>()
  const [tab, setTab] = useState(0)
  const [edits, setEdits] = useState<Partial<PageLayout>>({})
  const l = { ...layout, ...edits }
  const photos = doc.attachments.filter((f) => f.imageType)
  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState }) =>
        editorState.read(() => {
          const point = $location()
          if (point) pos.current = point
        }),
      ),
    [editor],
  )
  function open() {
    setEdits({})
    setTab(0)
    setLocation(editor.read($location) ?? pos.current)
    dialog.current?.showModal()
  }
  function apply(action?: LayoutAction) {
    if (!editor.isEditable()) return
    if (edits.logo && !photos.some((f) => f.id === edits.logo)) {
      window.alert('That logo is no longer attached. Choose another file.')
      return
    }
    dialog.current?.close()
    changeLayout(doc.provider.doc, edits)
    if (action) editor.update(() => $applyLayout(action, location))
  }
  function field(key: Field, label: string, maxLength: number) {
    return (
      <label className="page-field">
        {label}
        <input
          value={l[key]}
          maxLength={maxLength}
          onChange={(e) => setEdits({ ...edits, [key]: e.target.value })}
        />
      </label>
    )
  }
  return (
    <>
      <button
        className="tool layout-trigger"
        title="Page layout"
        aria-label="Page layout"
        aria-haspopup="dialog"
        onMouseDown={(e) => e.preventDefault()}
        onClick={open}
      >
        <PanelsTopLeft size={18} />
        <span>Layout</span>
      </button>
      <dialog ref={dialog} className="document-dialog layout-dialog" aria-label="Page layout">
        <div className="document-dialog-header">
          <PanelsTopLeft size={21} />
          <h2>Page layout</h2>
          <button
            className="tool"
            aria-label="Close page layout"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <div className="layout-tabs">
          {pages.map((name, i) => {
            const Icon = icons[i]
            return (
              <button key={name} type="button" aria-pressed={tab === i} onClick={() => setTab(i)}>
                <Icon size={16} />
                {name}
              </button>
            )
          })}
        </div>
        {tab === 0 ? (
          <div>
            {Object.keys(edits).length > 0 && (
              <button className="primary" onClick={() => apply()}>
                Apply changes
              </button>
            )}
            <h3>Columns and boxes</h3>
            <div className="layout-list">
              {choices.map(([id, label]) => (
                <button
                  key={id}
                  disabled={id === 'single' && !location?.layout}
                  aria-pressed={location?.layout === id}
                  onClick={() => apply(id)}
                >
                  <span className="layout-mini" data-layout={id} aria-hidden="true">
                    <i />
                    {id !== 'box' && id !== 'single' && <i />}
                    {id === 'three' && <i />}
                  </span>
                  {label}
                </button>
              ))}
            </div>
            <p>
              {location?.layout
                ? 'Choose one column to keep the contents and remove this layout.'
                : location?.selected
                  ? 'Selected paragraphs will move into the new layout.'
                  : 'Click in each column to write independently. Select paragraphs first to move them into a layout.'}
            </p>
            <h3>Page and section breaks</h3>
            <div className="layout-breaks">
              {breaks.map(([id, name, Icon]) => (
                <button key={id} onClick={() => apply(id)}>
                  <Icon size={18} />
                  {name}
                </button>
              ))}
            </div>
            <p>Start a new page or keep the next section on this page with a divider.</p>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              apply()
            }}
          >
            {tab === 1 && (
              <>
                <h3>Cover style</h3>
                <div className="cover-styles">
                  {[
                    ['', 'No cover'],
                    ['band', 'Accent'],
                    ['classic', 'Classic'],
                  ].map(([key, name]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={l.cover === key}
                      onClick={() => setEdits({ ...edits, cover: key })}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                {l.cover && (
                  <div className="cover-options">
                    <div>
                      {field('coverTitle', 'Cover title', 120)}
                      {field('subtitle', 'Subtitle', 180)}
                      {field('byline', 'Author or date', 100)}
                    </div>
                    <div className="cover-preview" aria-hidden="true">
                      <CoverPage layout={l} title={doc.heading} />
                    </div>
                  </div>
                )}
                <p>
                  Leave the cover title blank to use the document heading. The cover has no header,
                  footer or page number.
                </p>
              </>
            )}
            {tab === 2 && (
              <>
                <h3>Repeating text</h3>
                {field('header', 'Header', 90)}
                {field('footer', 'Footer', 90)}
                <label className="page-check">
                  <input
                    type="checkbox"
                    checked={!!l.numbers}
                    onChange={(e) => setEdits({ ...edits, numbers: e.target.checked ? 'yes' : '' })}
                  />
                  Show page numbers
                </label>
                <p>
                  These appear on each body page in PDF and Ctrl+P. The editor shows one continuous
                  sheet.
                </p>
              </>
            )}
            {tab === 3 && (
              <>
                <h3>Letterhead</h3>
                {field('organisation', 'Organisation or name', 60)}
                {field('contact', 'Contact details', 96)}
                <label className="page-field">
                  Logo
                  <select
                    aria-label="Logo"
                    value={l.logo}
                    onChange={(e) => setEdits({ ...edits, logo: e.target.value })}
                  >
                    <option value="">No logo</option>
                    {photos.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  Use the paperclip to upload a PNG or JPEG logo. The letterhead repeats above the
                  body on each printed page.
                </p>
                <button
                  type="button"
                  className="remove-letterhead"
                  onClick={() => setEdits({ ...edits, logo: '', contact: '', organisation: '' })}
                >
                  Clear letterhead
                </button>
              </>
            )}
            <label className="layout-accent">
              <input
                type="color"
                value={l.accent}
                onChange={(e) => setEdits({ ...edits, accent: e.target.value })}
              />
              Document accent
            </label>
            <div className="layout-actions">
              <button type="button" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <button className="primary" type="submit">
                Apply changes
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  )
}
