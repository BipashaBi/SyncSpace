import {
  ElementNode,
  DecoratorNode,
  type NodeKey,
  type SerializedElementNode,
  type SerializedLexicalNode,
} from 'lexical'
import BreakLine from './BreakLine'
import type { ReactElement } from 'react'

export type BlockLayout = 'two' | 'three' | 'left' | 'right' | 'box'
export type BreakKind = 'page' | 'next' | 'continuous'

export class GridNode extends ElementNode {
  __layout: BlockLayout
  constructor(layout: BlockLayout = 'two', key?: NodeKey) {
    super(key)
    this.__layout = layout
  }
  static getType() {
    return 'page-grid'
  }
  static clone(n: GridNode) {
    return new GridNode(n.__layout, n.getKey())
  }
  static importJSON(data: SerializedElementNode & { layout: BlockLayout }) {
    return new GridNode(data.layout).updateFromJSON(data)
  }
  exportJSON() {
    return { ...super.exportJSON(), layout: this.__layout }
  }
  createDOM() {
    const el = document.createElement('div')
    el.className = 'page-grid'
    el.dataset.layout = this.__layout
    return el
  }
  updateDOM(_: this, el: HTMLElement) {
    el.dataset.layout = this.__layout
    return false
  }
  canBeEmpty() {
    return false
  }
}

// A pane is a separate editing context, like a table cell. Formatting a
// paragraph or moving the caret at its boundary must not flatten the layout.
export class PaneNode extends ElementNode {
  static getType() {
    return 'page-pane'
  }
  static clone(n: PaneNode) {
    return new PaneNode(n.getKey())
  }
  static importJSON(data: SerializedElementNode) {
    return new PaneNode().updateFromJSON(data)
  }
  createDOM() {
    const el = document.createElement('div')
    el.className = 'page-pane'
    return el
  }
  updateDOM() {
    return false
  }
  isShadowRoot() {
    return true
  }
  canIndent() {
    return false
  }
}

export class BreakNode extends DecoratorNode<ReactElement> {
  __break: BreakKind
  constructor(kind: BreakKind = 'next', key?: NodeKey) {
    super(key)
    this.__break = kind
  }
  static getType() {
    return 'section-break'
  }
  static clone(n: BreakNode) {
    return new BreakNode(n.__break, n.getKey())
  }
  static importJSON(data: SerializedLexicalNode & { kind: BreakKind }) {
    return new BreakNode(data.kind)
  }
  exportJSON() {
    return { ...super.exportJSON(), kind: this.__break }
  }
  createDOM() {
    const el = document.createElement('div')
    el.className = 'section-break'
    el.dataset.break = this.__break
    return el
  }
  updateDOM(prev: this) {
    return prev.__break !== this.__break
  }
  isInline() {
    return false
  }
  decorate() {
    return <BreakLine id={this.getKey()} kind={this.__break} />
  }
}
