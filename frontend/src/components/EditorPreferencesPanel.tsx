import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SlidersHorizontal, X } from 'lucide-react'
import type { Kind } from '../documents'
import {
  documentStyle,
  paperSizes,
  editorDefaults,
  fonts,
  sizes,
  useEditorPreferences,
  zoomLevels,
  type EditorPreferences,
} from '../editorPreferences'

const sections = [
  ['document', 'Documents'],
  ['presentation', 'Presentations'],
  ['spreadsheet', 'Spreadsheets'],
] as const
type Flag = {
  [K in keyof EditorPreferences]: EditorPreferences[K] extends boolean ? K : never
}[keyof EditorPreferences]

function DocumentSample({ prefs: p }: { prefs: EditorPreferences }) {
  return (
    <div aria-hidden="true" className="writing-sample" style={documentStyle(p)}>
      <div className="sample-paper" style={{ zoom: p.zoom / 100 }}>
        {p.outline && !p.focus && (
          <div className="sample-outline">
            <i />
            <i />
            <i />
            <i />
          </div>
        )}
        <div className="sample-text">
          <strong>Field notes</strong>
          <div>
            The garden is quiet after the rain.
            <span>
              <br />
              New leaves catch the morning light.
            </span>
          </div>
        </div>
      </div>
      <small>
        {paperSizes[p.pageSize].name} · {p.zoom}%
      </small>
    </div>
  )
}

function SlideSample({ prefs: p }: { prefs: EditorPreferences }) {
  const first = p.startSlide === 'first'
  return (
    <div className="slides-sample" aria-hidden="true">
      {p.thumbnails && (
        <div>
          <i />
          <i />
          <i />
        </div>
      )}
      <section>
        <small>{first ? '01' : '02'} / 03</small>
        <strong>{first ? 'The campus garden' : 'Seasonal changes'}</strong>
        <span>FIELD NOTES</span>
      </section>
    </div>
  )
}

