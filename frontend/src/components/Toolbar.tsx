import { alignment, alignmentOrder, type Alignment } from '../formatting'
import { $findTableNode } from '@lexical/table'
import TableTools from './TableTools'
import TextColour from './TextColour'
import { fonts, useEditorPreferences } from '../editorPreferences'
import { useEffect, useRef, useState } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import {
  $createParagraphNode,
  $getRoot,
  $isElementNode,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_LOW,
  FORMAT_ELEMENT_COMMAND,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
  type RangeSelection,
  type TextFormatType,
} from 'lexical'
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
  type HeadingTagType,
} from '@lexical/rich-text'
import {
  $getSelectionStyleValueForProperty,
  $patchStyleText,
  $setBlocksType,
} from '@lexical/selection'
import {
  $isListNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from '@lexical/list'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
  type LucideIcon,
} from 'lucide-react'

const formats: [TextFormatType, LucideIcon, string][] = [
  ['bold', Bold, 'Bold'],
  ['italic', Italic, 'Italic'],
  ['underline', Underline, 'Underline'],
  ['strikethrough', Strikethrough, 'Strikethrough'],
  ['highlight', Highlighter, 'Highlight'],
]
const alignments = {
  left: AlignLeft,
  center: AlignCenter,
  right: AlignRight,
  justify: AlignJustify,
}
const styles = {
  paragraph: 'Normal text',
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  quote: 'Quote',
}

type ToolbarProps = {
  title: { color?: string; textAlign: Alignment } | null
  onTitleFormat: (key: 'color' | 'align', value: string | null) => void
}
const alignmentName = (align: Alignment) => (align === 'center' ? 'centre' : align)

