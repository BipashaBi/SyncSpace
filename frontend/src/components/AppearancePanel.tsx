import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { neutral, neutralColors } from '../neutral'
import { Check } from 'lucide-react'
import {
  activePalette,
  colors,
  defaults,
  presets,
  useAppearance,
  useDark,
  type Appearance,
  type Palette,
} from '../appearance'

function Choices<T extends string>({
  label,
  items,
  selected,
  choose,
}: {
  label: string
  items: readonly T[]
  selected: T
  choose: (value: T) => void
}) {
  return (
    <div className="choice-bar" role="group" aria-label={label}>
      {items.map((item) => (
        <button
          type="button"
          key={item}
          aria-pressed={item === selected}
          onClick={() => choose(item)}
        >
          {item[0].toUpperCase() + item.slice(1)}
        </button>
      ))}
    </div>
  )
}

function Landscape({ palette, dark }: { palette: Palette; dark: boolean }) {
  return (
    <svg
      className="landscape"
      viewBox="0 0 180 74"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      style={
        {
          '--hue': palette.id === neutral.id ? neutralColors(dark)['--sky'] : palette.accent,
          '--ground': dark ? palette.dark : palette.light,
        } as CSSProperties
      }
    >
      <circle cx="128" cy="23" r="12" fill="#fff" opacity=".95" />
      {dark && (
        <>
          <circle cx="132" cy="19" r="10" fill="var(--twilight)" />
          <path stroke="white" opacity=".8" d="M29 14h2m17 11h2m16-17h2m18 13h2m73-9h2" />
        </>
      )}
      <path className="ridge" d="M0 41 Q18 42 42 30 T90 33 T137 31 T180 23 V74H0Z" />
      <path className="hills" d="M0 31 C36 27 53 60 104 47 S151 29 180 36 V74H0Z" />
      <path className="dunes" d="M0 53 C48 27 116 74 180 43 V74H0Z" />
      <path className="valley" d="M0 56 Q40 72 100 57 T180 56 V74H0Z" />
    </svg>
  )
}