function GridSample({ prefs: p }: { prefs: EditorPreferences }) {
  return (
    <div className="sheet-sample" aria-hidden="true">
      <table data-gridlines={p.gridlines}>
        <thead>
          <tr>
            <th />
            <th>A</th>
            <th>B</th>
            <th>C</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>1</th>
            <td>Seeds</td>
            <td>Plants</td>
            <td>Total</td>
          </tr>
          <tr>
            <th>2</th>
            <td className="selected-cell">12</td>
            <td>8</td>
            <td>{p.formulas ? '=A2+B2' : '20'}</td>
          </tr>
          <tr>
            <th>3</th>
            <td>15</td>
            <td>6</td>
            <td>{p.formulas ? '=A3+B3' : '21'}</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

export default function EditorPreferencesPanel({ initial = 'document' }: { initial?: Kind }) {
  const [kind, setKind] = useState<Kind>(initial)
  const { prefs: p, change, status, retry } = useEditorPreferences()
  const [confirming, setConfirming] = useState(false)
  if (status === 'loading')
    return (
      <div className="settings-card" role="status">
        Loading editor preferences…
      </div>
    )
  if (status === 'conflict' || status === 'unavailable')
    return (
      <div className="settings-card" role="alert">
        {status === 'conflict'
          ? 'Your preferences changed in another session. Reload to use the latest version.'
          : 'Could not load editor preferences.'}
        <button className="secondary" onClick={retry}>
          {status === 'conflict' ? 'Reload settings' : 'Try again'}
        </button>
      </div>
    )

  function toggle(key: Flag, label: string, description?: string) {
    return (
      <div className="appearance-row switch-row">
        <div>
          <strong>{label}</strong>
          {description && <p>{description}</p>}
        </div>
        <button
          role="switch"
          className="pref-switch"
          aria-label={label}
          aria-checked={p[key]}
          onClick={() => change({ [key]: !p[key] })}
        />
      </div>
    )
  }
  const spelling = toggle(
    'spellcheck',
    'Spell check',
    'Use browser spell check in documents and presentations.',
  )
  return (
    <>
      <div className="sync-note" role="status">
        {status === 'failed' ? (
          <>
            Changes haven’t saved. <button onClick={retry}>Retry</button>
          </>
        ) : status === 'saving' ? (
          'Saving…'
        ) : (
          'Saved to account'
        )}
      </div>
      <div className="editor-tabs" role="group" aria-label="File type">
        {sections.map(([value, name]) => (
          <button
            key={value}
            aria-pressed={kind === value}
            onClick={() => {
              setKind(value)
              setConfirming(false)
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {kind === 'document' ? (
        <>
          <div className="settings-card appearance-card editor-card">
            <h3>Document view</h3>
            <p>These defaults apply to text without an explicit font or size.</p>
            <DocumentSample prefs={p} />
            <div className="view-controls">
              <div>
                <label htmlFor="view-font">Default font</label>
                <select
                  id="view-font"
                  value={p.font}
                  onChange={(e) => change({ font: e.target.value as EditorPreferences['font'] })}
                >
                  {fonts.map((font) => (
                    <option value={font} key={font}>
                      {font === 'monospace' ? 'Monospace' : font}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="view-size">Font size</label>
                <select
                  id="view-size"
                  value={p.size}
                  onChange={(e) =>
                    change({ size: Number(e.target.value) as EditorPreferences['size'] })
                  }
                >
                  {sizes.map((size) => (
                    <option key={size} value={size}>
                      {size} px
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="view-spacing">Line spacing</label>
                <select
                  id="view-spacing"
                  value={p.spacing}
                  onChange={(e) =>
                    change({ spacing: e.target.value as EditorPreferences['spacing'] })
                  }
                >
                  <option value="tight">Tight</option>
                  <option value="standard">Standard</option>
                  <option value="relaxed">Relaxed</option>
                </select>
              </div>
              <div>
                <label htmlFor="view-zoom">Default zoom</label>
                <select
                  id="view-zoom"
                  value={p.zoom}
                  onChange={(e) => change({ zoom: Number(e.target.value) })}
                >
                  {zoomLevels.map((level) => (
                    <option key={level} value={level}>
                      {level}%
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="appearance-row">
              <div>
                <label htmlFor="page-size">Page size</label>
                <p>Sets your page width, print layout and PDF paper size.</p>
              </div>
              <select
                id="page-size"
                value={p.pageSize}
                onChange={(e) =>
                  change({ pageSize: e.target.value as EditorPreferences['pageSize'] })
                }
              >
                {Object.entries(paperSizes).map(([id, paper]) => (
                  <option key={id} value={id}>
                    {paper.name} · {paper.dimensions}
                  </option>
                ))}
              </select>
            </div>
            {toggle('outline', 'Show document outline', 'Open the headings panel on wider screens.')}
            {toggle(
              'focus',
              'Open in focus mode',
              'Hide the toolbar, outline and footer. Press Esc to bring them back.',
            )}
          </div>
          <div className="settings-card appearance-card editor-card">
            <h3>Writing tools</h3>
            {spelling}
            {toggle('words', 'Word count', 'Show the number of words in the document footer.')}
            {toggle(
              'readingTime',
              'Reading time',
              'Estimate minutes at 220 words per minute on wider screens.',
            )}
          </div>
          <div className="settings-card appearance-card editor-card">
            <h3>Collaboration</h3>
            <p>These controls only affect what you see.</p>
            {toggle(
              'cursors',
              'Collaborator cursors',
              'Show names and cursor positions while others edit.',
            )}
            {toggle('typing', 'Typing indicator', 'Show who is typing in the document footer.')}
          </div>
        </>
      ) : kind === 'presentation' ? (
        <div className="settings-card appearance-card editor-card">
          <h3>Presentation view</h3>
          <p>Preview a deck with the second slide selected.</p>
          <SlideSample prefs={p} />
          <div className="appearance-row">
            <label htmlFor="slide-start">Start presenting from</label>
            <select
              id="slide-start"
              value={p.startSlide}
              onChange={(e) =>
                change({ startSlide: e.target.value as EditorPreferences['startSlide'] })
              }
            >
              <option value="current">Current slide</option>
              <option value="first">First slide</option>
            </select>
          </div>
          {toggle('thumbnails', 'Slide thumbnails', 'Show the slide list while editing.')}
          {spelling}
        </div>
      ) : (
        <div className="settings-card appearance-card editor-card">
          <h3>Spreadsheet view</h3>
          <p>Choose how cells look and where the selection moves after an edit.</p>
          <GridSample prefs={p} />
          <div className="appearance-row">
            <div>
              <label htmlFor="enter-key">After pressing Enter</label>
              <p>Shift + Enter moves in reverse.</p>
            </div>
            <select
              id="enter-key"
              value={p.enter}
              onChange={(e) => change({ enter: e.target.value as EditorPreferences['enter'] })}
            >
              <option value="down">Move down</option>
              <option value="right">Move right</option>
              <option value="stay">Stay in the same cell</option>
            </select>
          </div>
          {toggle('gridlines', 'Gridlines', 'Show borders between cells.')}
          {toggle('formulas', 'Show formulas', 'Display formulas in place of calculated results.')}
        </div>
      )}
      <div className="settings-card appearance-card editor-card">
        <div className="appearance-row">
          <div>
            <strong>Restore defaults</strong>
            <p>Reset preferences for all three editors. Your files and appearance stay the same.</p>
          </div>
          {confirming ? (
            <div className="reset-buttons">
              <button className="text-action" onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button
                className="secondary danger"
                onClick={() => {
                  change(editorDefaults)
                  setConfirming(false)
                }}
              >
                Reset all editors
              </button>
            </div>
          ) : (
            <button className="secondary" onClick={() => setConfirming(true)}>
              Reset preferences
            </button>
          )}
        </div>
      </div>
    </>
  )
}

export function EditorPreferencesButton({ kind }: { kind: Kind }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="editor-prefs-button"
        title="Editor Preferences"
        aria-label="Editor Preferences"
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
      >
        <SlidersHorizontal size={16} />
        <span>Editor Preferences</span>
      </button>
      {createPortal(
        <dialog
          className="editor-prefs-dialog"
          aria-labelledby="editor-prefs-title"
          ref={dialog}
          onClose={() => setOpen(false)}
        >
          <div className="prefs-dialog-header">
            <h2 id="editor-prefs-title">Editor Preferences</h2>
            <button
              className="tool"
              aria-label="Close preferences"
              onClick={() => dialog.current?.close()}
            >
              <X size={18} />
            </button>
          </div>
          {open && (
            <div className="settings-layout">
              <section className="settings-content">
                <EditorPreferencesPanel initial={kind} />
              </section>
            </div>
          )}
        </dialog>,
        document.body,
      )}
    </>
  )
}
