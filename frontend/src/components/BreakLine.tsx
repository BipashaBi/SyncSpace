import { $getNodeByKey } from 'lexical'
import { BreakNode, type BreakKind } from './LayoutNodes'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { useLexicalEditable } from '@lexical/react/useLexicalEditable'
import { X } from 'lucide-react'

export default function BreakLine({ id, kind }: { id: string; kind: BreakKind }) {
  const [editor] = useLexicalComposerContext()
  const editable = useLexicalEditable()
  const label =
    kind === 'page'
      ? 'Page break'
      : kind === 'next'
        ? 'Section break · Next page'
        : 'Section break · Continuous'
  return (
    <div className="break-line">
      <span>{label}</span>
      {editable && (
        <button
          aria-label="Remove break"
          title="Remove break"
          onClick={() =>
            editor.update(() => {
              const node = $getNodeByKey(id)
              if (editor.isEditable() && node instanceof BreakNode) node.remove()
            })
          }
        >
          <X size={15} />
        </button>
      )}
    </div>
  )
}
