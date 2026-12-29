import Comments from './Comments'
import { EditorPreferencesButton } from './EditorPreferencesPanel'
import { useEditorPreferences } from '../editorPreferences'
import { Fragment, useEffect, useState, useRef, type CSSProperties } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bold,
  CopyPlus,
  PaintBucket,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import * as Y from 'yjs'
import { useFile, type FileSession } from './useFile'
import { address, calculate, columns, rows, colors, type Palette } from '../grid'
import EditorNavbar from './EditorNavbar'

export default function Office({
  roomId,
  kind,
}: {
  roomId: string
  kind: 'presentation' | 'spreadsheet'
}) {
  const doc = useFile(roomId, kind)
  const { prefs } = useEditorPreferences()
  const { provider } = doc
  useEffect(() => {
    provider.connect()
    return () => provider.disconnect()
  }, [provider])
  if (doc.status === 'unavailable')
    return (
      <main className="auth-page">
        <section className="auth-card">
          <h1>File unavailable</h1>
          <p role="alert">{doc.reason}</p>
          <a href="/">Back to workspace</a>
        </section>
      </main>
    )
  return (
    <div className="workspace office">
      <EditorNavbar doc={doc} />
      {doc.reason && (
        <div role="alert" className="notice">
          {doc.reason}
          {doc.status === 'failed' && (
            <button
              onClick={() => {
                if (confirm('Discard local changes to this file and reload?'))
                  void provider.discard()
              }}
            >
              Reset local edits
            </button>
          )}
        </div>
      )}
      {doc.status === 'offline' && (
        <div className="offline-note">Offline · Waiting to reconnect</div>
      )}
      {doc.status === 'loading' ? (
        <main className="loading-file">Opening {kind}…</main>
      ) : (
        <>
          <div className="file-heading" role="region" aria-label="File details">
            <h1 className="visually-hidden">{doc.title || 'Untitled ' + kind}</h1>
            <input
              id="doc-title"
              aria-label="File title"
              title="File title"
              spellCheck={prefs.spellcheck}
              data-empty={!doc.title}
              value={doc.title}
              readOnly={!doc.editable}
              maxLength={256}
              onChange={(e) => doc.rename(e.target.value)}
            />
            {!doc.editable && <span className="readonly">View only</span>}
          </div>
          {kind === 'presentation' ? <Slides file={doc} /> : <Grid file={doc} />}
        </>
      )}
      <footer>
        <span className={'connection' + (doc.online ? ' live' : '')}>
          {doc.preview
            ? 'Shared view · Reload for updates'
            : doc.online
              ? 'Connected'
              : 'Connecting…'}
        </span>
        {kind === 'presentation' ? 'Presentation' : 'Sheet 1 · A1–Z100'}
        {!doc.preview && !doc.provider.editToken && <Comments doc={doc} />}
        {!doc.preview && <EditorPreferencesButton kind={doc.kind} />}
      </footer>
    </div>
  )
}

