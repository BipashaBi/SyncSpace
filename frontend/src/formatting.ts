import type { Map as SharedMap } from 'yjs'

export const alignmentOrder = ['left', 'right', 'center', 'justify'] as const
export type Alignment = (typeof alignmentOrder)[number]
export function alignment(value?: string) {
  return alignmentOrder.find((name) => name === value) ?? 'left'
}

export const hexColour = /^#[0-9a-f]{6}$/i
export const defaultInk = '#182b3a'

export function titleStyle(format: SharedMap<string>) {
  const color = format.get('color')
  return {
    color: color && hexColour.test(color) ? color : undefined,
    textAlign: alignment(format.get('align')),
  }
}

// Computed colours on the white page are opaque sRGB. Use the same six-digit
// representation for the colour picker, collaboration and PDF output.
export function rgbToHex(rgb: string) {
  const parts = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(rgb)
  return parts
    ? '#' +
        parts
          .slice(1)
          .map((n) => Number(n).toString(16).padStart(2, '0'))
          .join('')
    : undefined
}
