// With frontend dependencies installed, run node --experimental-strip-types
// --test appearance-colors.test.mjs from this directory on Node 22.12+.
import test from 'node:test'
import assert from 'node:assert/strict'

// The hook module reads this media query when loaded. No DOM is needed for colors().
globalThis.window = { matchMedia: () => ({ matches: false }) }
const { colors, presets, defaults } = await import('../frontend/src/appearance.ts')
delete globalThis.window

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i)
  return hex
    .slice(1)
    .match(/../g)
    .reduce((sum, component, i) => {
      const n = Number.parseInt(component, 16) / 255
      const linear = n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
      return sum + [0.2126, 0.7152, 0.0722][i] * linear
    }, 0)
}

const samples = [
  '#000000',
  '#ffffff',
  '#888888',
  '#333333',
  '#3f3f3f',
  '#00ffff',
  '#ff0000',
  '#00ff00',
  '#0000ff',
  '#777777',
  '#e0e0e0',
  '#ff3256',
]
const palettes = presets.concat(
  samples.flatMap((accent) => samples.map((base) => ({ accent, light: base, dark: base }))),
)
for (const high of [false, true]) {
  for (const dark of [false, true]) {
    const required = high ? 7 : 4.5
    test((dark ? 'Dark' : 'Light') + ' mode text contrast of at least ' + required + ':1', () => {
      for (const palette of palettes) {
        const tokens = colors(palette, dark, high)
        function check(text, background) {
          const a = luminance(tokens[text]),
            b = luminance(tokens[background])
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
          assert.ok(ratio >= required, JSON.stringify({ palette, text, background, ratio }))
        }
        for (const bg of ['--base', '--subtle', '--panel', '--tint', '--hover']) {
          for (const fg of ['--text', '--brand', '--muted', '--placeholder', '--alert'])
            check(fg, bg)
        }
        check('--on-sky', '--sky')
        check('--on-sky', '--sky-hover')
      }
    })
  }
}

test('Custom themes use a black caret for white accents or dark mode', () => {
  for (const accent of [...presets.map((p) => p.accent), '#13B9E7', '#ffffff', '#FFFFFF']) {
    const palette = { ...presets[0], id: 'custom-test', accent }
    const light = colors(palette, false, false)
    assert.equal(light['--caret'], accent.toLowerCase() === '#ffffff' ? '#000000' : accent)
    for (const high of [false, true]) {
      assert.equal(colors(palette, true, high)['--caret'], '#000000')
    }
    const contrast = colors(palette, false, true)
    assert.equal(
      contrast['--caret'],
      accent.toLowerCase() === '#ffffff' ? '#000000' : contrast['--sky'],
    )
  }
})

test('Neutral is the default and uses the requested colours in both modes', () => {
  assert.equal(defaults.theme, 'neutral')
  const neutral = presets.find((p) => p.id === defaults.theme)
  for (const [dark, base, panel, text, muted, line, accent, buttonText] of [
    [false, '#f3f4f6', '#ffffff', '#1f2937', '#4b5563', '#e5e7eb', '#2563eb', '#ffffff'],
    [true, '#121212', '#1e1e1e', '#e5e7eb', '#9ca3af', '#2e2e2e', '#60a5fa', '#111827'],
  ]) {
    const tokens = colors(neutral, dark, false)
    const expected = {
      '--base': base,
      '--panel': panel,
      '--text': text,
      '--muted': muted,
      '--line': line,
      '--brand': accent,
      '--sky': accent,
      '--caret': accent,
      '--on-sky': buttonText,
    }
    for (const [key, value] of Object.entries(expected)) assert.equal(tokens[key], value)
  }
})
