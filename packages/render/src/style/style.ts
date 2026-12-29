/**
 * A style resolved for drawing (VAN-3034): the colors a slide takes in each
 * theme, the face it is measured and drawn in, the logo and the frame. A
 * deck names its style by the style document's address; where it names
 * none, the source's default (its scope's) applies, and `none` is the plain
 * house look. A variant takes the style it extends and changes only the
 * parts that style opens.
 */
import { STYLE_PARTS, type DeckStyle, type Model, type StylePart } from '@vantage/model';
import type { FontMetrics, FontWeight, SlideChrome, SlideParts } from '@vantage/layout';
import { declaredSize, jpegSize, pngSize } from '../png.ts';
import { dataUrl, mimeOf, type AssetSource } from '../hrefs.ts';
import { partsOf, themeColor, THEMES, type Theme, type ThemeName } from '../theme.ts';
import { ttfWidths } from './ttf.ts';

/** A style document as a source holds it: its model, its files, and the edition it was published as. */
export interface HeldStyle {
  readonly model: Model;
  readonly assets: AssetSource;
  readonly edition?: number;
}

/** Where styles come from: documents on a disk beside the deck, or editions the hub ships with a render. */
export interface StyleSource {
  get(ref: string): HeldStyle | undefined;
  /** The style a deck that names none takes: its scope's default. */
  readonly fallback?: string;
}

export interface StyleLogo {
  readonly href: string;
  readonly ratio: number;
  /** The logo for a dark page, where the style has one. */
  readonly dark?: string;
  /** The logo as a square sign, and the one for a dark page. */
  readonly mark?: string;
  readonly markDark?: string;
}

export interface SlideStyle {
  readonly ref: string;
  readonly edition?: number;
  readonly style: DeckStyle;
  /** @font-face rules for the brand face, empty for the house face. */
  readonly fontCss: string;
  /** The brand face's files, for a renderer that draws from files. */
  readonly fontBytes: readonly Uint8Array[];
  /** The brand face's file for each weight. */
  readonly faces?: Readonly<Record<FontWeight, Uint8Array>>;
  readonly fonts?: FontMetrics;
  readonly logo?: StyleLogo;
  /** The cover's picture, as an address a picture draws from. */
  readonly cover?: { readonly href: string; readonly ratio: number };
}

/** A style that cannot be used, and why, for the deck's save to report. */
export interface StyleProblem {
  readonly code: 'style-unknown' | 'style-closed' | 'style-file';
  readonly message: string;
}

const WEIGHTS: readonly FontWeight[] = ['regular', 'medium', 'semibold'];
const CSS_WEIGHT: Record<FontWeight, number> = { regular: 400, medium: 500, semibold: 600 };

/** The style a deck view asks for, resolved; `none` and no style at all both answer undefined with no problem. */
export function resolveStyle(asked: string | undefined, source: StyleSource | undefined): { style?: SlideStyle; problems: StyleProblem[] } {
  const ref = asked ?? source?.fallback;
  if (ref === undefined || ref === 'none') return { problems: [] };
  const problems: StyleProblem[] = [];
  const held = source?.get(ref);
  if (!held?.model.style) return { problems: [{ code: 'style-unknown', message: `no style ${ref}${source ? '' : ' (this render has no styles; a hub, or a style file beside the deck, holds them)'}` }] };
  let style = held.model.style;
  let assets = held.assets;
  let base: HeldStyle | undefined;
  if (style.extends !== undefined) {
    base = source?.get(style.extends);
    if (!base?.model.style) return { problems: [{ code: 'style-unknown', message: `style ${ref} extends ${style.extends}, which is not a style` }] };
    const merged = mergeVariant(base.model.style, style, ref);
    problems.push(...merged.problems);
    style = merged.style;
    // A part the variant changes reads its files from the variant; the rest from the style it extends.
    assets = layered(held.assets, base.assets);
  }
  const font = style.font ? readFont(style.font, assets, problems) : undefined;
  const logo = style.logo ? readLogo(style.logo, assets, problems) : undefined;
  const coverFile = style.components?.cover?.picture?.file;
  const cover = coverFile !== undefined ? readPicture('cover picture', coverFile, assets, problems) : undefined;
  return {
    style: { ref, ...(held.edition !== undefined ? { edition: held.edition } : {}), style, fontCss: font?.css ?? '', fontBytes: font?.bytes ?? [], ...(font ? { fonts: font.metrics, faces: font.faces } : {}), ...(logo ? { logo } : {}), ...(cover ? { cover } : {}) },
    problems,
  };
}