type Draft = { original?: Palette; initial: Palette }
const fields = [
  ['accent', 'Accent'],
  ['light', 'Light background'],
  ['dark', 'Dark background'],
] as const
const hex = /^#[0-9a-f]{6}$/i
function PaletteEditor({
  draft,
  prefs,
  dark,
  close,
  save,
  remove,
}: {
  draft: Draft
  prefs: Appearance
  dark: boolean
  close: () => void
  save: (palette: Palette) => void
  remove: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(draft.initial)
  const [mode, setMode] = useState<'dark' | 'light'>(dark ? 'dark' : 'light')
  const [deleting, setDeleting] = useState(false)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  const name = value.name.trim()
  const changed =
    draft.original &&
    !prefs.custom.includes(draft.original) &&
    JSON.stringify(draft.original) !== JSON.stringify(prefs.custom.find((c) => c.id === value.id))
  const taken =
    name.toLowerCase() !== draft.original?.name.toLowerCase() &&
    [...presets, ...prefs.custom].some((p) => p.name.toLowerCase() === name.toLowerCase())
  const invalid = fields.some(([field]) => !hex.test(value[field]))
  const error = changed
    ? 'This theme changed elsewhere. Close this window and reopen the theme.'
    : !draft.original && prefs.custom.length >= 8
      ? 'You can save up to 8 custom themes.'
      : taken
        ? 'Choose a different name. This one is in use.'
        : invalid
          ? 'Enter a six-digit hex color, such as #2563EB.'
          : ''
  const preview = colors(invalid ? draft.initial : value, mode === 'dark', prefs.contrast)
  const adjusted = !invalid && preview['--base'].toLowerCase() !== value[mode].toLowerCase()
  return (
    <dialog className="palette-editor" ref={ref} aria-labelledby="palette-title" onCancel={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (name && !error && !deleting) save({ ...value, name })
        }}
      >
        <h3 id="palette-title">{draft.original ? 'Edit theme' : 'Create theme'}</h3>
        <label>
          Theme name
          <input
            required
            autoFocus
            maxLength={32}
            value={value.name}
            onChange={(e) => setValue({ ...value, name: e.target.value })}
          />
        </label>
        <div className="preview-top">
          <strong>Live preview</strong>
          <Choices
            label="Preview mode"
            items={['light', 'dark'] as const}
            selected={mode}
            choose={setMode}
          />
        </div>
        <div className="palette-demo" style={preview as CSSProperties} aria-hidden="true">
          <div>
            <strong>My workspace</strong>
            <span>New file</span>
          </div>
          <div>
            <b>Meeting notes</b>
            <small>Today</small>
          </div>
        </div>
        {fields.map(([field, label]) => (
          <div className="paint-row" key={field}>
            <label htmlFor={'hex-' + field}>{label}</label>
            <input
              type="color"
              aria-label={label + ' picker'}
              value={hex.test(value[field]) ? value[field] : draft.initial[field]}
              onChange={(e) => setValue({ ...value, [field]: e.target.value })}
            />
            <input
              id={'hex-' + field}
              aria-invalid={!hex.test(value[field])}
              type="text"
              maxLength={7}
              autoComplete="off"
              spellCheck={false}
              value={value[field]}
              onChange={(e) => setValue({ ...value, [field]: e.target.value })}
            />
          </div>
        ))}
        <p role="status">
          {error ||
            (adjusted
              ? 'The preview adjusts this background for readability.'
              : 'Text and control colors adapt for readability.')}
        </p>
        {deleting ? (
          <div className="confirm-delete">
            <p>Delete “{draft.original?.name}”? This cannot be undone.</p>
            <div className="palette-actions">
              <button className="secondary" type="button" onClick={() => setDeleting(false)}>
                Keep theme
              </button>
              <button
                className="secondary danger"
                type="button"
                disabled={!!changed}
                onClick={remove}
              >
                Delete theme
              </button>
            </div>
          </div>
        ) : (
          <div className="palette-actions">
            {draft.original && (
              <button
                className="text-action danger"
                type="button"
                disabled={!!changed}
                onClick={() => setDeleting(true)}
              >
                Delete
              </button>
            )}
            <button className="secondary" type="button" onClick={close}>
              Cancel
            </button>
            <button className="primary" disabled={!name || !!error} type="submit">
              Save and use
            </button>
          </div>
        )}
      </form>
    </dialog>
  )
}

