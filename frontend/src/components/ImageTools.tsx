import { useEffect, useRef } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $getNodeByKey, $createParagraphNode, $getRoot, SKIP_DOM_SELECTION_TAG } from 'lexical'
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  WrapText,
  Captions,
  ImagePlus,
  Trash2,
  X,
  Check,
} from 'lucide-react'
import { ImageNode } from './ImageNode'

export function InsertImage({
  insert,
  disabled,
}: {
  insert: (file: File) => void
  disabled: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        className="tool"
        type="button"
        title="Insert image (PNG or JPEG)"
        aria-label="Insert image"
        onMouseDown={(e) => e.preventDefault()}
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <ImagePlus size={18} />
      </button>
      <input
        hidden
        type="file"
        ref={input}
        accept=".png,.jpg,.jpeg,image/png,image/jpeg,image/jpg"
        aria-label="Choose image"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) insert(file)
        }}
      />
    </>
  )
}

export function ImageTools({ picture, clear }: { picture: ImageNode; clear: () => void }) {
  const [editor] = useLexicalComposerContext()
  const details = useRef<HTMLDialogElement>(null)
  const key = picture.getKey()
  const image = picture.fields()
  function update(fn: (node: ImageNode) => void) {
    if (!editor.isEditable()) return
    editor.update(
      () => {
        const n = $getNodeByKey(key)
        if (n instanceof ImageNode) fn(n.getWritable())
      },
      { tag: SKIP_DOM_SELECTION_TAG },
    )
  }
  function remove() {
    update((n) => {
      n.remove()
      if (!$getRoot().getChildrenSize()) $getRoot().append($createParagraphNode())
    })
    clear()
  }
  useEffect(() => {
    function keyDown(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]') || e.isComposing || e.repeat) return
      if (e.key === 'Escape') {
        clear()
        editor.focus()
      }
      if (
        (e.key === 'Backspace' || e.key === 'Delete') &&
        e.target instanceof Element &&
        e.target.closest('.body')
      ) {
        e.preventDefault()
        e.stopPropagation()
        remove()
      }
    }
    document.addEventListener('keydown', keyDown, true)
    return () => document.removeEventListener('keydown', keyDown, true)
  })
  return (
    <div className="tools image-tools" role="group" aria-label="Image formatting">
      <button
        title="Done"
        aria-label="Finish editing image"
        onClick={() => {
          clear()
          editor.focus()
        }}
      >
        <Check />
      </button>
      <hr />
      {(['left', 'center', 'right'] as const).map((a, i) => {
        const Icon = [AlignLeft, AlignCenter, AlignRight][i]
        return (
          <button
            key={a}
            title={'Align image ' + a}
            aria-label={'Align image ' + a}
            aria-pressed={image.__align === a}
            onClick={() =>
              update((n) => {
                n.__align = a
                if (a === 'center') n.__wrap = false
              })
            }
          >
            <Icon />
          </button>
        )
      })}
      <button
        title="Wrap text"
        aria-label="Wrap text"
        aria-pressed={image.__wrap}
        onClick={() =>
          update((n) => {
            n.__wrap = !n.__wrap
            if (n.__wrap) {
              if (n.__align === 'center') n.__align = 'left'
              n.__percent = Math.min(n.__percent, 75)
            }
          })
        }
      >
        <WrapText />
      </button>
      <hr />
      <label className="image-width">
        <input
          aria-label="Image width"
          type="range"
          min="10"
          max={image.__wrap ? 75 : 100}
          value={image.__percent}
          aria-valuetext={image.__percent + '%'}
          onChange={(e) => {
            const value = e.target.valueAsNumber
            update((n) => {
              n.__percent = value
            })
          }}
        />
        <span>{image.__percent}%</span>
      </label>
      <hr />
      <button
        className="image-caption"
        title="Edit caption and alternative text"
        aria-haspopup="dialog"
        onClick={() => {
          details.current?.querySelector('form')?.reset()
          details.current?.showModal()
        }}
      >
        <Captions />
        Image details
      </button>
      <button title="Remove image from page" aria-label="Remove image from page" onClick={remove}>
        <Trash2 />
      </button>
      <dialog ref={details} className="document-dialog image-details" aria-label="Image details">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            update((n) => {
              n.__caption = String(data.get('caption')).trim()
              n.__alt = String(data.get('alt')).trim()
            })
            details.current?.close()
          }}
        >
          <div className="document-dialog-header">
            <Captions />
            <h2>Image details</h2>
            <button
              type="button"
              aria-label="Close image details"
              onClick={() => details.current?.close()}
            >
              <X />
            </button>
          </div>
          <label>
            Caption
            <input name="caption" defaultValue={image.__caption} maxLength={300} />
          </label>
          <label>
            Alternative text
            <input name="alt" defaultValue={image.__alt} maxLength={300} />
          </label>
          <p>
            Describe the image for people using a screen reader. Only the caption appears on the
            page and in the PDF.
          </p>
          <button type="submit" className="primary">
            Save details
          </button>
        </form>
      </dialog>
    </div>
  )
}
