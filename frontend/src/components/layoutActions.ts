import {
  $createParagraphNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isParagraphNode,
  $isTextNode,
  $isElementNode,
  type LexicalNode,
} from 'lexical'
import { $insertNodeToNearestRoot } from '@lexical/utils'
import { GridNode, PaneNode, BreakNode, type BlockLayout, type BreakKind } from './LayoutNodes'

export type LayoutAction = BlockLayout | BreakKind | 'single'
function outer(node: LexicalNode) {
  const parents = node.getParents()
  return parents.at(-2) ?? node
}
export function $location() {
  const s = $getSelection()
  if (!$isRangeSelection(s)) return
  const block = outer(s.anchor.getNode())
  return {
    start: block.getKey(),
    end: outer(s.focus.getNode()).getKey(),
    key: s.anchor.key,
    offset: s.anchor.offset,
    selected: !s.isCollapsed(),
    layout: block instanceof GridNode ? block.__layout : undefined,
  }
}
export type Location = ReturnType<typeof $location>
export function $applyLayout(kind: LayoutAction, where: Location) {
  const root = $getRoot()
  const start = where && $getNodeByKey(where.start)
  const end = where && $getNodeByKey(where.end)
  const anchor = start?.getParent() === root ? start : root.getLastChild()
  const blank = $isParagraphNode(anchor) && anchor.isEmpty()
  if (kind === 'page' || kind === 'next' || kind === 'continuous') {
    const line = new BreakNode(kind)
    const caret = where && $getNodeByKey(where.key)
    if (blank) anchor.insertBefore(line)
    else if (where && $isTextNode(caret) && caret.getParent()?.getParent() === root) {
      const at = Math.min(where.offset, caret.getTextContentSize())
      caret.select(at, at)
      $insertNodeToNearestRoot(line)
    } else if (anchor) anchor.insertAfter(line)
    else root.append(line)
    const next = line.getNextSibling()
    if ($isElementNode(next)) next.selectStart()
    else line.insertAfter($createParagraphNode()).selectStart()
    return
  }
  const existing = anchor instanceof GridNode ? anchor : null
  let blocks: LexicalNode[] = []
  if (existing) {
    for (const cell of existing.getChildren())
      if (cell instanceof PaneNode) blocks.push(...cell.getChildren())
  } else if (where?.selected && anchor && end && end.getParent() === root) {
    const a = anchor.getIndexWithinParent(),
      b = end.getIndexWithinParent()
    const range = root.getChildren().slice(Math.min(a, b), Math.max(a, b) + 1)
    if (range.every((n) => !(n instanceof GridNode || n instanceof BreakNode))) blocks = range
  }
  if (kind === 'single') {
    if (!existing) return
    for (const child of blocks) existing.insertBefore(child)
    existing.remove()
    if (!blocks.length) root.append($createParagraphNode())
    if ($isElementNode(blocks[0])) blocks[0].selectStart()
    else root.selectEnd()
    return
  }
  const grid = new GridNode(kind)
  const count = kind === 'box' ? 1 : kind === 'three' ? 3 : 2
  const panes = Array.from({ length: count }, () => new PaneNode())
  grid.append(...panes)
  if (existing) existing.insertBefore(grid)
  else if (blocks.length) blocks[0].insertBefore(grid)
  else if (blank) anchor.insertBefore(grid)
  else if (anchor) anchor.insertAfter(grid)
  else root.append(grid)

  // Reflow whole selected paragraphs without copying or serializing rich text.
  const target = kind === 'left' ? 1 : 0
  for (let i = 0; i < blocks.length; i++) {
    const index =
      kind === 'left' || kind === 'right' ? target : Math.floor((i * count) / blocks.length)
    panes[index].append(blocks[i])
  }
  existing?.remove()
  for (const pane of panes) if (!pane.getChildrenSize()) pane.append($createParagraphNode())
  if (!grid.getNextSibling()) grid.insertAfter($createParagraphNode())
  panes[kind === 'right' ? 1 : 0].selectStart()
}
