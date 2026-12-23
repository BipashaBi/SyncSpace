import { useEffect, useRef } from 'react'
import { useFile } from './useFile'
export type { Cursor } from './RoomProvider'
import { useLexicalEditable } from '@lexical/react/useLexicalEditable'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import {
  COMMAND_PRIORITY_HIGH,
  PASTE_COMMAND,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  DROP_COMMAND,
} from 'lexical'
export function useDocument(roomId: string) {
  const [editor] = useLexicalComposerContext()
  const doc = useFile(roomId, 'document')
  const { editable, provider } = doc
  useEffect(() => editor.setEditable(editable), [editor, editable])
  // Start typing straight away on a blank page. Leave existing focus and
  // touch keyboards alone, and never move the selection on reconnect.
  const ready = useLexicalEditable()
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || !ready) return
    opened.current = true
    if (
      editable &&
      !doc.title &&
      document.activeElement === document.body &&
      matchMedia('(pointer: fine)').matches &&
      editor.getEditorState().read(() => $getRoot().getTextContentSize() === 0)
    ) {
      editor.getRootElement()?.focus({ preventScroll: true })
    }
  }, [ready, doc.title, editable, editor])

  // Tag only the local DOM block. No shared formatting or cursor geometry
  // is needed to keep the black insertion point visible on dark paper.
  useEffect(() => {
    if (!editable) return
    let current: Element | null = null
    function markBlock() {
      const selection = document.getSelection()
      const root = editor.getRootElement()
      const node = selection?.focusNode
      const element = node instanceof Element ? node : node?.parentElement
      const block =
        selection?.isCollapsed && element && root?.contains(element)
          ? element.closest('p, li, h1, h2, h3, blockquote')
          : null
      if (block === current) return
      current?.removeAttribute('data-typing')
      current = block
      current?.setAttribute('data-typing', '')
    }
    markBlock()
    document.addEventListener('selectionchange', markBlock)
    return () => {
      document.removeEventListener('selectionchange', markBlock)
      current?.removeAttribute('data-typing')
    }
  }, [editor, editable])
  useEffect(() => {
    let timer = 0
    function onInput() {
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        const s = window.getSelection(),
          root = editor.getRootElement()
        if (!root || !s?.focusNode || !root.contains(s.focusNode)) return
        const range = document.createRange()
        range.selectNodeContents(root)
        range.setEnd(s.focusNode, s.focusOffset)
        provider.cursor(range.toString().length)
      }, 100)
    }
    const stop = editor.registerRootListener((root, old) => {
      old?.removeEventListener('input', onInput)
      root?.addEventListener('input', onInput)
    })
    // Import only text from the clipboard. Native HTML drops are disabled.
    const paste = editor.registerCommand(
      PASTE_COMMAND,
      (event) => {
        event.preventDefault()
        if (editor.isEditable() && 'clipboardData' in event) {
          const text = event.clipboardData?.getData('text/plain')
          const selection = $getSelection()
          if (text && $isRangeSelection(selection)) selection.insertRawText(text)
        }
        return true
      },
      COMMAND_PRIORITY_HIGH,
    )
    const drop = editor.registerCommand(
      DROP_COMMAND,
      (event) => {
        event.preventDefault()
        return true
      },
      COMMAND_PRIORITY_HIGH,
    )
    return () => {
      stop()
      paste()
      drop()
      clearTimeout(timer)
    }
  }, [provider, editor])
  return doc
}
