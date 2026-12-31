import { useWorkspaceOptions } from '../workspaceOptions'
import Comments from './Comments'
import { EditorPreferencesButton } from './EditorPreferencesPanel'
import { documentStyle, paperSizes, useEditorPreferences } from '../editorPreferences'
import type { Doc } from 'yjs'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { LexicalCollaboration } from '@lexical/react/LexicalCollaborationContext'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { CollaborationPlugin } from '@lexical/react/LexicalCollaborationPlugin'
import { TablePlugin } from '@lexical/react/LexicalTablePlugin'
import { TableNode, TableRowNode, TableCellNode } from '@lexical/table'
import { GridNode, PaneNode, BreakNode } from './LayoutNodes'
import PageTools, { CoverPage, RunningHeader } from './PageTools'
import { pageLayout } from '../pageLayout'
import '../pageLayout.css'
import { ImageNode } from './ImageNode'
import { ImageContext } from './imageFiles'
import { useImages } from './useImages'
import { ImageTools, InsertImage } from './ImageTools'
import '../documentImages.css'
import Attachments from './Attachments'
import '../documentTools.css'
import { ListPlugin } from '@lexical/react/LexicalListPlugin'
import { ListItemNode, ListNode } from '@lexical/list'
import { $isHeadingNode, HeadingNode, QuoteNode } from '@lexical/rich-text'
import { $getRoot } from 'lexical'
import { FileText, ListTree, Maximize, Minimize, Minus, PanelLeft, Plus, X } from 'lucide-react'

import { useDocument, type Cursor } from './useDocument'
import Toolbar from './Toolbar'
import { titleStyle } from '../formatting'
import EditorNavbar from './EditorNavbar'

const config = {
  namespace: 'SyncSpace',
  editable: false,
  editorState: null,
  nodes: [
    ImageNode,
    GridNode,
    PaneNode,
    BreakNode,
    HeadingNode,
    QuoteNode,
    ListNode,
    ListItemNode,
    TableNode,
    TableRowNode,
    TableCellNode,
  ],
  theme: {
    table: 'document-table',
    tableScrollableWrapper: 'table-scroll',
    tableCellSelected: 'selected-cell',
    text: {
      bold: 'bold',
      italic: 'italic',
      underline: 'underline',
      strikethrough: 'strike',
      underlineStrikethrough: 'underline-strike',
      highlight: 'highlight',
    },
  },
  onError(error: Error) {
    throw error
  },
}

export default function Editor({ roomId }: { roomId: string }) {
  return (
    <LexicalCollaboration>
      <LexicalComposer initialConfig={config}>
        <Workspace roomId={roomId} />
      </LexicalComposer>
    </LexicalCollaboration>
  )
}

// A text offset works across clients with different screen widths and zoom levels.
function RemoteCarets({ cursors }: { cursors: Cursor[] }) {
  const [editor] = useLexicalComposerContext()
  const layer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = editor.getRootElement()
    const overlay = layer.current
    if (!root || !overlay || !cursors.length) return
    function place() {
      if (!root || !overlay) return
      const bounds = overlay.getBoundingClientRect()
      const scale = bounds.width / overlay.offsetWidth
      if (!scale) return
      // Read every range before moving any caret, avoiding a layout per collaborator.
      const positions = cursors.map((cursor) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        let offset = cursor.offset
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement?.closest('.doc-image,.section-break')) continue
          const length = node.textContent?.length ?? 0
          if (offset > length) {
            offset -= length
            continue
          }
          const range = document.createRange()
          range.setStart(node, offset)
          range.collapse(true)
          return range.getBoundingClientRect()
        }
      })
      positions.forEach((rect, i) => {
        const caret = overlay.children[i] as HTMLElement
        if (!caret) return
        caret.hidden = !rect?.height
        if (rect?.height) {
          caret.style.left = (rect.left - bounds.left) / scale + 'px'
          caret.style.top = (rect.top - bounds.top) / scale + 'px'
          caret.style.height = rect.height / scale + 'px'
        }
      })
    }
    let frame = 0
    function schedule() {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          place()
        })
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(root)
    const stop = editor.registerUpdateListener(schedule)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      stop()
    }
  }, [cursors, editor])
  return (
    <div className="carets" ref={layer} aria-hidden="true">
      {cursors.map((c) => (
        <span key={c.id} style={{ background: c.color }}>
          <small>{c.name}</small>
        </span>
      ))}
    </div>
  )
}

