/**
 * A deck as files (VAN-5009): one PDF or one PowerPoint of the whole deck,
 * or a picture of each slide. Every door that hands a deck out (the hub's
 * export and publications, the CLI) makes its files here.
 */
import { docFileRef, drawDeck, isHtmlSlide, renderPng, type DeckResources, type DrawnDeck, type ThemeName } from '@vantage/render';
import { pictureViews, type Model, type ResolvedDeckView } from '@vantage/model';
import { renderPptx } from './pptx/pptx.ts';
import { renderSlidesPdf } from './pptx/pdf-slides.ts';

/** The formats a deck leaves in; a slide is no drawing draw.io or Visio could edit. */
export type DeckFormat = 'png' | 'svg' | 'pdf' | 'pptx';
export const isDeckFormat = (format: string): format is DeckFormat => ['png', 'svg', 'pdf', 'pptx'].includes(format);

export interface DeckFile {
  /** The slide the file shows, its number first so files sort in the deck's order; absent when the file is the deck. */
  readonly slide?: string;
  readonly bytes: Uint8Array;
}

export interface DeckFiles {
  readonly files: readonly DeckFile[];
  readonly warnings: readonly string[];
}

export interface DeckFileOptions extends DeckResources {
  readonly theme: ThemeName;
  /** One slide by its id or number; a PowerPoint is always the whole deck. */
  readonly slide?: string | undefined;
}

/** How many pixels a slide's picture has for each of the slide's own. */
const SCALE = 2;

/** The decks an export hands out: the ones named. With none named, the first one as PowerPoint, and in any other format every deck of a document that holds no picture beside them. */
export function decksToWrite(model: Model, named: readonly string[] | undefined, format: string): readonly ResolvedDeckView[] {
  const all = model.views.filter((v): v is ResolvedDeckView => v.kind === 'deck');
  const asked = all.filter((v) => named?.includes(v.id));
  if (format === 'pptx') return asked.length ? asked : all.slice(0, 1);
  return named?.length ? asked : pictureViews(model.views).length ? [] : all;
}

/** The deck in one format; nothing but a warning when its Markdown is missing or it has no such slide. */
export async function writeDeck(model: Model, deck: ResolvedDeckView, format: DeckFormat, opts: DeckFileOptions): Promise<DeckFiles> {
  const only = format === 'pptx' ? undefined : opts.slide;
  const drawn = drawDeck(model, deck, opts, { only });
  if (!drawn) return { files: [], warnings: [`deck ${deck.id} reads ${deck.file ?? 'its text'}, which the document does not carry`] };
  if (!drawn.slides.length) return { files: [], warnings: [only === undefined ? `deck ${deck.id} has no slides` : `deck ${deck.id} has no slide ${only}`] };
  const warnings = undrawn(drawn, deck, opts);
  if (format === 'pptx') return { files: [{ bytes: renderPptx(model, deck, opts) }], warnings };
  // The style's own face travels in each slide, so its words look the same where the face is not installed.
  const faced = (svg: string): string => (drawn.style?.fontCss ? svg.replace('<style>', `<style>${drawn.style.fontCss}`) : svg);
  if (format === 'pdf') return { files: [{ bytes: await renderSlidesPdf(drawn.slides.map((s) => faced(s.svg)), { title: deck.title, style: drawn.style }) }], warnings };
  const digits = String(drawn.parsed.slides.length).length;
  const files = drawn.slides.map((s) => {
    const n = drawn.parsed.slides.findIndex((p) => p.id === s.id) + 1;
    const bytes = format === 'svg' ? new TextEncoder().encode(faced(s.svg)) : (s.picture ?? renderPng(s.svg, { scale: SCALE, fonts: drawn.style?.fontBytes ?? [] }).bytes);
    return { slide: `${String(n).padStart(digits, '0')}-${s.id}`, bytes };
  });
  return { files, warnings };
}

/** An HTML slide whose picture is not drawn leaves blank, so the person is told which. */
function undrawn(drawn: DrawnDeck, deck: ResolvedDeckView, res: DeckResources): string[] {
  return drawn.slides
    .filter((s) => s.frame.items.some((it) => it.kind === 'figure' && it.figure.kind === 'picture' && isHtmlSlide(it.figure.ref) && !res.slides?.get(docFileRef(deck, it.figure.ref))))
    .map((s) => `slide ${s.id} is blank: its picture could not be drawn`);
}
