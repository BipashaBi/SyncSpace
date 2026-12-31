import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
} from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import {
  $createParagraphNode,
  $createRangeSelection,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $nodesOfType,
  type LexicalEditor,
} from 'lexical'
import { $insertNodeToNearestRoot } from '@lexical/utils'
import { $isTableCellNode } from '@lexical/table'
import { PaneNode } from './LayoutNodes'
import { ImageNode } from './ImageNode'
import { imageCache, uploadImage } from './imageFiles'
import type { FileSession } from './useFile'

type Position = { key: string; offset: number }

function dropPoint(event: DragEvent, editor: LexicalEditor) {
  const { clientX: x, clientY: y } = event
  const caret = document.caretPositionFromPoint?.(x, y)
  const range = caret ? document.createRange() : document.caretRangeFromPoint?.(x, y)
  if (caret) range?.setStart(caret.offsetNode, caret.offset)
  range?.collapse(true)
  return range ? rangePoint(range, editor) : undefined
}

function rangePoint(range: Range, editor: LexicalEditor) {
  const root = editor.getRootElement()
  if (!root?.contains(range.startContainer) || !root.contains(range.endContainer)) return
  return editor.read(() => {
    const s = $createRangeSelection()
    s.applyDOMRange(range)
    return { key: s.focus.key, offset: s.focus.offset }
  })
}

function $insertImage(id: string, point?: Position) {
  const node = point && $getNodeByKey(point.key)
  const container =
    node && [node, ...node.getParents()].find((n) => $isTableCellNode(n) || n instanceof PaneNode)
  const image = new ImageNode({ __fileId: id, __percent: container ? 100 : 60 })
  // Insert on a blank line or split at the caret inside the nearest shadow root.
  if (container && node === container && $isElementNode(container)) {
    const anchor = container.getChildAtIndex(
      Math.min(point?.offset ?? 0, container.getChildrenSize()),
    )
    if (anchor) anchor.insertBefore(image)
    else container.append(image)
  } else if (
    $isParagraphNode(node) &&
    node.isEmpty() &&
    (node.getParent() === $getRoot() || node.getParent() === container)
  )
    node.insertBefore(image)
  else if (!node) {
    const root = $getRoot()
    const end = root.getLastChild()
    if ($isParagraphNode(end) && end.isEmpty()) end.insertBefore(image)
    else root.append(image)
  } else {
    if (point && $isTextNode(node)) {
      const at = Math.min(point.offset, node.getTextContentSize())
      node.select(at, at)
    } else if (point && $isElementNode(node)) {
      const at = Math.min(point.offset, node.getChildrenSize())
      node.select(at, at)
    } else $getRoot().selectEnd()
    $insertNodeToNearestRoot(image)
  }
  const next = image.getNextSibling()
  if ($isElementNode(next)) next.selectStart()
  else image.insertAfter($createParagraphNode()).selectStart()
}

export function useImages(doc: FileSession) {
  const [editor] = useLexicalComposerContext()
  const { roomId, provider, attachments } = doc
  const cache = useMemo(() => imageCache(roomId, provider), [roomId, provider])
  useEffect(() => cache.retain(attachments), [cache, attachments])
  const [picture, setPicture] = useState<ImageNode | null>(null)
  const selected = picture?.getKey() ?? ''
  const point = useRef<Position | undefined>(undefined)
  const busy = useRef(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const select = useCallback(
    (key: string) => {
      setPicture(
        editor.read(() => {
          const n = $getNodeByKey(key)
          return n instanceof ImageNode ? n : null
        }),
      )
    },
    [editor],
  )
  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState }) =>
        editorState.read(() => {
          const s = $getSelection()
          if ($isRangeSelection(s)) point.current = { key: s.focus.key, offset: s.focus.offset }
          if (selected) {
            const n = $getNodeByKey(selected)
            setPicture(n instanceof ImageNode ? n : null)
          }
        }),
      ),
    [editor, selected],
  )
  const clear = useCallback(() => setPicture(null), [])
  async function insert(source: File | string, where = point.current) {
    if (!editor.isEditable() || busy.current) return
    if (doc.status === 'offline') return setError('Reconnect to insert images.')
    if (editor.read(() => $nodesOfType(ImageNode).length >= 60))
      return setError('A document can contain up to 60 images.')
    busy.current = true
    setLoading(true)
    setError('')
    try {
      const id =
        typeof source === 'string' ? source : (await uploadImage(source, roomId, provider)).id
      if (!editor.getRootElement() || !editor.isEditable()) return
      clear()
      editor.update(() => $insertImage(id, where))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not insert this image.')
    } finally {
      busy.current = false
      setLoading(false)
    }
  }
  function paste(e: ClipboardEvent) {
    // Some browsers only expose screenshots as DataTransferItems.
    const files = e.clipboardData.files.length
      ? Array.from(e.clipboardData.files)
      : Array.from(e.clipboardData.items ?? [])
          .map((item) => item.getAsFile())
          .filter((f): f is File => !!f)
    if (!files.length) return
    e.preventDefault()
    e.stopPropagation()
    if (!doc.editable) return
    if (files.length > 1) {
      setError('Insert one image at a time.')
      return
    }
    // A paste can arrive before Lexical receives selectionchange for the new
    // cell. Capture the browser caret now, before the upload starts.
    const selection = window.getSelection()
    const target = selection?.rangeCount ? rangePoint(selection.getRangeAt(0), editor) : undefined
    void insert(files[0], target)
  }
  function dragOver(e: DragEvent) {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = doc.editable ? 'copy' : 'none'
    }
  }
  function drop(e: DragEvent) {
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    e.stopPropagation()
    if (!doc.editable) return
    if (e.dataTransfer.files.length > 1) {
      setError('Insert one image at a time.')
      return
    }
    void insert(e.dataTransfer.files[0], dropPoint(e, editor))
  }
  return {
    context: { cache, files: attachments, selected, select },
    picture,
    clear,
    insert,
    loading,
    error,
    dismiss: () => setError(''),
    paste,
    dragOver,
    drop,
  }
}
