/**
 * A style (VAN-3034): the look a deck is drawn in, kept as a document of its
 * own whose workspace's authors are its stewards. It holds colors, a font
 * with the files that draw and measure it, a logo, the frame every slide
 * carries, and the parts drawn around the words. A deck names it by the document's address and never writes a
 * look of its own. A variant extends another style and may change only the
 * parts that style opens.
 */
import { z } from 'zod';
import type { DiagnosticBag } from './diagnostics.ts';
import { isDocumentPath } from './model.ts';

const HEX = /^#[0-9a-fA-F]{6}$/;
const color = z.string().regex(HEX, 'a color is #rrggbb');

export const StyleColorsSchema = z
  .object({
    canvas: color.describe('The slide behind everything'),
    ink: color.describe('Titles and body text'),
    muted: color.describe('Captions, labels, the footer'),
    accent: color.describe('Rules, markers, eyebrows: the one brand color'),
    rule: color.optional().describe("A table's lines; defaults to muted"),
    fill: color.optional().describe("A table's head row; defaults to canvas"),
  })
  .strict();

/** A color a part is painted in: one of the slide's own colors by name, so it follows the theme, or a fixed #rrggbb. */
export const PALETTE = ['canvas', 'ink', 'muted', 'accent', 'rule', 'fill'] as const;
export type PaletteName = (typeof PALETTE)[number];
const paint = z.union([z.enum(PALETTE), color], { message: `a color is one of ${PALETTE.join(', ')}, or #rrggbb` });

