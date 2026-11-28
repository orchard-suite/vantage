/**
 * A style (VAN-3034): the look a deck is drawn in, kept as a document of its
 * own whose workspace's authors are its stewards. It holds colors, a font
 * with the files that draw and measure it, a logo, and the frame every slide
 * carries. A deck names it by the document's address and never writes a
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

/** The parts of a style a variant may change, when the style it extends opens them. */
export const STYLE_PARTS = ['colors', 'dark', 'font', 'logo', 'frame', 'rules'] as const;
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
    rules: z.array(z.string().min(1)).optional().describe('What every deck in this style must do, as an agent reads it: a closing slide, a legal line, words to avoid'),
  })
  .strict();

export type DeckStyle = z.output<typeof DeckStyleSchema>;
export type StyleColors = z.output<typeof StyleColorsSchema>;

/** The least contrast each color keeps against the canvas: 4.5 for text and 3 for the accent, as WCAG asks. */
export const STYLE_CONTRAST = { ink: 4.5, muted: 4.5, accent: 3 } as const;

/** Colors a reader cannot read, files outside the style's folder, and an `open` list on a variant. */
export function checkStyle(style: DeckStyle, bag: DiagnosticBag): void {
  for (const [key, c] of [['colors', style.colors], ['dark', style.dark]] as const) {
    if (!c) continue;
    for (const [part, least] of Object.entries(STYLE_CONTRAST) as [keyof typeof STYLE_CONTRAST, number][]) {
      const ratio = contrast(c[part], c.canvas);
      if (ratio < least) bag.error('style-contrast', `${key}.${part} reads at ${ratio.toFixed(2)}:1 on the canvas, and needs ${least}:1`, { path: `style.${key}.${part}`, hint: 'Darken or lighten the color, or change the canvas, until it reads' });
    }
  }
  const files: [string, string | undefined][] = [['font.regular', style.font?.regular], ['font.medium', style.font?.medium], ['font.semibold', style.font?.semibold], ['logo.file', style.logo?.file]];
  for (const [path, f] of files) {
    if (f === undefined) continue;
    if (!isDocumentPath(f)) bag.error('style-file', `${path} names ${f}, which is not a path inside the style's folder`, { path: `style.${path}`, hint: 'Keep the file beside the style, such as fonts/Brand-Regular.ttf or assets/logo.svg' });
    else if (path.startsWith('font') && !/\.ttf$/i.test(f)) bag.error('style-file', `${path} names ${f}; a face is a .ttf file the hub can measure`, { path: `style.${path}` });
    else if (path === 'logo.file' && !/\.(svg|png)$/i.test(f)) bag.error('style-file', `the logo is ${f}; a logo is an svg or a png`, { path: 'style.logo.file' });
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
