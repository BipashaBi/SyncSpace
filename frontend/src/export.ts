import { paperSizes, printMarginMM, type EditorPreferences } from './editorPreferences'
import { pageLayout, type PageLayout } from './pageLayout'
import { printLayout, coverContent } from './printLayout'
import type { Column, Content, ContentText } from 'pdfmake/interfaces'
import type { SheetData } from 'write-excel-file'
import type * as Y from 'yjs'
import { columns, rows, colors, calculate, type Palette } from './grid'
import type { FileSession } from './components/useFile'
import { alignment, defaultInk, rgbToHex, titleStyle } from './formatting'

function points(length: string) {
  return (parseFloat(length) * 72) / (length.endsWith('mm') ? 25.4 : 1)
}

async function waitForPictures(root: HTMLElement, logo: string) {
  const start = Date.now()
  while (
    root.querySelector('.doc-image:not(:has(img))') ||
    (logo && !document.querySelector('.running-header img'))
  ) {
    if (Date.now() - start > 10000 || root.querySelector('.doc-image button'))
      throw Error('Image unavailable')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  await Promise.all(
    Array.from(
      document.querySelectorAll<HTMLImageElement>('.body .doc-image img,.running-header img'),
      (img) => img.decode(),
    ),
  )
}

function pdfContent(
  title: string,
  root: HTMLElement,
  format: Y.Map<string>,
  pageSize: EditorPreferences['pageSize'],
  margin: number,
  layout: PageLayout,
) {
  const paper = paperSizes[pageSize]
  const width = points(paper.width) - margin * 2 - 1
  const logo = layout.logo
    ? document.querySelector<HTMLImageElement>('.running-header img')?.src
    : undefined
  if (layout.logo && !logo?.startsWith('data:image/')) throw Error('Image unavailable')
  const { top, bottom, options } = printLayout(layout, margin, width, logo)
  const height = points(paper.height) - top - bottom - 1
  const images: Record<string, string> = {}
  const imageNames = new Map<string, string>()

  const result: Content[] = []
  if (layout.cover) result.push(coverContent(layout, title, width, height))
  if (title.trim() && (!layout.cover || (layout.coverTitle && layout.coverTitle !== title))) {
    const style = titleStyle(format)
    result.push({
      text: title,
      bold: true,
      fontSize: 25,
      margin: [0, 0, 0, 16],
      color: style.color ?? defaultInk,
      alignment: style.textAlign,
    })
  }
  function block(
    element: HTMLElement,
    depth = 0,
    prefix = '',
    target = result,
    columns = 0,
    room = width,
  ) {
    if (element.matches('.section-break')) {
      if (element.dataset.break === 'continuous') {
        target.push({
          canvas: [
            { type: 'line', x1: 0, y1: 0, x2: room, y2: 0, lineWidth: 1, lineColor: layout.accent },
          ],
          margin: [0, 10, 0, 14],
        })
      } else if (target.length && !(target.length === 1 && layout.cover)) {
        target.push({ text: '', pageBreak: 'before', fontSize: 1 })
      }
      return
    }
    if (element.matches('.page-grid')) {
      const kind = element.dataset.layout
      const panes = Array.from(element.children)
      const gap = 14
      const free = room - gap * (panes.length - 1)
      const items: Column[] = panes.map((pane, index) => {
        const boxed =
          kind === 'box' || (kind === 'left' && index === 0) || (kind === 'right' && index === 1)
        const size =
          free * (kind === 'left' || kind === 'right' ? (boxed ? 1 / 3 : 2 / 3) : 1 / panes.length)
        const stack: Content[] = []
        flow(pane, stack, boxed ? size - 19 : size, 0)
        if (!boxed) return { stack, width: size }
        return {
          width: size,
          table: { widths: ['*'], body: [[{ stack, fillColor: '#eef7fc' }]] },
          layout: {
            hLineWidth: () => 0,
            vLineWidth: (i: number) => (i === 0 ? 2 : 0),
            vLineColor: () => layout.accent,
            paddingTop: () => 7,
            paddingBottom: () => 7,
            paddingLeft: () => 8,
            paddingRight: () => 8,
          },
        }
      })
      target.push({ columns: items, columnGap: gap, margin: [0, 6, 0, 12] })
      return
    }
    const table = element instanceof HTMLTableElement ? element : element.querySelector('table')
    if (table && !columns) {
      const rows = Array.from(table.rows)
      const width = Math.max(0, ...rows.map((row) => row.cells.length))
      if (!width) return
      const body = rows.map((row) =>
        Array.from({ length: width }, (_, index) => {
          const cell = row.cells[index]
          const stack: Content[] = []
          if (cell) flow(cell, stack, Math.max(6, (room - 0.6) / width - 9), width)
          return {
            stack: stack.length ? stack : [' '],
            fillColor: cell?.tagName === 'TH' ? '#def1fc' : undefined,
          }
        }),
      )
      target.push({
        table: {
          body,
          widths: Array(width).fill('*'),
          headerRows:
            rows.length > 1 && Array.from(rows[0].cells).every((cell) => cell.tagName === 'TH')
              ? 1
              : 0,
        },
        layout: {
          hLineColor: () => '#a4bfd2',
          vLineColor: () => '#a4bfd2',
          hLineWidth: () => 0.6,
          vLineWidth: () => 0.6,
          paddingTop: () => 4,
          paddingBottom: () => 4,
        },
        margin: [0, 4, 0, 10],
      })
      return
    }
    if (element.matches('ol,ul')) {
      Array.from(element.children).forEach((item, i) =>
        block(
          item as HTMLElement,
          depth + 1,
          element.tagName === 'OL' ? String(i + 1) + '.  ' : '•  ',
          target,
          columns,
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
        // Printed paper is always white. Keep explicit toolbar colours, but
        // never copy the light text of a dark workspace into the PDF.
        const ink = node.parentElement.closest<HTMLElement>('[style*="color:"]')
        const printColor = ink?.style.color ? rgbToHex(ink.style.color) : undefined
        runs.push({
          text: node.textContent || '',
          color: printColor ?? (element.matches('blockquote') ? '#4b5563' : defaultInk),
          // Reading size is personal. Only headings and explicit toolbar
          // formatting override the document's standard 16px (12pt) body.
          fontSize: node.parentElement.closest('h1,h2,h3,[style*="font-size"]')
            ? parseFloat(css.fontSize) * 0.75
            : columns
              ? columns > 5
                ? 9
                : 11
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
    target.push({
      text: [prefix, ...(runs.length ? runs : [' '])],
      alignment: alignment(align),
      margin: [
        depth * 14,
        element.matches('h1,h2,h3') ? 10 : 0,
        0,
        columns && !element.nextElementSibling ? 0 : 6,
      ],
      italics: element.tagName === 'BLOCKQUOTE',
    })
    nested.forEach((child) => block(child, depth, '', target, columns))
  }
  function flow(parent: Element, target: Content[], room: number, cols: number) {
    const elements = Array.from(parent.children) as HTMLElement[]
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i]
      if (!el.matches('.doc-image')) {
        if (
          i > 0 &&
          i === elements.length - 1 &&
          el.matches('p') &&
          !el.textContent &&
          elements[i - 1].matches('.doc-image,.page-grid')
        )
          continue
        block(el, 0, '', target, cols, room)
        continue
      }
      const img = el.querySelector('img')
      if (!img?.naturalWidth || !/^data:image\/(png|jpeg);base64,/.test(img.src))
        throw Error('Image unavailable')
      const id = imageNames.get(img.src) ?? 'image' + imageNames.size
      images[id] = img.src
      imageNames.set(img.src, id)
      const align = alignment(el.dataset.align)
      const caption = el.querySelector('figcaption')?.textContent
      const imageWidth = (room * Number(el.dataset.width)) / 100
      const next = elements[i + 1]
      // Keep a following paragraph beside a floated image. Long captions use
      // the full column so that the image and its label always fit on a page.
      const wrap =
        !cols &&
        room >= 200 &&
        el.dataset.wrap === 'true' &&
        next?.matches('p') &&
        next.textContent?.trim() &&
        (!caption || (imageWidth >= 90 && caption.length <= 90))
      const stack: Content[] = [
        {
          image: id,
          fit: [imageWidth, Math.min(cols ? height * 0.42 : height, height - (caption ? 155 : 20))],
          alignment: align,
        },
      ]
      if (caption)
        stack.push({
          text: caption,
          alignment: wrap ? 'center' : align,
          margin: [0, 4, 0, 0],
          fontSize: 10,
          color: '#44556b',
        })
      const figure = {
        stack,
        unbreakable: !cols && (!caption || caption.length < 80 || room > 310),
        margin: [0, 3, 0, 10] as [number, number, number, number],
      }
      if (wrap) {
        const paragraph: Content[] = []
        block(next, 0, '', paragraph)
        const picture = { ...figure, width: imageWidth }
        const text = { stack: paragraph, width: '*' as const }
        target.push({
          columns: align === 'right' ? [text, picture] : [picture, text],
          columnGap: 12,
        })
        i++
      } else target.push(figure)
    }
  }
  flow(root, result, width, 0)
  return { content: result, images, options }
}
export async function downloadFile(
  file: FileSession,
  name: string,
  pageSize: EditorPreferences['pageSize'],
  printTab: Window | null = null,
) {
  const doc = file.provider.doc
  if (file.kind === 'document') {
    const root = document.querySelector<HTMLElement>('.body')!
    const margin = (printMarginMM(pageSize) * 72) / 25.4
    const layout = pageLayout(doc)
    await waitForPictures(root, layout.logo)
    const { content, images, options } = pdfContent(
      file.heading,
      root,
      doc.getMap<string>('titleFormat'),
      pageSize,
      margin,
      layout,
    )
    const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
      import('pdfmake/build/pdfmake'),
      import('pdfmake/build/vfs_fonts'),
    ])
    const output = pdfMake.createPdf(
      {
        content,
        images,
        pageSize,
        ...options,
        info: { title: name },
        defaultStyle: { lineHeight: 1.3, color: defaultInk },
      },
      undefined,
      undefined,
      fonts,
    )
    if (printTab) {
      // A PDF has its own pages. The browser cannot inject the current web
      // address, link fragment, date or app chrome into those pages.
      const blob = await new Promise<Blob>((resolve) =>
        output.getBlob(resolve, { autoPrint: true }),
      )
      if (printTab.closed) return
      const url = URL.createObjectURL(blob)
      printTab.location.replace(url)
      window.setTimeout(() => URL.revokeObjectURL(url), 120000)
    } else {
      await new Promise<void>((resolve) => output.download(name + '.pdf', resolve))
    }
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
