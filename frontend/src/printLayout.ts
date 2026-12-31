import type { Content, Column, TDocumentDefinitions } from 'pdfmake/interfaces'
import type { PageLayout } from './pageLayout'

export function printLayout(l: PageLayout, margin: number, width: number, logo?: string) {
  const front = l.cover ? 1 : 0
  const head = !!(l.header || l.logo || l.organisation || l.contact)
  const foot = !!(l.footer || l.numbers)
  // Reserve room even when the organisation or contact line wraps on A5.
  const top = head
    ? Math.max(margin, l.organisation || l.contact || l.logo ? (width < 400 ? 134 : 108) : 68)
    : margin
  const bottom = foot ? Math.max(margin, 64) : margin
  const options: Partial<TDocumentDefinitions> = { pageMargins: [margin, top, margin, bottom] }
  if (head)
    options.header = (page) => {
      if (page <= front) return { text: '' }
      const columns: Column[] = []
      if (logo) columns.push({ image: logo, fit: [44, 39], width: 44 })
      if (l.organisation || l.contact)
        columns.push({
          width: '*',
          stack: [
            { text: l.organisation, bold: true, fontSize: width < 400 ? 11 : 13, color: '#17354b' },
            { text: l.contact, fontSize: 8, margin: [0, 3, 0, 0] },
          ],
        })
      if (l.header)
        columns.push({
          text: l.header,
          fontSize: 9,
          width: columns.length ? width * 0.33 : '*',
          alignment: columns.length ? 'right' : 'left',
        })
      return {
        stack: [
          { columns, columnGap: 9 },
          {
            canvas: [
              { type: 'line', x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 1.3, lineColor: l.accent },
            ],
            margin: [0, 8, 0, 0],
          },
        ],
        color: '#405b73',
        lineHeight: 1.05,
        margin: [margin, 20, margin, 0],
      }
    }
  if (foot)
    options.footer = (page, count) => {
      if (page <= front) return { text: '' }
      const columns: Column[] = [{ text: l.footer, width: '*' }]
      if (l.numbers)
        columns.push({
          text: 'Page ' + (page - front) + ' of ' + (count - front),
          alignment: 'right',
          width: 'auto',
        })
      return {
        stack: [
          {
            canvas: [
              { type: 'line', x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.7, lineColor: l.accent },
            ],
            margin: [0, 0, 0, 7],
          },
          { columns, columnGap: 10 },
        ],
        margin: [margin, 10, margin, 0],
        color: '#405b73',
        fontSize: 9,
        lineHeight: 1.05,
      }
    }
  return { top, bottom, options }
}

export function coverContent(l: PageLayout, title: string, width: number, height: number): Content {
  const classic = l.cover === 'classic'
  const text = l.coverTitle || title || 'Untitled document'
  const small = width < 400
  const long = text.length > 60 || l.subtitle.length > 100 || l.byline.length > 60
  const fontSize = Math.min(small ? 26 : 35, Math.max(14, Math.floor(width / (long ? 17 : 12))))
  const lineWidth = classic ? 48 : width
  const pad = (width - lineWidth) / 2
  return {
    stack: [
      {
        canvas: [
          {
            type: 'line',
            x1: pad,
            y1: 0,
            x2: pad + lineWidth,
            y2: 0,
            lineWidth: classic ? 2 : 7,
            lineColor: l.accent,
          },
        ],
      },
      { text, bold: true, fontSize, margin: [0, 22, 0, 0], color: '#142a3c' },
      { text: l.subtitle, fontSize: small ? 11 : 15, color: '#486077', margin: [0, 14, 0, 0] },
      { text: l.byline, fontSize: small ? 10 : 12, bold: true, margin: [0, long ? 15 : 45, 0, 0] },
    ],
    margin: [0, long ? 8 : Math.floor(height * 0.21), 0, 0],
    alignment: classic ? 'center' : 'left',
    lineHeight: 1.1,
    pageBreak: 'after',
  }
}
