import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Table2, X, Rows3, Columns3, Trash2 } from 'lucide-react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $createParagraphNode, type RangeSelection } from 'lexical'
import {
  $deleteTableColumnAtSelection,
  $deleteTableRowAtSelection,
  $insertTableColumnAtSelection,
  $insertTableRowAtSelection,
  $findTableNode,
  INSERT_TABLE_COMMAND,
  type TableNode,
} from '@lexical/table'

type Props = {
  inTable: boolean
  update: (fn: (selection: RangeSelection) => void) => void
}

export default function TableTools({ inTable, update }: Props) {
  const [editor] = useLexicalComposerContext()
  const dialog = useRef<HTMLDialogElement>(null)
  const [rows, setRows] = useState('3')
  const [columns, setColumns] = useState('3')
  const [header, setHeader] = useState(true)
  const [dimensions, setDimensions] = useState({ height: 0, width: 0 })
  const [preview, setPreview] = useState<[number, number] | null>(null)
  const label = inTable ? 'Table options' : 'Insert table'
  const [height, width] = preview ?? [Number(rows), Number(columns)]
  function open() {
    if (inTable) {
      update((selection) => {
        const table = $findTableNode(selection.anchor.getNode())
        if (table) setDimensions({ height: table.getChildrenSize(), width: table.getColumnCount() })
      })
    }
    setPreview(null)
    dialog.current?.showModal()
  }
  function insert(r: string, c: string) {
    dialog.current?.close()
    update(() =>
      editor.dispatchCommand(INSERT_TABLE_COMMAND, {
        rows: r,
        columns: c,
        includeHeaders: { rows: header, columns: false },
      }),
    )
  }
  function edit(fn: (table: TableNode) => void) {
    dialog.current?.close()
    update((selection) => {
      const table = $findTableNode(selection.anchor.getNode())
      if (table) fn(table)
    })
  }
  return (
    <>
      <button type="button" aria-haspopup="dialog" title={label} aria-label={label} onClick={open}>
        <Table2 />
      </button>
      {createPortal(
        <dialog ref={dialog} aria-label={label} className="document-dialog table-dialog">
          <div className="document-dialog-header">
            <Table2 size={20} />
            <h2>{label}</h2>
            <button
              type="button"
              className="tool"
              aria-label="Close table options"
              onClick={() => dialog.current?.close()}
            >
              <X size={18} />
            </button>
          </div>
          {inTable ? (
            <>
              <p>
                {dimensions.height} rows × {dimensions.width} columns
              </p>
              <div className="table-actions">
                <button
                  disabled={dimensions.height >= 30}
                  onClick={() => edit(() => $insertTableRowAtSelection(false))}
                >
                  <Rows3 />
                  Row above
                </button>
                <button
                  disabled={dimensions.height >= 30}
                  onClick={() => edit(() => $insertTableRowAtSelection(true))}
                >
                  <Rows3 />
                  Row below
                </button>
                <button
                  disabled={dimensions.width >= 8}
                  onClick={() => edit(() => $insertTableColumnAtSelection(false))}
                >
                  <Columns3 />
                  Column left
                </button>
                <button
                  disabled={dimensions.width >= 8}
                  onClick={() => edit(() => $insertTableColumnAtSelection(true))}
                >
                  <Columns3 />
                  Column right
                </button>
                <button
                  disabled={dimensions.height <= 1}
                  onClick={() => edit(() => $deleteTableRowAtSelection())}
                >
                  Delete row
                </button>
                <button
                  disabled={dimensions.width <= 1}
                  onClick={() => edit(() => $deleteTableColumnAtSelection())}
                >
                  Delete column
                </button>
                <button
                  className="remove-table"
                  onClick={() => {
                    if (confirm('Delete this table and its contents?'))
                      edit((table) => {
                        const paragraph = $createParagraphNode()
                        table.replace(paragraph)
                        paragraph.select()
                      })
                  }}
                >
                  <Trash2 />
                  Delete table
                </button>
              </div>
            </>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                insert(rows, columns)
              }}
            >
              <p>Choose a size on the grid or enter the dimensions below.</p>
              <div className="table-sizes" onMouseLeave={() => setPreview(null)}>
                {Array.from({ length: 40 }, (_, i) => {
                  const r = Math.floor(i / 8) + 1,
                    c = (i % 8) + 1
                  const hint = r + ' rows by ' + c + ' columns'
                  return (
                    <button
                      key={i}
                      type="button"
                      title={hint}
                      aria-label={hint}
                      tabIndex={-1}
                      data-filled={r <= height && c <= width}
                      onMouseEnter={() => setPreview([r, c])}
                      onClick={() => insert(String(r), String(c))}
                    />
                  )
                })}
              </div>
              <div className="table-numbers">
                <label>
                  Rows
                  <input
                    type="number"
                    min="1"
                    max="30"
                    required
                    value={rows}
                    onChange={(e) => setRows(e.target.value)}
                  />
                </label>
                <label>
                  Columns
                  <input
                    type="number"
                    min="1"
                    max="8"
                    required
                    value={columns}
                    onChange={(e) => setColumns(e.target.value)}
                  />
                </label>
              </div>
              <label className="table-header-choice">
                <input
                  type="checkbox"
                  checked={header}
                  onChange={(e) => setHeader(e.target.checked)}
                />
                Use first row as header
              </label>
              <button type="submit" className="primary">
                Insert table
              </button>
            </form>
          )}
        </dialog>,
        document.body,
      )}
    </>
  )
}