export default function AppearancePanel() {
  const { prefs, status, change, retry } = useAppearance()
  const [draft, setDraft] = useState<Draft | null>(null)
  const dark = useDark(prefs.mode)
  const active = activePalette(prefs)
  if (status === 'loading')
    return (
      <div className="settings-card" role="status">
        Loading appearance…
      </div>
    )
  if (status === 'unavailable' || status === 'conflict')
    return (
      <div className="settings-card" role="alert">
        {status === 'conflict'
          ? 'Your appearance changed in another session. Reload those settings to continue.'
          : 'Could not load your appearance settings.'}
        <button className="secondary" onClick={retry}>
          {status === 'conflict' ? 'Reload settings' : 'Try again'}
        </button>
      </div>
    )
  function create() {
    const id =
      'custom-' +
      Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('')
    const accent = active.id === neutral.id ? neutralColors(dark)['--sky'] : active.accent
    setDraft({ initial: { ...active, accent, name: '', id } })
  }
  function save(p: Palette) {
    const custom = draft?.original
      ? prefs.custom.map((item) => (item.id === p.id ? p : item))
      : [...prefs.custom, p]
    change({ theme: p.id, custom })
    setDraft(null)
  }
  function remove() {
    const id = draft?.original?.id
    change({
      theme: prefs.theme === id ? defaults.theme : prefs.theme,
      custom: prefs.custom.filter((p) => p.id !== id),
    })
    setDraft(null)
  }
  function tile(p: Palette) {
    const selected = p.id === prefs.theme
    return (
      <button
        key={p.id}
        className="theme-tile"
        aria-pressed={selected}
        title={p.name}
        onClick={() => change({ theme: p.id })}
      >
        <Landscape palette={p} dark={dark} />
        <span>
          <b>{p.name}</b>
          <i>{selected && <Check size={13} />}</i>
        </span>
      </button>
    )
  }
  return (
    <>
      <div className="sync-note" role="status">
        {status === 'failed' ? (
          <>
            Changes haven’t saved. <button onClick={retry}>Retry</button>
          </>
        ) : status === 'saving' ? (
          'Saving…'
        ) : (
          'Saved to account'
        )}
      </div>
      <div className="settings-card appearance-card">
        <div className="appearance-row">
          <div>
            <h3>Color mode</h3>
            <p>System follows your device.</p>
          </div>
          <Choices
            label="Color mode"
            items={['light', 'dark', 'system'] as const}
            selected={prefs.mode}
            choose={(mode) => change({ mode })}
          />
        </div>
        <div className="theme-collection">
          <div className="theme-heading">
            <h3>Themes</h3>
            <button className="secondary" onClick={create} disabled={prefs.custom.length >= 8}>
              Create theme
            </button>
          </div>
          <div className="tile-grid">{presets.map(tile)}</div>
          {prefs.custom.length > 0 && (
            <>
              <div className="theme-heading">
                <h3>My themes</h3>
                {prefs.custom.includes(active) && (
                  <button
                    className="secondary"
                    onClick={() => setDraft({ original: active, initial: active })}
                  >
                    Edit theme
                  </button>
                )}
              </div>
              <div className="tile-grid">{prefs.custom.map(tile)}</div>
              <p>{prefs.custom.length} of 8 saved. Select a custom theme to edit or delete it.</p>
            </>
          )}
        </div>
        {draft && (
          <PaletteEditor
            draft={draft}
            prefs={prefs}
            dark={dark}
            close={() => setDraft(null)}
            save={save}
            remove={remove}
          />
        )}
      </div>
      <div className="settings-card appearance-card">
        <h3>Interface</h3>
        <div className="appearance-row">
          <label htmlFor="ui-font">Font</label>
          <select
            id="ui-font"
            value={prefs.font}
            onChange={(e) => change({ font: e.target.value as Appearance['font'] })}
          >
            <option value="inter">Inter</option>
            <option value="system">System font</option>
            <option value="serif">Serif</option>
            <option value="mono">Monospace</option>
          </select>
        </div>
        <div className="appearance-row">
          <strong>Text size</strong>
          <Choices
            label="Text size"
            items={['small', 'standard', 'large'] as const}
            selected={prefs.size}
            choose={(size) => change({ size })}
          />
        </div>
        <div className="appearance-row">
          <strong>Spacing</strong>
          <Choices
            label="Spacing"
            items={['compact', 'comfortable'] as const}
            selected={prefs.density}
            choose={(density) => change({ density })}
          />
        </div>
      </div>
      <div className="settings-card appearance-card">
        <h3>Accessibility</h3>
        {(
          [
            ['contrast', 'Higher contrast', 'Make text and borders stand out.'],
            ['motion', 'Reduce motion', 'Minimize animations and transitions.'],
          ] as const
        ).map(([key, label, hint]) => (
          <div key={key} className="appearance-row switch-row">
            <div>
              <strong>{label}</strong>
              <p>{hint}</p>
            </div>
            <button
              role="switch"
              className="pref-switch"
              aria-label={label}
              aria-checked={prefs[key]}
              onClick={() => change({ [key]: !prefs[key] })}
            />
          </div>
        ))}
      </div>
      <div className="settings-card appearance-card">
        <div className="appearance-row">
          <div>
            <strong>Restore defaults</strong>
            <p>Return to Neutral and system mode. Your custom themes stay saved.</p>
          </div>
          <button
            className="secondary"
            onClick={() => change({ ...defaults, custom: prefs.custom })}
          >
            Reset appearance
          </button>
        </div>
      </div>
    </>
  )
}
