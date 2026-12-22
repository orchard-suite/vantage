/**
 * The faces. Inter is embedded in every picture and measured by the layout
 * package; the chrome's faces (Geist for the interface, Instrument Serif for
 * what matters, JetBrains Mono for things you might copy) are served by the
 * hub and never measured (VAN-5045).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FONT_DIR = join(import.meta.dir, '..', 'assets', 'fonts');
const FACES = [
  { file: 'Inter-Regular.woff2', ttf: 'Inter-Regular.ttf', weight: 400 },
  { file: 'Inter-Medium.woff2', ttf: 'Inter-Medium.ttf', weight: 500 },
  { file: 'Inter-SemiBold.woff2', ttf: 'Inter-SemiBold.ttf', weight: 600 },
] as const;

/** TTF paths for resvg, which does not read woff2. */
export function fontFiles(): string[] {
  return FACES.map((f) => join(FONT_DIR, f.ttf));
}

let cached: string | undefined;

/** @font-face rules with the faces inlined as data urls. */
export function fontCss(): string {
  if (cached) return cached;
  cached = FACES.map((f) => {
    const b64 = readFileSync(join(FONT_DIR, f.file)).toString('base64');
    return `@font-face{font-family:Inter;font-style:normal;font-weight:${f.weight};font-display:swap;src:url(data:font/woff2;base64,${b64}) format("woff2");}`;
  }).join('');
  return cached;
}

/** The chrome's own faces, beside Inter: one file each. */
const CHROME_FACES = [
  { family: 'Geist', file: 'Geist-Variable.woff2', weight: '100 900', style: 'normal' },
  { family: 'Instrument Serif', file: 'InstrumentSerif-Regular.woff2', weight: '400', style: 'normal' },
  { family: 'Instrument Serif', file: 'InstrumentSerif-Italic.woff2', weight: '400', style: 'italic' },
  { family: 'JetBrains Mono', file: 'JetBrainsMono-Variable.woff2', weight: '100 800', style: 'normal' },
] as const;

/**
 * The faces every HTML slide may name without carrying them (VAN-3033):
 * the house faces, and the families the slide renderer had of its own.
 * A reader's browser and the renderer load the same files, so a slide
 * wraps alike wherever it is drawn.
 */
const SLIDE_FACES: readonly { family: string; file: string; weight: string; style: 'normal' | 'italic' }[] = [
  ...FACES.map((f) => ({ family: 'Inter', file: f.file, weight: String(f.weight), style: 'normal' as const })),
  ...CHROME_FACES,
  ...fourFaces('Noto Sans', 'NotoSans'),
  ...fourFaces('Noto Serif', 'NotoSerif'),
  { family: 'Noto Sans Mono', file: 'NotoSansMono-Regular.woff2', weight: '400', style: 'normal' },
  { family: 'Noto Sans Mono', file: 'NotoSansMono-Bold.woff2', weight: '700', style: 'normal' },
  ...fourFaces('Liberation Sans', 'LiberationSans'),
  ...fourFaces('Liberation Serif', 'LiberationSerif'),
  ...fourFaces('Liberation Mono', 'LiberationMono'),
  { family: 'DejaVu Sans', file: 'DejaVuSans.woff2', weight: '400', style: 'normal' },
  { family: 'DejaVu Sans', file: 'DejaVuSans-Bold.woff2', weight: '700', style: 'normal' },
  { family: 'DejaVu Serif', file: 'DejaVuSerif.woff2', weight: '400', style: 'normal' },
  { family: 'DejaVu Serif', file: 'DejaVuSerif-Bold.woff2', weight: '700', style: 'normal' },
  { family: 'DejaVu Sans Mono', file: 'DejaVuSansMono.woff2', weight: '400', style: 'normal' },
  { family: 'DejaVu Sans Mono', file: 'DejaVuSansMono-Bold.woff2', weight: '700', style: 'normal' },
  { family: 'DejaVu Sans Mono', file: 'DejaVuSansMono-Oblique.woff2', weight: '400', style: 'italic' },
  { family: 'DejaVu Sans Mono', file: 'DejaVuSansMono-BoldOblique.woff2', weight: '700', style: 'italic' },
];

/** The common names a slide may write for a face of the set: the metric twins of Arial, Helvetica, Times, and Courier, as the renderer's own font settings named them. */
const SLIDE_ALIASES: Readonly<Record<string, string>> = { Arial: 'Liberation Sans', Helvetica: 'Liberation Sans', 'Times New Roman': 'Liberation Serif', Times: 'Liberation Serif', 'Courier New': 'Liberation Mono', Courier: 'Liberation Mono' };

function fourFaces(family: string, stem: string): { family: string; file: string; weight: string; style: 'normal' | 'italic' }[] {
  return [
    { family, file: `${stem}-Regular.woff2`, weight: '400', style: 'normal' },
    { family, file: `${stem}-Bold.woff2`, weight: '700', style: 'normal' },
    { family, file: `${stem}-Italic.woff2`, weight: '400', style: 'italic' },
    { family, file: `${stem}-BoldItalic.woff2`, weight: '700', style: 'italic' },
  ];
}

/** The families an HTML slide may name without carrying them, by every name it may use, in lower case. */
export function slideFamilies(): ReadonlySet<string> {
  return new Set([...SLIDE_FACES.map((f) => f.family), ...Object.keys(SLIDE_ALIASES)].map((f) => f.toLowerCase()));
}

/** @font-face rules for every face of the slide set, and each common name it answers to, loaded from `base`. */
export function slideFontCss(base: string): string {
  const rule = (family: string, f: (typeof SLIDE_FACES)[number]): string => `@font-face{font-family:"${family}";font-style:${f.style};font-weight:${f.weight};src:url(${base}${f.file}) format("woff2");}`;
  const aliases = Object.entries(SLIDE_ALIASES).flatMap(([name, family]) => SLIDE_FACES.filter((f) => f.family === family).map((f) => rule(name, f)));
  return [...SLIDE_FACES.map((f) => rule(f.family, f)), ...aliases].join('');
}

/** Every file a page may load by url, by name; anything else is unknown. */
const SERVED = new Set<string>([...FACES.map((f) => f.file), ...CHROME_FACES.map((f) => f.file), ...SLIDE_FACES.map((f) => f.file)]);

/** The bytes of a served font file, or undefined when the name is not one of ours. */
export function fontAsset(name: string): Uint8Array | undefined {
  if (!SERVED.has(name)) return undefined;
  return readFileSync(join(FONT_DIR, name));
}

/** @font-face rules for Inter and the chrome faces, loaded from `base` (for example `/assets/fonts/`). */
export function chromeFontCss(base: string): string {
  const inter = FACES.map((f) => `@font-face{font-family:Inter;font-style:normal;font-weight:${f.weight};font-display:swap;src:url(${base}${f.file}) format("woff2");}`);
  const brand = CHROME_FACES.map((f) => `@font-face{font-family:"${f.family}";font-style:${f.style};font-weight:${f.weight};font-display:swap;src:url(${base}${f.file}) format("woff2");}`);
  return [...inter, ...brand].join('');
}
