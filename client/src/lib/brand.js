/* Company branding set by the Unizova platform admin: theme colour → the whole `brand-*` palette.
   Tailwind 4 utilities read the --color-brand-* CSS variables, so overriding them re-themes the app. */
const MIX = { 50: 7, 100: 14, 200: 28, 300: 45, 400: 65, 500: 85 }; // % of the colour mixed with white
const SHADE = { 700: 82, 800: 64, 900: 48, 950: 30 }; // % of the colour mixed with black

export function applyTheme(color) {
  const root = document.documentElement.style;
  const valid = /^#[0-9a-fA-F]{6}$/.test(color || '');
  const keys = [...Object.keys(MIX), '600', ...Object.keys(SHADE)];
  if (!valid) {
    for (const k of keys) root.removeProperty(`--color-brand-${k}`);
    return;
  }
  for (const [k, p] of Object.entries(MIX)) root.setProperty(`--color-brand-${k}`, `color-mix(in oklab, ${color} ${p}%, white)`);
  root.setProperty('--color-brand-600', color);
  for (const [k, p] of Object.entries(SHADE)) root.setProperty(`--color-brand-${k}`, `color-mix(in oklab, ${color} ${p}%, black)`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
}

