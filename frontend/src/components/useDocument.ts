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
      !doc.heading &&
      document.activeElement === document.body &&
      matchMedia('(pointer: fine)').matches &&
      editor.getEditorState().read(() => $getRoot().getTextContentSize() === 0)
    ) {
      editor.getRootElement()?.focus({ preventScroll: true })
    }
  }, [ready, doc.heading, editable, editor])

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
    // The image picker handles files in the capture phase. Import other clipboard content as plain text.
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