type Slide = Y.Map<Y.Text | Palette>
function Slides({ file }: { file: FileSession }) {
  const { prefs } = useEditorPreferences()
  const { editable, provider } = file
  const slides = provider.doc.getArray<Slide>('slides')
  const list = slides.toArray()
  const [selected, setSelected] = useState<Slide | null>(null)
  const [show, setShow] = useState(false)
  const index = Math.max(0, selected ? list.indexOf(selected) : 0)
  const current = list[index]
  const heading = current?.get('heading') as Y.Text
  const body = current?.get('body') as Y.Text
  const theme = current?.get('theme') as Palette
  const slideStyle = (color: Palette) => {
    const [background, ink, accent] = colors[color]
    return {
      backgroundColor: '#' + background,
      color: '#' + ink,
      '--accent': '#' + accent,
    } as CSSProperties
  }
  useEffect(() => {
    if (!show) return
    function keys(e: KeyboardEvent) {
      if (e.key === 'Escape') setShow(false)
      if (['ArrowRight', ' ', 'Enter'].includes(e.key)) {
        e.preventDefault()
        if (index + 1 < list.length) setSelected(list[index + 1])
      }
      if (e.key === 'ArrowLeft' && index > 0) setSelected(list[index - 1])
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [show, index, list])
  if (!current) return <p>Opening slides…</p>
  function add(duplicate: boolean) {
    if (!editable || slides.length >= 100) return
    const item = new Y.Map<Y.Text | Palette>()
    item.set('theme', theme)
    item.set('heading', new Y.Text(duplicate ? heading.toString() : ''))
    item.set('body', new Y.Text(duplicate ? body.toString() : ''))
    slides.insert(index + 1, [item])
    setSelected(item)
  }
  const readOnly = !editable || show
  return (
    <>
      <div className="toolbar slide-tools" role="region" aria-label="Presentation tools">
        {editable && (
          <div className="tools">
            <button className="add" disabled={list.length >= 100} onClick={() => add(false)}>
              <Plus /> Add slide
            </button>
            <button
              title="Duplicate slide"
              aria-label="Duplicate slide"
              disabled={list.length >= 100}
              onClick={() => add(true)}
            >
              <CopyPlus />
            </button>
            <button
              title="Delete slide"
              aria-label="Delete slide"
              disabled={list.length < 2}
              onClick={() => {
                if (!confirm('Delete this slide?')) return
                setSelected(list[index + 1] || list[index - 1])
                slides.delete(index)
              }}
            >
              <Trash2 />
            </button>
            <hr />
            {(Object.keys(colors) as Palette[]).map((color) => (
              <button
                className="swatch"
                title={color}
                key={color}
                aria-label={color + ' theme'}
                aria-pressed={color === theme}
                onClick={() => current.set('theme', color)}
              >
                <span style={{ background: '#' + colors[color][2] }} />
              </button>
            ))}
          </div>
        )}
        <button
          className="primary"
          onClick={() => {
            if (prefs.startSlide === 'first') setSelected(list[0])
            setShow(true)
          }}
        >
          <Play size={16} />
          Present
        </button>
      </div>
      <main className={'deck' + (show ? ' presenting' : '')}>
        {prefs.thumbnails && (
          <nav aria-label="Slides">
            {list.map((item, i) => (
              <button
                key={i}
                aria-label={
                  'Slide ' + (i + 1) + ' ' + (item.get('heading')?.toString() || 'Untitled slide')
                }
                aria-pressed={item === current}
                onClick={() => setSelected(item)}
              >
                {i + 1}{' '}
                <span style={slideStyle(item.get('theme') as Palette)}>
                  {item.get('heading')?.toString() || 'Untitled slide'}
                </span>
              </button>
            ))}
          </nav>
        )}
        <div className="stage">
          {show && (
            <button
              className="exit-show"
              aria-label="End presentation"
              onClick={() => setShow(false)}
            >
              <X size={21} /> End show
            </button>
          )}
          <section className="slide" data-palette={theme} style={slideStyle(theme)}>
            <div className="slide-decoration" aria-hidden="true" />
            {readOnly ? (
              <>
                <h1>{heading.toString() || 'Untitled slide'}</h1>
                <p>{body.toString()}</p>
              </>
            ) : (
              <>
                <textarea
                  aria-label="Slide title"
                  title="Slide title"
                  spellCheck={prefs.spellcheck}
                  rows={2}
                  maxLength={160}
                  data-empty={!heading.length}
                  value={heading.toString()}
                  onChange={(e) => provider.editText(heading, e.target.value)}
                />
                <textarea
                  aria-label="Slide body"
                  title="Slide body"
                  spellCheck={prefs.spellcheck}
                  data-empty={!body.length}
                  rows={7}
                  maxLength={2000}
                  value={body.toString()}
                  onChange={(e) => provider.editText(body, e.target.value)}
                />
              </>
            )}
          </section>
          <div className="slide-nav">
            <button
              aria-label="Previous slide"
              disabled={!index}
              onClick={() => setSelected(list[index - 1])}
            >
              <ArrowLeft size={18} />
            </button>
            {index + 1} / {list.length}
            <button
              aria-label="Next slide"
              disabled={index + 1 === list.length}
              onClick={() => setSelected(list[index + 1])}
            >
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </main>
    </>
  )
}

// Keep a buffer around the viewport and keep the active row mounted so
// scrolling does not lose input focus or an in-progress edit. The header
// uses the same height as the data rows, including in compact mode.
function useVisibleRows(active: number) {
  const scroll = useRef<HTMLElement>(null)
  const [range, setRange] = useState({ first: 0, end: 28, height: 32 })
  useEffect(() => {
    const view = scroll.current!
    const header = view.querySelector('thead')!
    function measure() {
      const height = header.offsetHeight
      if (!height) return
      const first = Math.max(0, Math.floor(view.scrollTop / height) - 5)
      const end = Math.min(
        rows.length,
        Math.ceil((view.scrollTop + view.clientHeight) / height) + 5,
      )
      setRange((old) =>
        old.first === first && old.end === end && old.height === height
          ? old
          : { first, end, height },
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    observer.observe(header)
    view.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      view.removeEventListener('scroll', measure)
    }
  }, [])
  const visible = rows.filter(
    (_, index) => index === active || (index >= range.first && index < range.end),
  )
  return { scroll, visible, height: range.height }
}

function Grid({ file }: { file: FileSession }) {
  const { prefs } = useEditorPreferences()
  const { provider, editable } = file
  const cells = provider.doc.getMap<string>('cells')
  const styles = provider.doc.getMap<string>('styles')
  const [position, setPosition] = useState([0, 0])
  const [col, row] = position
  const { scroll, visible, height } = useVisibleRows(row)
  const key = address(col, row)
  const raw = cells.get(key) || ''
  const [editing, setEditing] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const get = calculate(new Map(cells.entries()))
  const style = styles.get(key)
  const bold = style === 'bold' || style === 'both'
  const fill = style === 'fill' || style === 'both'
  function spacer(count: number) {
    if (!count) return null
    return (
      <tr aria-hidden="true">
        <td
          colSpan={columns.length + 1}
          style={{ height: count * height, border: 0, padding: 0 }}
        />
      </tr>
    )
  }
  function toggle(b: boolean, f: boolean) {
    if (!editable) return
    if (!b && !f) styles.delete(key)
    else styles.set(key, b && f ? 'both' : b ? 'bold' : 'fill')
  }
  function write(k: string, text: string) {
    if (!editable) return
    if (text) cells.set(k, text)
    else cells.delete(k)
  }
  function enter(reverse: boolean) {
    const delta = reverse ? -1 : 1
    if (prefs.enter === 'stay') {
      go(col, row)
      return
    }
    if (prefs.enter === 'right') go(col + delta, row)
    else go(col, row + delta)
  }
  function go(x: number, y: number) {
    if (x < 0 || x > 25 || y < 0 || y > 99) return
    setPosition([x, y])
    setEditing(true)
    requestAnimationFrame(() => {
      ref.current?.focus()
      ref.current?.select()
    })
  }
  return (
    <>
      <div className="toolbar sheet-tools" role="region" aria-label="Spreadsheet tools">
        <div className="tools">
          <button
            title="Bold"
            aria-label="Bold"
            disabled={!editable}
            aria-pressed={bold}
            onClick={() => toggle(!bold, fill)}
          >
            <Bold />
          </button>
          <button
            title="Fill"
            aria-label="Fill"
            disabled={!editable}
            aria-pressed={fill}
            onClick={() => toggle(bold, !fill)}
          >
            <PaintBucket />
          </button>
          <hr />
          <strong>{key}</strong>
          <em>fx</em>
        </div>
        <input
          aria-label="Formula bar"
          maxLength={2048}
          readOnly={!editable}
          value={raw}
          onChange={(e) => write(key, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              enter(e.shiftKey)
            }
          }}
        />
      </div>
      <main ref={scroll} className="grid-scroll" data-gridlines={prefs.gridlines}>
        <table aria-label="Spreadsheet" aria-rowcount={rows.length + 1}>
          <thead>
            <tr aria-rowindex={1}>
              <th scope="col">
                <span className="visually-hidden">Row</span>
              </th>
              {columns.map((c, i) => (
                <th scope="col" className={i === col ? 'here' : ''} key={c}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((n, index) => (
              <Fragment key={n}>
                {spacer(n - (visible[index - 1] ?? 0) - 1)}
                <tr aria-rowindex={n + 1}>
                  <th scope="row" className={row === n - 1 ? 'here' : ''}>
                    {n}
                  </th>
                  {columns.map((c, x) => {
                    const addr = c + n
                    const active = key === addr
                    const formula = cells.get(addr)
                    const value = prefs.formulas && formula?.startsWith('=') ? formula : get(addr)
                    return (
                      <td
                        key={c}
                        data-cell={addr}
                        className={
                          (active ? 'active ' : '') +
                          (styles.get(addr) || '') +
                          (typeof value === 'number' ? ' numeric' : '')
                        }
                        onClick={() => {
                          if (!active) go(x, n - 1)
                        }}
                      >
                        {active ? (
                          <input
                            ref={ref}
                            aria-label={'Cell ' + key}
                            value={editing && editable ? raw : value}
                            readOnly={!editable}
                            maxLength={2048}
                            onFocus={() => setEditing(true)}
                            onBlur={() => setEditing(false)}
                            onChange={(e) => write(key, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault()
                                enter(e.shiftKey)
                                return
                              }
                              const delta: Record<string, number[]> = {
                                Tab: [e.shiftKey ? -1 : 1, 0],
                                ArrowDown: [0, 1],
                                ArrowUp: [0, -1],
                                ArrowLeft: [-1, 0],
                                ArrowRight: [1, 0],
                              }
                              if (e.key === 'Escape') {
                                e.currentTarget.blur()
                                return
                              }
                              if (!delta[e.key] || e.nativeEvent.isComposing) return
                              if (e.key === 'ArrowLeft' && e.currentTarget.selectionStart !== 0)
                                return
                              if (
                                e.key === 'ArrowRight' &&
                                e.currentTarget.selectionEnd !== e.currentTarget.value.length
                              )
                                return
                              const [dx, dy] = delta[e.key]
                              if (e.key === 'Tab' && (col + dx > 25 || col + dx < 0)) return
                              e.preventDefault()
                              go(col + dx, row + dy)
                            }}
                            onPaste={(e) => {
                              if (!editable) return
                              const text = e.clipboardData.getData('text/plain')
                              if (!/[\n\t]/.test(text)) return
                              e.preventDefault()
                              const lines = text
                                .replace(/\r/g, '')
                                .replace(/\n$/, '')
                                .split('\n')
                                .map((line) => line.split('\t'))
                              if (
                                lines.length + row > 100 ||
                                lines.some(
                                  (line) =>
                                    line.length + col > 26 || line.some((v) => v.length > 2048),
                                ) ||
                                text.length > 100000
                              ) {
                                window.alert('Paste a smaller range that fits within A1–Z100.')
                                return
                              }
                              provider.doc.transact(() =>
                                lines.forEach((line, i) =>
                                  line.forEach((v, j) => write(address(col + j, row + i), v)),
                                ),
                              )
                            }}
                          />
                        ) : (
                          value
                        )}
                      </td>
                    )
                  })}
                </tr>
              </Fragment>
            ))}
            {spacer(rows.length - visible[visible.length - 1])}
          </tbody>
        </table>
      </main>
    </>
  )
}
