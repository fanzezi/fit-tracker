// Makes the light theme follow the chosen accent colour (Profile → Appearance).
//
// The light theme is built in green: its background, surfaces, borders, grey text, shadows, the dashboard banner and
// the leaf artwork are all tinted green. For every other accent this script turns those colours to the accent's hue
// (same lightness and saturation; the hue moves to the accent's, keeping a little of how far each colour leans from
// the green accent, so yellow-green leaves don't turn pink next to an orange accent), checks that text
// stays readable, and writes:
//   - public/theme/<accent>/*.svg   recoloured copies of the artwork (yellows, like the sun, are kept)
//   - the block between the "generated" markers in src/styles.scss
//
// Run from the frontend folder after changing a light colour or an accent:  node scripts/tint-light-theme.mjs

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

/** The light theme's own green accent; everything is rotated relative to it. */
const GREEN_ACCENT = '#15803d';

/** The hue each light accent tints the theme with (mostly its accent-from in styles.scss). Green is the theme's own, so it needs nothing. */
const ACCENTS = {
  rose: '#be123c',
  ocean: '#1d4ed8',
  violet: '#6d28d9',
  sunset: '#d97706', // amber: pale tints of the accent's own red-orange read as pink
  berry: '#be185d',
};

/** Light theme colours as in styles.scss :root[data-theme='light'], plus the banner. */
const BASE = {
  '--background': '#edf5ea',
  '--surface-2': '#eff6ec',
  '--surface-3': '#dcead9',
  '--border': '#d0e0ce',
  '--text': '#12261a',
  '--muted': '#4a6051',
  '--placeholder': '#5c7263',
  '--faint': '#7c9282',
  '--ring-track': '#dcead9',
  '--hero-from': '#14532d',
  '--hero-to': '#2f8a52',
  '--hero-ink': '#dcf1d9',
};

/** Colours kept as bare channels, for see-through use: rgb(var(--x) / 0.5). */
const BASE_RGB = {
  '--bar-rgb': '#f8fcf6',
  '--backdrop-rgb': '#10281a',
  '--shadow-rgb': '#14532d',
  '--hero-from-rgb': '#14532d',
};

/** [foreground, background, minimum ratio]: what must stay readable. The first colour is darkened until it passes. */
const CHECKS = [
  ['--text', '--background', 7],
  ['--muted', '--background', 4.5],
  ['--muted', '--surface-2', 4.5],
  ['--muted', '--surface-3', 4.5],
  ['--muted', '#ffffff', 4.5],
  ['--placeholder', '#ffffff', 4.5],
  ['--hero-from', '#ffffff', 7], // white greeting text on the banner
];

const ART = ['sprig.svg', 'sprig-left.svg', 'hero.svg'];

// ---- colour maths ----
const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => '#' + rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('');

function toHsl(hex) {
  const [r, g, b] = toRgb(hex).map((c) => c / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function fromHsl([h, s, l]) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return toHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

/** How much of a colour's lean away from the accent hue is kept when it moves to another accent. */
const KEEP_LEAN = 0.15;

/** Moves a colour from around the green accent's hue to around the target hue. */
const retint = (hex, targetHue) => {
  const [h, s, l] = toHsl(hex);
  let lean = h - toHsl(GREEN_ACCENT)[0];
  if (lean > 180) lean -= 360;
  if (lean < -180) lean += 360;
  return fromHsl([(targetHue + lean * KEEP_LEAN + 360) % 360, s, l]);
};

const luminance = (hex) => {
  const [r, g, b] = toRgb(hex).map((c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const darken = (hex) => {
  const [h, s, l] = toHsl(hex);
  return fromHsl([h, s, Math.max(0, l - 0.01)]);
};

/** Greens and yellow-greens in the artwork turn; the sun's yellows and anything grey stay. */
const isGreenish = (hex) => {
  const [h, s] = toHsl(hex);
  return s > 0.08 && h >= 60 && h <= 180;
};

// ---- build ----
let scss = '';
const report = [];

for (const [name, accent] of Object.entries(ACCENTS)) {
  const turn = toHsl(accent)[0]; // the hue everything moves to
  const vars = Object.fromEntries(Object.entries(BASE).map(([k, v]) => [k, retint(v, turn)]));
  const value = (key) => (key.startsWith('#') ? key : vars[key]);

  for (const [fg, bg, min] of CHECKS) {
    let steps = 0;
    while (contrast(value(fg), value(bg)) < min && steps++ < 60) vars[fg] = darken(vars[fg]);
    report.push(`${name.padEnd(7)} ${fg} on ${bg}: ${contrast(value(fg), value(bg)).toFixed(2)} (min ${min})${steps ? `, darkened ${steps}%` : ''}`);
  }

  const rgbVars = Object.entries(BASE_RGB).map(([k, v]) => [k, toRgb(k === '--hero-from-rgb' ? vars['--hero-from'] : retint(v, turn)).join(' ')]);

  mkdirSync(`public/theme/${name}`, { recursive: true });
  const art = {}; // file → its address, with a fingerprint so browsers never keep showing an old colouring
  for (const file of ART) {
    const svg = readFileSync(`public/theme/${file}`, 'utf8').replace(/#[0-9a-fA-F]{6}\b/g, (hex) => (isGreenish(hex) ? retint(hex, turn) : hex));
    writeFileSync(`public/theme/${name}/${file}`, svg);
    art[file] = `/theme/${name}/${file}?v=${createHash('sha256').update(svg).digest('hex').slice(0, 8)}`;
  }

  scss += `:root[data-theme='light'][data-accent='${name}'] {\n`;
  for (const [k, v] of Object.entries(vars)) scss += `  ${k}: ${v};\n`;
  for (const [k, v] of rgbVars) scss += `  ${k}: ${v};\n`;
  scss += `  --leaf-right: url('${art['sprig.svg']}');\n`;
  scss += `  --leaf-left: url('${art['sprig-left.svg']}');\n`;
  scss += `  --hero-art: url('${art['hero.svg']}');\n`;
  scss += `}\n\n`;
}

const START = '// <generated by scripts/tint-light-theme.mjs: do not edit by hand>\n';
const END = '// </generated>\n';
const stylesPath = 'src/styles.scss';
const styles = readFileSync(stylesPath, 'utf8');
const from = styles.indexOf(START);
const to = styles.indexOf(END);
if (from < 0 || to < 0) throw new Error(`Markers not found in ${stylesPath}`);
writeFileSync(stylesPath, styles.slice(0, from + START.length) + scss.trimEnd() + '\n' + styles.slice(to));

console.log(report.join('\n'));