/** The variant's parts over the base's, where the base opens them; a closed part the variant sets is a problem and keeps the base's. */
function mergeVariant(base: DeckStyle, variant: DeckStyle, ref: string): { style: DeckStyle; problems: StyleProblem[] } {
  const open = new Set<StylePart>(base.open ?? []);
  const problems: StyleProblem[] = [];
  const out: Record<string, unknown> = { ...base };
  delete out['open'];
  for (const part of STYLE_PARTS) {
    if (variant[part] === undefined) continue;
    if (open.has(part)) out[part] = variant[part];
    else problems.push({ code: 'style-closed', message: `style ${ref} changes ${part}, which the style it extends keeps closed` });
  }
  return { style: out as DeckStyle, problems };
}

function readLogo(logo: NonNullable<DeckStyle['logo']>, assets: AssetSource, problems: StyleProblem[]): StyleLogo | undefined {
  const main = readPicture('logo', logo.file, assets, problems);
  if (!main) return undefined;
  const more = (what: string, file: string | undefined): string | undefined => (file === undefined ? undefined : readPicture(what, file, assets, problems)?.href);
  const [dark, mark, markDark] = [more('dark logo', logo.dark), more('square logo', logo.mark), more('dark square logo', logo.markDark)];
  return { ...main, ...(dark ? { dark } : {}), ...(mark ? { mark } : {}), ...(markDark ? { markDark } : {}) };
}

function layered(first: AssetSource, then: AssetSource): AssetSource {
  return { read: (ref) => first.read(ref) ?? then.read(ref) };
}

function readFont(font: NonNullable<DeckStyle['font']>, assets: AssetSource, problems: StyleProblem[]): { css: string; bytes: Uint8Array[]; metrics: FontMetrics; faces: Record<FontWeight, Uint8Array> } | undefined {
  const files: Record<FontWeight, string> = { regular: font.regular, medium: font.medium ?? font.regular, semibold: font.semibold ?? font.medium ?? font.regular };
  const tables: Partial<Record<FontWeight, Record<string, number>>> = {};
  const css: string[] = [];
  const bytes: Uint8Array[] = [];
  const faces: Partial<Record<FontWeight, Uint8Array>> = {};
  for (const w of WEIGHTS) {
    const data = assets.read(files[w]);
    const widths = data ? ttfWidths(data) : undefined;
    if (!data || !widths) {
      problems.push({ code: 'style-file', message: `the ${w} face ${files[w]} is ${data ? 'not a TrueType face' : 'not beside the style'}` });
      return undefined;
    }
    tables[w] = widths;
    faces[w] = data;
    if (!bytes.includes(data)) bytes.push(data);
    css.push(`@font-face{font-family:${JSON.stringify(font.family)};font-weight:${CSS_WEIGHT[w]};src:url(${dataUrl('font/ttf', data)}) format("truetype");}`);
  }
  return { css: css.join(''), bytes, metrics: tables as FontMetrics, faces: faces as Record<FontWeight, Uint8Array> };
}

