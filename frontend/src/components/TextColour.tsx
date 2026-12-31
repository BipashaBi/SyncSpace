import { Check, Pipette, Type, ChevronDown, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { defaultInk, hexColour, rgbToHex } from '../formatting'
import '../textColour.css'

// Keep rows in visual order, from neutrals through tints to deep shades.
const swatches = [
  ['Black', '#000000'],
  ['Ink', defaultInk],
  ['Slate', '#475569'],
  ['Grey', '#64748b'],
  ['Silver', '#94a3b8'],
  ['Mist', '#cbd5e1'],
  ['White', '#ffffff'],
  ['Blush', '#fecdd3'],
  ['Peach', '#fed7aa'],
  ['Lemon', '#fde68a'],
  ['Mint', '#a7f3d0'],
  ['Ice', '#bae6fd'],
  ['Periwinkle', '#c7d2fe'],
  ['Lilac', '#e9d5ff'],
  ['Rose', '#fb7185'],
  ['Orange', '#fb923c'],
  ['Gold', '#facc15'],
  ['Jade', '#34d399'],
  ['Sky blue', '#38bdf8'],
  ['Cornflower', '#818cf8'],
  ['Orchid', '#c084fc'],
  ['Red', '#dc2626'],
  ['Rust', '#c2410c'],
  ['Ochre', '#a16207'],
  ['Teal', '#047857'],
  ['Ocean', '#0369a1'],
  ['Blue', '#2563eb'],
  ['Violet', '#7c3aed'],
  ['Burgundy', '#881337'],
  ['Chestnut', '#7c2d12'],
  ['Bronze', '#713f12'],
  ['Forest', '#064e3b'],
  ['Petrol', '#0c4a6e'],
  ['Navy', '#1e3a8a'],
  ['Plum', '#581c87'],
]

type Dropper = new () => { open(): Promise<{ sRGBHex: string }> }
type Props = { label: string; value?: string; onChange: (value: string | null) => void }

export default function TextColour({ label, value, onChange }: Props) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [swatchIndex, setSwatchIndex] = useState(0)
  const [sampling, setSampling] = useState(false)
  const [hex, setHex] = useState(defaultInk)
  const valid = hexColour.test(hex)
  const selected = value?.toLowerCase() || defaultInk

  // Render outside the horizontally scrolling toolbar, including at mobile widths.
  useLayoutEffect(() => {
    if (!open) return
    function place() {
      const box = panel.current!
      const anchor = trigger.current!.getBoundingClientRect()
      const left = anchor.left + (anchor.width - box.offsetWidth) / 2
      box.style.left = Math.max(8, Math.min(left, innerWidth - box.offsetWidth - 8)) + 'px'
      box.style.top =
        Math.max(8, Math.min(anchor.bottom + 9, innerHeight - box.offsetHeight - 8)) + 'px'
    }
    function dismiss(e: Event) {
      const target = e.target as Node
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false)
    }
    place()
    if (trigger.current === document.activeElement) panel.current?.querySelector('button')?.focus()
    window.addEventListener('resize', place)
    document.addEventListener('scroll', place, true)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, true)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])

  function choose(color: string | null) {
    if (color !== null && !hexColour.test(color)) return
    setOpen(false)
    setSampling(false)
    onChange(color?.toLowerCase() ?? null)
  }

  useEffect(() => {
    if (!open && !sampling) return
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (panel.current?.contains(document.activeElement)) trigger.current?.focus()
      setOpen(false)
      setSampling(false)
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  }, [open, sampling])

  // On browsers without screen sampling, let a tap copy another text colour
  // on the sheet. Suppress the tap's normal change to the editor selection.
  useEffect(() => {
    if (!sampling) return
    function sample(event: PointerEvent) {
      const el = event.target
      if (!(el instanceof Element) || el.closest('.colour-sampling')) return
      setSampling(false)
      if (!el.closest('.paper')) return
      event.preventDefault()
      event.stopPropagation()
      const color = rgbToHex(getComputedStyle(el).color)
      if (color) onChange(color)
    }
    document.addEventListener('pointerdown', sample, true)
    return () => document.removeEventListener('pointerdown', sample, true)
  }, [sampling, onChange])

  async function pick() {
    const Dropper = (window as Window & { EyeDropper?: Dropper }).EyeDropper
    if (Dropper) {
      try {
        const { sRGBHex } = await new Dropper().open()
        if (trigger.current) choose(sRGBHex)
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    setOpen(false)
    setSampling(true)
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="colour-trigger"
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        onClick={() => {
          setSwatchIndex(
            Math.max(
              0,
              swatches.findIndex(([, code]) => code === selected),
            ),
          )
          setHex(selected)
          setOpen(!open)
          setSampling(false)
        }}
      >
        <span style={{ borderColor: value || 'var(--text)' }}>
          <Type />
        </span>
        <ChevronDown />
      </button>
      {open &&
        createPortal(
          <div ref={panel} role="dialog" aria-label={label} className="colour-picker" id={id}>
            <div className="colour-header">
              <strong>{label}</strong>
              <button type="button" onClick={() => choose(null)}>
                Automatic
              </button>
            </div>
            <div className="colour-grid" role="group" aria-label="Preset colours">
              {swatches.map(([name, color], index) => (
                <button
                  key={color}
                  type="button"
                  title={name + ' · ' + color.toUpperCase()}
                  aria-label={name}
                  aria-pressed={color === selected}
                  tabIndex={index === swatchIndex ? 0 : -1}
                  onKeyDown={(event) => {
                    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
                      event.key
                    ]
                    if (!step) return
                    event.preventDefault()
                    const next = (index + step + swatches.length) % swatches.length
                    setSwatchIndex(next)
                    const buttons = event.currentTarget.parentElement!.querySelectorAll('button')
                    buttons[next].focus()
                  }}
                  onClick={() => choose(color)}
                  style={{ backgroundColor: color }}
                >
                  {color === selected && <Check size={15} strokeWidth={3} />}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (valid) choose(hex)
              }}
            >
              <input
                type="color"
                aria-label="Custom colour"
                title="Custom colour"
                value={valid ? hex : selected}
                onChange={(e) => setHex(e.target.value)}
              />
              <input
                type="text"
                spellCheck={false}
                autoComplete="off"
                aria-label="Hex colour"
                value={hex}
                maxLength={7}
                aria-invalid={!valid}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setHex(e.target.value.replace(/^(?!#)/, '#'))}
              />
              <button type="submit" disabled={!valid}>
                Apply
              </button>
            </form>
            <button type="button" className="dropper" onClick={pick}>
              <Pipette size={16} />
              Eyedropper
            </button>
          </div>,
          document.body,
        )}
      {sampling &&
        createPortal(
          <div className="colour-sampling" role="status">
            <Pipette size={16} />
            Tap text on the page to copy its colour.
            <button type="button" aria-label="Cancel eyedropper" onClick={() => setSampling(false)}>
              <X size={16} />
            </button>
          </div>,
          document.body,
        )}
    </>
  )
}