/** What a style draws around a slide's words (VANW-2088): a band behind the title, a rule under it, cards, a callout, and the cover. */
export const StyleComponentsSchema = z
  .object({
    band: z
      .object({
        fill: paint.default('accent').describe('The band behind each content slide\'s title, edge to edge'),
        ink: paint.default('canvas').describe('The title on the band; must read on its fill'),
      })
      .strict()
      .optional(),
    rule: z
      .object({
        color: paint.default('accent'),
        width: z.number().int().min(24).max(1680).default(120).describe('Its length on a 1920 by 1080 slide; 1680 runs the slide\'s width'),
        weight: z.number().int().min(2).max(16).default(6).describe('Its thickness'),
      })
      .strict()
      .optional()
      .describe('A rule under each content slide\'s title'),
    card: z
      .object({
        fill: paint.default('fill'),
        line: paint.optional().describe('Its outline; none when absent'),
        radius: z.number().int().min(0).max(48).default(16),
      })
      .strict()
      .optional()
      .describe('A card around each column and each number'),
    callout: z
      .object({
        fill: paint.default('fill'),
        ink: paint.default('ink').describe('Its words; must read on its fill'),
        bar: paint.optional().describe('The bar beside its words; defaults to accent'),
        radius: z.number().int().min(0).max(48).default(12),
      })
      .strict()
      .optional()
      .describe('The box a > line draws on a slide with other content'),
    cover: z
      .object({
        canvas: paint.optional().describe('The cover behind everything; defaults to canvas'),
        ink: paint.optional().describe('Its title; defaults to ink'),
        muted: paint.optional().describe('Its subtitle; defaults to muted'),
        accent: paint.optional().describe('Its rule; defaults to accent'),
        picture: z
          .object({
            file: z.string().describe('A picture beside the style: svg, png, or jpg'),
            place: z.enum(['right', 'full']).default('right').describe('The right half of the cover, or all of it behind the words'),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional()
      .describe('The first slide, on a canvas and in colors of its own'),
  })
  .strict();

/** The parts of a style a variant may change, when the style it extends opens them. */
export const STYLE_PARTS = ['colors', 'dark', 'font', 'logo', 'frame', 'components', 'rules'] as const;
export type StylePart = (typeof STYLE_PARTS)[number];

export const DeckStyleSchema = z
  .object({
    extends: z.string().optional().describe('The style this one is a variant of, by its document address (workspace/document); it may change only the parts that style opens'),
    open: z.array(z.enum(STYLE_PARTS)).optional().describe('The parts a variant of this style may change'),
    colors: StyleColorsSchema.optional().describe('The slide in the light theme'),
    dark: StyleColorsSchema.optional().describe('The slide in the dark theme; without it, dark draws the house dark'),
    font: z
      .object({
        family: z.string().min(1).describe('The name PowerPoint and a browser know the face by'),
        regular: z.string().describe('The regular face as a .ttf file beside the style; the hub measures text with it'),
        medium: z.string().optional().describe('The medium face; defaults to regular'),
        semibold: z.string().optional().describe('The semibold face; defaults to medium'),
        fallback: z.array(z.string()).default([]).describe('Faces to use where the brand face is not installed, best first'),
        licence: z.enum(['web-and-embed', 'web-only', 'unknown']).default('unknown').describe('What the face may be used for, as the stewards know it; only web-and-embed is embedded in a PDF'),
      })
      .strict()
      .optional(),
    logo: z
      .object({
        file: z.string().describe('A picture beside the style: svg or png'),
        dark: z.string().optional().describe('The logo for a dark page, where the first one cannot be read on it'),
        mark: z.string().optional().describe("The logo as a square sign, for a small place such as the organization's part of the guide: svg or png"),
        markDark: z.string().optional().describe('The square sign for a dark page'),
        place: z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right']).default('top-right'),
        height: z.number().int().min(24).max(64).default(40).describe('Its height on a 1920 by 1080 slide'),
        cover: z.boolean().default(true).describe('Whether the cover carries it too'),
      })
      .strict()
      .optional(),
    frame: z
      .object({
        footer: z.string().optional().describe('The words at the bottom left of every slide but the cover; {deck} is the deck title; "" hides it'),
        number: z.boolean().default(true).describe('The slide number at the bottom right'),
        line: z.string().max(120).optional().describe('A line every slide carries, such as a confidentiality notice'),
      })
      .strict()
      .optional(),
    components: StyleComponentsSchema.optional().describe('What the style draws around the words: band, rule, card, callout, and cover'),
    rules: z.array(z.string().min(1)).optional().describe('What every deck in this style must do, as an agent reads it: a closing slide, a legal line, words to avoid'),
  })
  .strict();

export type DeckStyle = z.output<typeof DeckStyleSchema>;
export type StyleColors = z.output<typeof StyleColorsSchema>;
export type StyleComponents = z.output<typeof StyleComponentsSchema>;

/** A part's color in a palette: a fixed color as it is, a name as the palette holds it (rule falls back to muted, fill to canvas). */
export function paletteColor(c: string, colors: StyleColors): string {
  if (c.startsWith('#')) return c;
  const name = c as PaletteName;
  return name === 'rule' ? (colors.rule ?? colors.muted) : name === 'fill' ? (colors.fill ?? colors.canvas) : colors[name];
}

/** The least contrast each color keeps against the canvas: 4.5 for text and 3 for the accent, as WCAG asks. */
export const STYLE_CONTRAST = { ink: 4.5, muted: 4.5, accent: 3 } as const;

/** Each part's words and what they sit on, and the least contrast between them: a title or a cover's large words 3, a callout's body words 4.5. */
export function componentPairs(parts: StyleComponents, colors: StyleColors): { name: string; ink: string; on: string; needs: number }[] {
  const at = (c: string | undefined, fallback: PaletteName): string => paletteColor(c ?? fallback, colors);
  const out: { name: string; ink: string; on: string; needs: number }[] = [];
  if (parts.band) out.push({ name: 'band.ink', ink: at(parts.band.ink, 'canvas'), on: at(parts.band.fill, 'accent'), needs: 3 });
  if (parts.callout) out.push({ name: 'callout.ink', ink: at(parts.callout.ink, 'ink'), on: at(parts.callout.fill, 'fill'), needs: 4.5 });
  if (parts.cover && parts.cover.picture?.place !== 'full') {
    const canvas = at(parts.cover.canvas, 'canvas');
    out.push({ name: 'cover.ink', ink: at(parts.cover.ink, 'ink'), on: canvas, needs: 3 }, { name: 'cover.muted', ink: at(parts.cover.muted, 'muted'), on: canvas, needs: 3 });
  }
  return out;
}

/** Colors a reader cannot read, files outside the style's folder, and an `open` list on a variant. */
export function checkStyle(style: DeckStyle, bag: DiagnosticBag): void {
  for (const [key, c] of [['colors', style.colors], ['dark', style.dark]] as const) {
    if (!c) continue;
    for (const [part, least] of Object.entries(STYLE_CONTRAST) as [keyof typeof STYLE_CONTRAST, number][]) {
      const ratio = contrast(c[part], c.canvas);
      if (ratio < least) bag.error('style-contrast', `${key}.${part} reads at ${ratio.toFixed(2)}:1 on the canvas, and needs ${least}:1`, { path: `style.${key}.${part}`, hint: 'Darken or lighten the color, or change the canvas, until it reads' });
    }
  }
  for (const [key, c] of [['colors', style.colors], ['dark', style.dark]] as const) {
    if (!c || !style.components) continue;
    for (const pair of componentPairs(style.components, c)) {
      const ratio = contrast(pair.ink, pair.on);
      if (ratio < pair.needs) bag.error('style-contrast', `components.${pair.name} reads at ${ratio.toFixed(2)}:1 on what it sits on in ${key}, and needs ${pair.needs}:1`, { path: `style.components.${pair.name}`, hint: 'Pick an ink that reads on the fill, or a fill the ink reads on' });
    }
    // A card or a callout painted in the canvas's own color draws nothing; a palette without `fill` paints `fill` as the canvas.
    for (const part of ['card', 'callout'] as const) {
      const p = style.components[part];
      if (p && paletteColor(p.fill, c).toLowerCase() === c.canvas.toLowerCase()) bag.error('style-contrast', `components.${part}.fill is the canvas in ${key}, so the ${part} does not show`, { path: `style.components.${part}.fill`, hint: `Give ${key} a fill, or paint the ${part} in a color of its own` });
    }
  }
  const files: [string, string | undefined][] = [['font.regular', style.font?.regular], ['font.medium', style.font?.medium], ['font.semibold', style.font?.semibold], ['logo.file', style.logo?.file], ['logo.dark', style.logo?.dark], ['logo.mark', style.logo?.mark], ['logo.markDark', style.logo?.markDark], ['components.cover.picture.file', style.components?.cover?.picture?.file]];
  for (const [path, f] of files) {
    if (f === undefined) continue;
    if (!isDocumentPath(f)) bag.error('style-file', `${path} names ${f}, which is not a path inside the style's folder`, { path: `style.${path}`, hint: 'Keep the file beside the style, such as fonts/Brand-Regular.ttf or assets/logo.svg' });
    else if (path.startsWith('font') && !/\.ttf$/i.test(f)) bag.error('style-file', `${path} names ${f}; a face is a .ttf file the hub can measure`, { path: `style.${path}` });
    else if (path.startsWith('logo') && !/\.(svg|png)$/i.test(f)) bag.error('style-file', `the logo is ${f}; a logo is an svg or a png`, { path: `style.${path}` });
    else if (path.startsWith('components') && !/\.(svg|png|jpe?g)$/i.test(f)) bag.error('style-file', `the cover picture is ${f}; a picture is an svg, a png, or a jpg`, { path: `style.${path}` });
  }
  if (style.extends !== undefined && style.open !== undefined) bag.error('style-open', 'a variant cannot open parts of its own; only the style it extends opens them', { path: 'style.open' });
}

/** WCAG contrast between two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