function readPicture(what: string, file: string, assets: AssetSource, problems: StyleProblem[]): { href: string; ratio: number } | undefined {
  const data = assets.read(file);
  const mime = mimeOf(file);
  if (!data || !mime) {
    problems.push({ code: 'style-file', message: `the ${what} ${file} is not beside the style` });
    return undefined;
  }
  const size = mime === 'image/svg+xml' ? declaredSize(new TextDecoder().decode(data)) : mime === 'image/png' ? pngSize(data) : jpegSize(data);
  return { href: dataUrl(mime, data), ratio: size && size.height ? size.width / size.height : 1 };
}

/** The theme a slide is drawn in: the house theme with the style's colors and face over it. Dark takes the style's dark colors, or stays the house dark. */
export function styledTheme(name: ThemeName, s: SlideStyle | undefined): Theme {
  const base = THEMES[name];
  if (!s) return base;
  const c = name === 'dark' ? s.style.dark : s.style.colors;
  const family = s.style.font ? [JSON.stringify(s.style.font.family), ...s.style.font.fallback.map((f) => JSON.stringify(f)), base.fontFamily].join(',') : base.fontFamily;
  const colored: Theme = {
    ...base,
    ...(c ? { canvas: c.canvas, ink: c.ink, muted: c.muted, accent: c.accent, rule: c.rule ?? c.muted, headFill: c.fill ?? c.canvas } : {}),
    fontFamily: family,
  };
  const parts = s.style.components;
  if (!parts) return colored;
  const house = partsOf(colored);
  const at = (v: string | undefined, fallback: string): string => (v === undefined ? fallback : themeColor(colored, v));
  return {
    ...colored,
    parts: {
      band: { fill: at(parts.band?.fill, house.band.fill), ink: at(parts.band?.ink, house.band.ink) },
      rule: at(parts.rule?.color, house.rule),
      card: { fill: at(parts.card?.fill, house.card.fill), ...(parts.card?.line !== undefined ? { line: at(parts.card.line, house.rule) } : {}) },
      callout: { fill: at(parts.callout?.fill, house.callout.fill), ink: at(parts.callout?.ink, house.callout.ink), bar: at(parts.callout?.bar, house.callout.bar) },
    },
  };
}

/** The theme the cover is drawn in: the slide's theme with the cover's own canvas, ink, muted, and accent over it. */
export function coverTheme(theme: Theme, s: SlideStyle | undefined): Theme {
  const c = s?.style.components?.cover;
  if (!c) return theme;
  const at = (v: string | undefined, fallback: string): string => (v === undefined ? fallback : themeColor(theme, v));
  return { ...theme, canvas: at(c.canvas, theme.canvas), ink: at(c.ink, theme.ink), muted: at(c.muted, theme.muted), accent: at(c.accent, theme.accent) };
}

/** The frame a style draws: its footer words (`{deck}` is the deck's title), the number, the fixed line, and the logo at its height. */
export function styledChrome(s: SlideStyle | undefined, deckTitle: string): SlideChrome | undefined {
  if (!s) return undefined;
  const f = s.style.frame;
  const logo = s.style.logo && s.logo ? { h: s.style.logo.height, w: s.style.logo.height * s.logo.ratio, place: s.style.logo.place, cover: s.style.logo.cover } : undefined;
  const c = s.style.components;
  const parts: SlideParts | undefined = c && {
    ...(c.band ? { band: true as const } : {}),
    ...(c.rule ? { rule: { w: c.rule.width, h: c.rule.weight } } : {}),
    ...(c.card ? { card: { radius: c.card.radius } } : {}),
    ...(c.callout ? { callout: { radius: c.callout.radius } } : {}),
    ...(c.cover?.picture && s.cover ? { cover: { picture: { place: c.cover.picture.place } } } : {}),
  };
  return {
    footer: (f?.footer ?? '{deck}').replace('{deck}', deckTitle),
    number: f?.number ?? true,
    ...(f?.line !== undefined ? { line: f.line } : {}),
    ...(logo ? { logo } : {}),
    ...(parts ? { parts } : {}),
  };
}
