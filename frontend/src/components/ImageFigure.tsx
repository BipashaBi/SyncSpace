import { useContext, useEffect, useRef, useState, type PointerEvent } from 'react'
import { useLexicalEditable } from '@lexical/react/useLexicalEditable'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $getNodeByKey, SKIP_DOM_SELECTION_TAG } from 'lexical'
import { ImageContext } from './imageFiles'
import { ImageNode, type ImageFields } from './ImageNode'

export default function ImageFigure({ nodeKey, fields }: { nodeKey: string; fields: ImageFields }) {
  const [editor] = useLexicalComposerContext()
  const editable = useLexicalEditable()
  const { files, cache, selected, select } = useContext(ImageContext)!
  const file = files.find((f) => f.id === fields.__fileId)
  const [source, setSource] = useState<{ id: string; src: string }>()
  const [attempt, retry] = useState(0)
  const drag = useRef<{
    x: number
    y: number
    width: number
    height: number
    parent: number
    dx: number
    dy: number
    percent: number
  } | null>(null)
  const active = editable && selected === nodeKey
  useEffect(() => {
    if (!file) return
    let mounted = true
    cache.load(file).then(
      (src) => {
        if (mounted) setSource({ id: file.id, src })
      },
      () => {
        if (mounted) setSource({ id: file.id, src: '' })
      },
    )
    return () => {
      mounted = false
    }
  }, [file, cache, attempt])
  const src = file && source?.id === file.id ? source.src : undefined
  function start(e: PointerEvent<HTMLSpanElement>) {
    const corner = e.currentTarget.dataset.corner!
    const box = editor.getElementByKey(nodeKey)

    const rect = box?.querySelector('img')?.getBoundingClientRect()
    if (!rect?.height || !fields.__percent) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      width: rect.width,
      height: rect.height,
      parent: (rect.width * 100) / fields.__percent,
      dx: corner.endsWith('e') ? 1 : -1,
      dy: corner.startsWith('s') ? 1 : -1,
      percent: fields.__percent,
    }
  }
  function move(e: PointerEvent<HTMLSpanElement>) {
    const d = drag.current,
      box = editor.getElementByKey(nodeKey)
    if (!d || !box) return
    const x = (e.clientX - d.x) * d.dx,
      y = ((e.clientY - d.y) * d.dy * d.width) / d.height
    d.percent = Math.max(
      10,
      Math.min(
        fields.__wrap ? 75 : 100,
        Math.round(((d.width + (Math.abs(x) > Math.abs(y) ? x : y)) * 100) / d.parent),
      ),
    )
    box.style.width = d.percent + '%'
    box.dataset.resizing = d.percent + '%'
  }
  function finish(cancel: boolean) {
    const d = drag.current,
      box = editor.getElementByKey(nodeKey)
    drag.current = null
    if (!d || !box) return
    delete box.dataset.resizing
    box.style.width = fields.__percent + '%'
    if (!cancel && editor.isEditable())
      editor.update(
        () => {
          const n = $getNodeByKey(nodeKey)
          if (n instanceof ImageNode) n.getWritable().__percent = d.percent
        },
        { tag: SKIP_DOM_SELECTION_TAG },
      )
  }
  function choose() {
    if (editable) select(nodeKey)
  }
  return (
    <figure data-selected={active} onClick={choose}>
      <div className="image-frame">
        {src ? (
          <img
            src={src}
            alt={fields.__alt || fields.__caption || file?.name || 'Document image'}
            draggable={false}
            role={editable ? 'button' : undefined}
            tabIndex={editable ? 0 : undefined}
            aria-pressed={editable ? active : undefined}
            onKeyDown={(e) => {
              if (editable && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault()
                choose()
              }
            }}
            onError={() => setSource({ id: fields.__fileId, src: '' })}
          />
        ) : src === '' ? (
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Retry image
          </button>
        ) : (
          <span role="status">{file ? 'Loading image…' : 'Image unavailable'}</span>
        )}
        {active &&
          src &&
          ['nw', 'ne', 'sw', 'se'].map((c) => (
            <span
              className={'image-handle ' + c}
              key={c}
              aria-hidden="true"
              data-corner={c}
              onPointerDown={start}
              onPointerMove={move}
              onPointerUp={() => finish(false)}
              onPointerCancel={() => finish(true)}
              onLostPointerCapture={() => finish(true)}
            />
          ))}
      </div>
      {fields.__caption && <figcaption>{fields.__caption}</figcaption>}
    </figure>
  )
}
