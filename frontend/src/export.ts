import type { EditorPreferences } from './editorPreferences'
import type { Content, ContentText } from 'pdfmake/interfaces'
import type { SheetData } from 'write-excel-file'
import type * as Y from 'yjs'
import { columns, rows, colors, calculate, type Palette } from './grid'
import type { FileSession } from './components/useFile'

function pdfContent(title: string, root: HTMLElement): Content[] {
  const result: Content[] = [{ text: title, bold: true, fontSize: 25, margin: [0, 0, 0, 16] }]
  function block(element: HTMLElement, depth = 0, prefix = '') {
    if (element.matches('ol,ul')) {
      Array.from(element.children).forEach((item, i) =>
        block(
          item as HTMLElement,
          depth + 1,
          element.tagName === 'OL' ? String(i + 1) + '.  ' : '•  ',
        ),
      )
      return
    }
    const runs: ContentText[] = []
    const nested: HTMLElement[] = []
    function collect(node: Node) {
      if (node instanceof HTMLElement && node.matches('ol,ul')) {
        nested.push(node)
        return
      }
      if (node.nodeName === 'BR') {
        runs.push({ text: '\n' })
        return
      }
      if (node.nodeType === Node.TEXT_NODE && node.parentElement) {
        const css = getComputedStyle(node.parentElement)
        const lines = css.textDecorationLine
        runs.push({
          text: node.textContent || '',
          // Reading size is personal. Only headings and explicit toolbar
          // formatting override the document's standard 16px (12pt) body.
          fontSize: node.parentElement.closest('h1,h2,h3,[style*="font-size"]')
            ? parseFloat(css.fontSize) * 0.75
            : 12,
          bold: parseInt(css.fontWeight) >= 600,
          italics: css.fontStyle === 'italic',
          decoration: lines.includes('underline')
            ? 'underline'
            : lines.includes('line-through')
              ? 'lineThrough'
              : undefined,
          background: node.parentElement.closest('.highlight') ? '#fff1a4' : undefined,
        })
      } else node.childNodes.forEach(collect)
    }
    collect(element)
    const align = getComputedStyle(element).textAlign
    result.push({
      text: [prefix, ...(runs.length ? runs : [' '])],
      alignment: align === 'center' || align === 'right' || align === 'justify' ? align : 'left',
      margin: [depth * 14, element.matches('h1,h2,h3') ? 10 : 0, 0, 6],
      italics: element.tagName === 'BLOCKQUOTE',
    })
    nested.forEach((child) => block(child, depth))
  }
  Array.from(root.children).forEach((el) => block(el as HTMLElement))
  return result
}
export async function downloadFile(
  file: FileSession,
  name: string,
  pageSize: EditorPreferences['pageSize'],
) {
  const doc = file.provider.doc
  if (file.kind === 'document') {
    const content = pdfContent(
      file.title || 'Untitled document',
      document.querySelector<HTMLElement>('.body')!,
    )
    const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
      import('pdfmake/build/pdfmake'),
      import('pdfmake/build/vfs_fonts'),
    ])
    const output = pdfMake.createPdf(
      {
        content,
        pageSize,
        pageMargins: [48, 50, 48, 50],
        info: { title: name },
        defaultStyle: { lineHeight: 1.3, color: '#152e41' },
      },
      undefined,
      undefined,
      fonts,
    )
    await new Promise<void>((resolve) => output.download(name + '.pdf', resolve))
  } else if (file.kind === 'presentation') {
    const { default: PowerPoint } = await import('pptxgenjs')
    const deck = new PowerPoint()
    deck.layout = 'LAYOUT_WIDE'
    deck.title = name
    deck.author = 'SyncSpace'
    doc
      .getArray<Y.Map<Y.Text | Palette>>('slides')
      .toArray()
      .forEach((item) => {
        const slide = deck.addSlide()
        const [background, color, accent] = colors[item.get('theme') as Palette]
        slide.background = { color: background }
        slide.addShape(deck.ShapeType.rect, {
          x: 0,
          y: 0,
          w: 0.2,
          h: 7.5,
          line: { transparency: 100 },
          fill: { color: accent },
        })
        slide.addText(String(item.get('heading')), {
          x: 0.85,
          y: 0.74,
          w: 11.55,
          h: 1.72,
          fontSize: 38,
          bold: true,
          color,
          fit: 'shrink',
        })
        slide.addText(String(item.get('body')), {
          x: 0.85,
          y: 2.7,
          w: 11.55,
          h: 4.1,
          fontSize: 21,
          color,
          valign: 'top',
          fit: 'shrink',
        })
      })
    await deck.writeFile({ fileName: name + '.pptx' })
  } else {
    const { default: write } = await import('write-excel-file')
    const cells = doc.getMap<string>('cells')
    const styles = doc.getMap<string>('styles')
    const value = calculate(new Map(cells.entries()))
    const data: SheetData = rows.map((n) =>
      columns.map((c) => {
        const addr = c + n,
          raw = cells.get(addr) || '',
          style = styles.get(addr)
        if (!raw && !style) return null
        const result = value(addr)
        const formula = raw.startsWith('=') && typeof result === 'number'
        return {
          type: formula ? 'Formula' : typeof result === 'number' ? Number : String,
          value: formula
            ? raw.slice(1).toUpperCase().replace(/\s+/g, '')
            : typeof result === 'number'
              ? result
              : raw,
          fontWeight: style === 'bold' || style === 'both' ? 'bold' : undefined,
          backgroundColor: style === 'fill' || style === 'both' ? '#BAE6FD' : undefined,
        }
      }),
    )
    await write(data, {
      fileName: name + '.xlsx',
      sheet: 'Sheet 1',
      columns: columns.map(() => ({ width: 18 })),
    })
  }
}