function Workspace({ roomId }: { roomId: string }) {
  const [editor] = useLexicalComposerContext()
  const doc = useDocument(roomId)
  const images = useImages(doc)
  const provider = doc.provider
  const layout = pageLayout(provider.doc)
  const titleFormat = provider.doc.getMap<string>('titleFormat')
  const titleCSS = titleStyle(titleFormat)
  const [titleActive, setTitleActive] = useState(false)
  const providerFactory = useCallback(
    (id: string, map: Map<string, Doc>) => {
      map.set(id, provider.doc)
      return provider
    },
    [provider],
  )
  const {
    prefs: { shortcuts },
  } = useWorkspaceOptions()
  const { prefs } = useEditorPreferences()
  const [desktopView, setDesktopView] = useState(() => window.innerWidth >= 1150)
  const [localOutline, setOutline] = useState<boolean>()
  const [localFocus, setFocus] = useState<boolean>()
  const [localZoom, setZoom] = useState<number>()
  const outline = localOutline ?? (desktopView && prefs.outline)
  const focus = localFocus ?? (prefs.focus && doc.editable)
  const zoom = localZoom ?? prefs.zoom
  const [headings, setHeadings] = useState<{ key: string; text: string; level: string }[]>([])
  const [words, setWords] = useState(0)
  const [active, setActive] = useState('')
  const view = useRef<HTMLDivElement>(null)
  const available = doc.status !== 'loading' && doc.status !== 'unavailable'
  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves }) => {
        if (!dirtyElements.size && !dirtyLeaves.size) return
        editorState.read(() => {
          const root = $getRoot()
          setWords(root.getTextContent().match(/\S+/gu)?.length || 0)
          setHeadings(
            root
              .getChildren()
              .filter($isHeadingNode)
              .map((node) => ({
                key: node.getKey(),
                text: node.getTextContent(),
                level: node.getTag(),
              }))
              .filter((item) => item.text.trim()),
          )
        })
      }),
    [editor],
  )

  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]') || e.isComposing || e.repeat) return
      if (shortcuts && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && available) {
        if (e.code === 'KeyF') {
          e.preventDefault()
          setFocus(!focus)
        }
        if (e.code === 'KeyO') {
          e.preventDefault()
          setFocus(false)
          setOutline(focus || !outline)
        }
      }
      if (e.key === 'Escape') {
        setFocus(false)
        if (window.innerWidth < 1150) setOutline(false)
      }
    }
    const desktop = window.matchMedia('(min-width: 1150px)')
    const resize = () => {
      setDesktopView(desktop.matches)
      setOutline(undefined)
    }
    desktop.addEventListener('change', resize)
    window.addEventListener('keydown', escape)
    return () => {
      desktop.removeEventListener('change', resize)
      window.removeEventListener('keydown', escape)
    }
  }, [shortcuts, available, focus, outline])

  function jump(key: string) {
    const area = view.current
    const element = key ? editor.getElementByKey(key) : area?.querySelector('.body-paper')
    if (area && element) {
      area.scrollTop += element.getBoundingClientRect().top - area.getBoundingClientRect().top - 35
    } else if (area) area.scrollTop = 0
    setActive(key)
    if (window.innerWidth < 1150) setOutline(false)
  }
  if (doc.status === 'unavailable')
    return (
      <main className="auth-page">
        <section className="auth-card">
          <h1>Document unavailable</h1>
          <p role="alert">{doc.reason}</p>
          <button className="primary" onClick={() => location.reload()}>
            Try again
          </button>
          <a href="/" className="switch-account">
            Back to documents
          </a>
        </section>
      </main>
    )
  const showOutline = outline && !focus
  const focusLabel = focus ? 'Exit focus mode' : 'Focus mode'
  return (
    <div className={'workspace' + (focus ? ' focus' : '')}>
      <style>{'@page { size: ' + paperSizes[prefs.pageSize].css + '; margin: 0; }'}</style>
      <EditorNavbar doc={doc} />
      <div className="toolbar" role="region" aria-label="Document tools" inert={!available}>
        <button
          className="tool"
          title="Document outline"
          aria-label="Document outline"
          aria-expanded={outline}
          onClick={() => setOutline(!outline)}
        >
          <PanelLeft size={18} />
        </button>
        <div className="tool-scroll" key={images.context.selected}>
          {doc.role === 'viewer' && available ? (
            <span className="readonly">View only</span>
          ) : images.picture && doc.editable ? (
            <ImageTools picture={images.picture} clear={images.clear} />
          ) : (
            <Toolbar
              title={titleActive ? titleCSS : null}
              onTitleFormat={(key, value) => {
                if (!doc.editable) return
                if (value) titleFormat.set(key, value)
                else titleFormat.delete(key)
                document.getElementById('doc-title')?.focus({ preventScroll: true })
              }}
            />
          )}
        </div>
        <div className="image-insert-group">
          {doc.editable && <PageTools doc={doc} layout={layout} />}
          {doc.editable && (
            <InsertImage
              insert={images.insert}
              disabled={images.loading || doc.status === 'offline'}
            />
          )}
          <Attachments doc={doc} insert={images.insert} />
        </div>
        <button
          className="tool"
          title={focusLabel}
          aria-label={focusLabel}
          onClick={() => setFocus(true)}
        >
          <Maximize size={17} />
        </button>
      </div>
      {focus && (
        <button className="exit" onClick={() => setFocus(false)}>
          <Minimize size={17} />
          Exit focus
        </button>
      )}
      {images.loading && (
        <div role="status" className="image-notice">
          Inserting image…
        </div>
      )}
      {images.error && (
        <div role="alert" className="image-notice">
          {images.error}
          <button aria-label="Dismiss image message" onClick={images.dismiss}>
            <X size={16} />
          </button>
        </div>
      )}
      {doc.reason && available && (
        <div className="notice" role="alert">
          {doc.reason}
          {doc.status === 'failed' && <button onClick={() => location.reload()}>Reload</button>}
          {doc.status === 'failed' && doc.reason.includes('resetting') && (
            <button
              onClick={() => {
                if (confirm('Discard all unsent edits for this document on this device?'))
                  void doc.provider.discard()
              }}
            >
              Reset local edits
            </button>
          )}
        </div>
      )}
      {doc.status === 'offline' && (
        <div role="status" className="offline-note">
          Offline · {doc.editable ? 'Edits will sync when you reconnect.' : 'Waiting to reconnect.'}
        </div>
      )}
      <div className={'canvas' + (showOutline ? ' outlined' : '')}>
        {showOutline && (
          <>
            <button
              className="scrim"
              aria-label="Dismiss outline"
              onClick={() => setOutline(false)}
            />
            <nav aria-label="Headings" className="outline">
              <div>
                <ListTree size={17} />
                Outline
                <button
                  className="tool"
                  aria-label="Close outline"
                  onClick={() => setOutline(false)}
                >
                  <X size={16} />
                </button>
              </div>
              {layout.cover && (
                <button
                  onClick={() => {
                    if (view.current) view.current.scrollTop = 0
                    if (window.innerWidth < 1150) setOutline(false)
                  }}
                >
                  <FileText size={16} />
                  <span>Cover page</span>
                </button>
              )}
              <button onClick={() => jump('')} className={!active ? 'selected' : ''}>
                <FileText size={16} />
                <span>{doc.heading.trim() || 'Start of document'}</span>
              </button>
              {headings.map((h) => (
                <button
                  key={h.key}
                  onClick={() => jump(h.key)}
                  className={h.level + (active === h.key ? ' selected' : '')}
                >
                  <span>{h.text}</span>
                </button>
              ))}
              {!headings.length && <p>Use heading styles to add sections here.</p>}
            </nav>
          </>
        )}
        <main
          className="scroll"
          ref={view}
          onScroll={(e) => {
            const top = e.currentTarget.getBoundingClientRect().top + 65
            setActive(
              headings.findLast(
                (h) =>
                  (editor.getElementByKey(h.key)?.getBoundingClientRect().top ?? Infinity) <= top,
              )?.key || '',
            )
          }}
        >
          {layout.cover && (
            <article
              className="paper cover-paper"
              style={{ ...documentStyle(prefs), zoom: zoom / 100 }}
            >
              <CoverPage layout={layout} title={doc.heading} />
            </article>
          )}
          <article
            className="paper body-paper"
            style={
              {
                ...documentStyle(prefs),
                zoom: zoom / 100,
                '--page-accent': layout.accent,
              } as CSSProperties
            }
            onPointerDownCapture={(e) => {
              if (!(e.target as Element).closest('.doc-image')) images.clear()
            }}
            onFocusCapture={(e) => {
              setTitleActive(e.target.id === 'doc-title')
              if (e.target.id === 'doc-title') images.clear()
            }}
            onInputCapture={images.clear}
          >
            <RunningHeader doc={doc} layout={layout} cache={images.context.cache} />
            <textarea
              rows={1}
              id="doc-title"
              style={titleCSS}
              aria-label="Document heading"
              title="Document heading"
              spellCheck={prefs.spellcheck}
              value={doc.heading}
              disabled={!doc.editable}
              maxLength={256}
              onChange={(e) => provider.editHeading(e.target.value.replace(/[\r\n]+/g, ' '))}
              data-empty={!doc.heading}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  editor.focus(undefined, { defaultSelection: 'rootStart' })
                }
              }}
            />
            {doc.heading.trim() && (
              <h1 className="print-title" style={titleCSS}>
                {doc.heading}
              </h1>
            )}
            <div className="writing">
              <ImageContext.Provider value={images.context}>
                <RichTextPlugin
                  contentEditable={
                    <ContentEditable
                      aria-label="Document body"
                      className="body"
                      onPasteCapture={images.paste}
                      onDragOverCapture={images.dragOver}
                      onDropCapture={images.drop}
                      spellCheck={prefs.spellcheck}
                    />
                  }
                  ErrorBoundary={LexicalErrorBoundary}
                />
              </ImageContext.Provider>
              <CollaborationPlugin
                id={roomId}
                username={doc.user.name}
                cursorColor="#0284c7"
                shouldBootstrap={false}
                providerFactory={providerFactory}
              />
              <ListPlugin />
              <TablePlugin
                hasCellMerge={false}
                hasCellBackgroundColor={false}
                hasHorizontalScroll
              />
              {prefs.cursors && <RemoteCarets cursors={doc.cursors} />}
            </div>
            {(layout.footer || layout.numbers) && (
              <div className="running-footer">
                <span>{layout.footer}</span>
                {layout.numbers && <span>Page 1</span>}
              </div>
            )}
          </article>
        </main>
      </div>
      <footer>
        <span className={'connection' + (doc.online ? ' live' : '')}>
          {doc.preview
            ? 'Shared view · Reload for updates'
            : doc.online
              ? 'Connected'
              : available
                ? 'Reconnecting…'
                : doc.status === 'loading'
                  ? 'Opening…'
                  : 'Offline'}
        </span>
        {prefs.words && (
          <span className="word-count">
            {words.toLocaleString()} {words === 1 ? 'word' : 'words'}
          </span>
        )}
        {prefs.readingTime && <span className="read-time">{Math.ceil(words / 220)} min read</span>}
        <span className="typing">{prefs.typing && doc.typing && doc.typing + ' is typing…'}</span>
        <div className="zoom">
          <button aria-label="Zoom out" disabled={zoom <= 70} onClick={() => setZoom(zoom - 10)}>
            <Minus size={15} />
          </button>
          <button aria-label={'Reset zoom, currently ' + zoom + '%'} onClick={() => setZoom(100)}>
            {zoom}%
          </button>
          <button aria-label="Zoom in" disabled={zoom >= 160} onClick={() => setZoom(zoom + 10)}>
            <Plus size={15} />
          </button>
        </div>
        {!doc.preview && !doc.provider.editToken && <Comments doc={doc} />}
        {!doc.preview && <EditorPreferencesButton kind={doc.kind} />}
      </footer>
    </div>
  )
}