export default function Toolbar({ title, onTitleFormat }: ToolbarProps) {
  const [editor] = useLexicalComposerContext()
  const { prefs } = useEditorPreferences()
  const [undo, setUndo] = useState(false)
  const [redo, setRedo] = useState(false)
  const previous = useRef<RangeSelection | null>(null)
  const [current, setCurrent] = useState({
    table: false,
    style: 'paragraph',
    align: 'left',
    list: '',
    font: '',
    size: '',
    color: '',
    marks: [] as TextFormatType[],
  })

  useEffect(() => {
    const cleanups = [
      editor.registerCommand(
        CAN_UNDO_COMMAND,
        (val) => {
          setUndo(val)
          return false
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        CAN_REDO_COMMAND,
        (val) => {
          setRedo(val)
          return false
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerUpdateListener(({ editorState, tags }) => {
        if (tags.has('collaboration')) previous.current = null
        editorState.read(() => {
          const selection = $getSelection()
          if (!$isRangeSelection(selection)) return
          previous.current = selection.clone()
          const node = selection.anchor.getNode().getTopLevelElement()
          if (!$isElementNode(node)) return
          const style = $isHeadingNode(node) ? node.getTag() : node.getType()
          setCurrent({
            table: !!$findTableNode(selection.anchor.getNode()),
            style: style in styles ? style : 'paragraph',
            align: node.getFormatType() || 'left',
            list: $isListNode(node) ? node.getListType() : '',
            marks: formats.map(([mark]) => mark).filter((mark) => selection.hasFormat(mark)),
            font: $getSelectionStyleValueForProperty(selection, 'font-family', ''),
            size: $getSelectionStyleValueForProperty(selection, 'font-size', ''),
            color: $getSelectionStyleValueForProperty(selection, 'color', ''),
          })
        })
      }),
    ]
    return () => cleanups.forEach((stop) => stop())
  }, [editor])

  function update(fn: (selection: RangeSelection) => void) {
    if (!editor.isEditable()) return
    editor.update(() => {
      if (!$getSelection()) {
        if (previous.current) $setSelection(previous.current.clone())
        else $getRoot().selectEnd()
      }
      const selection = $getSelection()
      if ($isRangeSelection(selection)) fn(selection)
    })
  }
  function style(value: string) {
    update((selection) => {
      if (current.list) editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined)
      const active = $getSelection()
      $setBlocksType($isRangeSelection(active) ? active : selection, () =>
        value === 'paragraph'
          ? $createParagraphNode()
          : value === 'quote'
            ? $createQuoteNode()
            : $createHeadingNode(value as HeadingTagType),
      )
    })
  }
  function setColour(color: string | null) {
    if (title) return onTitleFormat('color', color)
    update((selection) => {
      const block = selection.anchor.getNode().getTopLevelElement()
      // A caret in a heading formats the whole heading. With an explicit
      // selection, only the selected characters should change.
      if (selection.isCollapsed() && $isHeadingNode(block) && !block.isEmpty()) {
        const caret = selection.clone()
        $patchStyleText(block.select(0, block.getChildrenSize()), { color })
        $setSelection(caret)
        $patchStyleText(caret, { color })
      } else {
        $patchStyleText(selection, { color })
      }
    })
  }
  const align = title?.textAlign ?? alignment(current.align)
  const next = alignmentOrder[(alignmentOrder.indexOf(align) + 1) % alignmentOrder.length]
  const AlignIcon = alignments[align]
  const alignLabel = 'Alignment: ' + alignmentName(align) + '. Switch to ' + alignmentName(next)
  const colourLabel = title
    ? 'Document heading colour'
    : current.style.startsWith('h')
      ? 'Heading colour'
      : 'Text colour'
  return (
    <div
      className="tools"
      role="group"
      aria-label="Text formatting"
      onMouseDown={(e) => {
        if ((e.target as Element).closest('button')) e.preventDefault()
      }}
    >
      <TextColour
        label={colourLabel}
        value={title ? title.color : current.color}
        onChange={setColour}
      />
      <button
        type="button"
        title={alignLabel}
        aria-label={alignLabel}
        data-alignment={align}
        onClick={() => {
          if (title) onTitleFormat('align', next)
          else update(() => editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, next))
        }}
      >
        <AlignIcon />
      </button>
      <hr />
      {title ? (
        <span className="title-tools">Document heading</span>
      ) : (
        <>
          <TableTools inTable={current.table} update={update} />
          <button
            disabled={!undo}
            title="Undo"
            aria-label="Undo"
            onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}
          >
            <Undo2 />
          </button>
          <button
            disabled={!redo}
            title="Redo"
            aria-label="Redo"
            onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}
          >
            <Redo2 />
          </button>
          <hr />
          <label className="select-control">
            <select
              aria-label="Text style"
              value={current.style}
              onChange={(e) => style(e.target.value)}
            >
              {Object.entries(styles).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
          <hr />
          <label className="select-control">
            <select
              aria-label="Font"
              value={current.font}
              onChange={(e) => {
                const font = e.target.value
                update((sel) => $patchStyleText(sel, { 'font-family': font || null }))
              }}
            >
              <option value="">Default ({prefs.font})</option>
              {fonts.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <ChevronDown />
          </label>
          <label className="select-control size">
            <select
              aria-label="Font size"
              value={current.size}
              onChange={(e) => {
                const size = e.target.value
                update((sel) => $patchStyleText(sel, { 'font-size': size || null }))
              }}
            >
              <option value="">{{ h1: 32, h2: 24, h3: 20 }[current.style] || prefs.size}</option>
              {[12, 14, 16, 18, 20, 24, 28, 32, 40, 48].map((n) => (
                <option key={n} value={n + 'px'}>
                  {n} px
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
          <hr />
          {formats.map(([format, Icon, label]) => (
            <button
              key={format}
              title={label}
              aria-label={label}
              aria-pressed={current.marks.includes(format)}
              onClick={() => update(() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, format))}
            >
              <Icon />
            </button>
          ))}
          <hr />
          <button
            title="Bulleted list"
            aria-label="Bulleted list"
            aria-pressed={current.list === 'bullet'}
            onClick={() =>
              update(() =>
                editor.dispatchCommand(
                  current.list === 'bullet' ? REMOVE_LIST_COMMAND : INSERT_UNORDERED_LIST_COMMAND,
                  undefined,
                ),
              )
            }
          >
            <List />
          </button>
          <button
            title="Numbered list"
            aria-label="Numbered list"
            aria-pressed={current.list === 'number'}
            onClick={() =>
              update(() =>
                editor.dispatchCommand(
                  current.list === 'number' ? REMOVE_LIST_COMMAND : INSERT_ORDERED_LIST_COMMAND,
                  undefined,
                ),
              )
            }
          >
            <ListOrdered />
          </button>
        </>
      )}
    </div>
  )
}
