import { DecoratorNode, type NodeKey, type SerializedLexicalNode, type Spread } from 'lexical'
import type { ReactElement } from 'react'
import ImageFigure from './ImageFigure'

export type ImageFields = {
  __fileId: string
  __align: 'left' | 'center' | 'right'
  __percent: number
  __wrap: boolean
  __caption: string
  __alt: string
}
type SerializedImage = Spread<ImageFields, SerializedLexicalNode>

// Keep each property independent so concurrent resizing and caption changes merge.
export class ImageNode extends DecoratorNode<ReactElement> implements ImageFields {
  __fileId: string
  __align: ImageFields['__align']
  __percent: number
  __wrap: boolean
  __caption: string
  __alt: string
  static getType() {
    return 'document-image'
  }
  static clone(n: ImageNode) {
    return new ImageNode(n.fields(), n.__key)
  }
  constructor(data: Partial<ImageFields> = {}, key?: NodeKey) {
    super(key)
    this.__fileId = data.__fileId ?? ''
    this.__align = data.__align ?? 'center'
    this.__percent = data.__percent ?? 60
    this.__wrap = data.__wrap ?? false
    this.__caption = data.__caption ?? ''
    this.__alt = data.__alt ?? ''
  }
  fields(): ImageFields {
    const { __fileId, __align, __percent, __wrap, __caption, __alt } = this
    return { __fileId, __align, __percent, __wrap, __caption, __alt }
  }
  static importJSON(data: SerializedImage) {
    return new ImageNode(data)
  }
  exportJSON(): SerializedImage {
    return { ...super.exportJSON(), ...this.fields() }
  }
  isInline() {
    return false
  }
  createDOM() {
    const el = document.createElement('div')
    el.className = 'doc-image'
    this.layout(el)
    return el
  }
  layout(el: HTMLElement) {
    el.dataset.align = this.__align
    el.dataset.wrap = String(this.__wrap && this.__align !== 'center')
    el.dataset.width = String(this.__percent)
    el.style.width = this.__percent + '%'
  }
  updateDOM(_: this, el: HTMLElement) {
    this.layout(el)
    return false
  }
  decorate() {
    return <ImageFigure nodeKey={this.__key} fields={this.fields()} />
  }
}
