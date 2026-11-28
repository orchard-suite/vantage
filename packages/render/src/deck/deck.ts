/**
 * A deck view as slides (VAN-3033): its Markdown read, each slide placed in
 * its layout and drawn, the views it embeds drawn from the model, and what
 * does not fit reported as an error the save refuses, with its line.
 */
import { layoutSlide, layoutView, RULES, type SlideFigure, type SlideFrame } from '@vantage/layout';
import type { Diagnostic, Model, ResolvedDeckView } from '@vantage/model';
import { renderSvg } from '../render-svg.ts';
import { assetHref, mimeOf, type DeckResources } from '../hrefs.ts';
import { declaredSize, pngSize } from '../png.ts';
import { docFileRef, docText } from '../doc-pages.ts';
import type { Theme, ThemeName } from '../theme.ts';
import { FileStyleSource } from '../style/file-styles.ts';
import { resolveStyle, styledChrome, styledTheme, type SlideStyle, type StyleProblem } from '../style/style.ts';
import { drawSlide, type FigureDraw } from './draw.ts';
import { parseDeck, type ParsedDeck } from './parse.ts';

export interface DrawnSlide {
  readonly id: string;
  readonly title: string;
  /** The slide's heading line in the deck's Markdown. */
  readonly line: number;
  readonly layout: string;
  readonly notes?: string;
  readonly frame: SlideFrame;
  readonly svg: string;
}

export interface DrawnDeck {
  readonly view: string;
  readonly parsed: ParsedDeck;
  readonly slides: readonly DrawnSlide[];
  /** The style the deck is drawn in; absent for the house look. */
  readonly style?: SlideStyle;
  readonly styleProblems: readonly StyleProblem[];
  /** The theme the slides were drawn in, the style's colors and face over the house theme. */
  readonly theme: Theme;
}

/** The deck views of a model. */
export function deckViews(model: Pick<Model, 'views'>): ResolvedDeckView[] {
  return model.views.filter((v): v is ResolvedDeckView => v.kind === 'deck');
}

/** A deck's slides placed and drawn; undefined when its Markdown is missing. */
export function drawDeck(model: Model, view: ResolvedDeckView, res: DeckResources & { readonly theme?: ThemeName }): DrawnDeck | undefined {
  const text = docText(view, res.assets);
  if (text === undefined) return undefined;
  // A deck in a file reads styles from beside it when nothing else holds them.
  const resolved = resolveStyle(view.style, res.styles ?? (view.dir !== undefined ? new FileStyleSource(view.dir) : undefined));
  const style = resolved.style;
  const theme = styledTheme(res.theme ?? (model.theme === 'dark' ? 'dark' : 'light'), style);
  const chrome = styledChrome(style, view.title);
  const parsed = parseDeck(text, (id) => model.nodes.get(id)?.name);
  const pictures = new Map<string, { svg: string; w: number; h: number } | undefined>();
  const viewPicture = (id: string): { svg: string; w: number; h: number } | undefined => {
    if (!pictures.has(id)) {
      const v = model.views.find((x) => x.id === id);
      const drawable = v && v.kind !== 'doc' && v.kind !== 'deck';
      const layout = drawable ? layoutView(model, v) : undefined;
      pictures.set(id, layout ? { svg: renderSvg(layout, { theme: theme.name, ...res, background: false }), w: layout.width, h: layout.height } : undefined);
    }
    return pictures.get(id);
  };
  const href = (f: SlideFigure): string | undefined => assetHref(/^https?:/i.test(f.ref) ? f.ref : docFileRef(view, f.ref), res.assets);
  const figure: FigureDraw = (f) => {
    if (f.kind === 'view') {
      const p = viewPicture(f.ref);
      return p ? { svg: p.svg } : undefined;
    }
    const h = href(f);
    return h ? { href: h } : undefined;
  };
  const slides = parsed.slides.map((content, i) => {
    const frame = layoutSlide(content, {
      number: i + 1,
      deckTitle: view.title,
      figureSize: (f) => (f.kind === 'view' ? viewPicture(f.ref) : pictureSize(href(f))),
      ...(style?.fonts ? { fonts: style.fonts } : {}),
      ...(chrome ? { chrome } : {}),
    });
    return {
      id: content.id,
      title: content.title,
      line: content.line,
      layout: content.layout,
      ...(content.notes !== undefined ? { notes: content.notes } : {}),
      frame,
      svg: drawSlide(frame, theme, figure, `s${i}`, style?.logo?.href),
    };
  });
  return { view: view.id, parsed, slides, ...(style ? { style } : {}), styleProblems: resolved.problems, theme };
}

/** A picture's own size, read from its PNG header or its SVG's root; undefined fills the room. */
function pictureSize(href: string | undefined): { w: number; h: number } | undefined {
  const m = href ? /^data:([^;,]+);base64,(.*)$/.exec(href) : null;
  if (!m) return undefined;
  const bytes = new Uint8Array(Buffer.from(m[2]!, 'base64'));
  const size = m[1] === 'image/svg+xml' ? declaredSize(new TextDecoder().decode(bytes)) : pngSize(bytes);
  return size ? { w: size.width, h: size.height } : undefined;
}

/** The pictures a model's decks embed, as document paths, so a save keeps them. */
export function deckFiles(model: Model, res: DeckResources): string[] {
  const out: string[] = [];
  for (const v of deckViews(model)) {
    const text = docText(v, res.assets);
    if (text === undefined) continue;
    for (const f of parseDeck(text, () => undefined).files) out.push(docFileRef(v, f));
  }
  return out;
}

/** What a save refuses in a model's decks: a missing file, text that does not fit, unknown boxes and views, and blocks a slide cannot draw. */
export function deckDiagnostics(model: Model, res: DeckResources): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const v of deckViews(model)) {
    const deck = drawDeck(model, v, res);
    const where = v.file ?? `views.${v.id}.text`;
    if (!deck) {
      if (res.assets) out.push({ severity: 'error', code: 'deck-file-missing', message: `deck ${v.id} reads ${v.file}, which the document does not carry`, hint: 'Attach the deck with the save (pages, path to Markdown), fix the path in `file`, or give the view its text' });
      continue;
    }
    const say = (line: number, code: string, message: string, hint: string): void => {
      out.push({ severity: 'error', code, message: `deck ${v.id}, ${where} line ${line}: ${message}`, line, hint });
    };
    for (const p of deck.styleProblems) out.push({ severity: 'error', code: p.code, message: `deck ${v.id}: ${p.message}`, path: `views.${v.id}.style`, hint: 'Name a style document by its address (workspace/document), or none for the house look (guide#styles)' });
    for (const p of deck.parsed.problems) say(p.line, p.code, p.message, 'guide#deck-slides');
    for (const s of deck.slides) for (const p of s.frame.problems) say(s.line, p.code, `slide ${s.id} (${s.layout}): ${p.message}`, `A slide holds what its layout fits on a ${RULES.slide.width} by ${RULES.slide.height} canvas; cut words, or split the slide (guide#deck-slides)`);
    const views = new Map(model.views.map((x) => [x.id, x.kind]));
    const unknown = [
      ...deck.parsed.nodes.filter((n) => !model.nodes.has(n)).map((n) => `box ${n}`),
      ...deck.parsed.figures.filter((f) => { const k = views.get(f); return k === undefined || k === 'doc' || k === 'deck'; }).map((f) => `view ${f}`),
      ...deck.parsed.files.filter((f) => !/^https?:/i.test(f) && (!mimeOf(f) || res.assets?.read(docFileRef(v, f)) === undefined)).map((f) => `file ${f}`),
    ];
    if (unknown.length) out.push({ severity: 'error', code: 'deck-unknown-target', message: `deck ${v.id} points at what does not exist: ${unknown.join(', ')}`, hint: 'Name a box id, a picture view of this document, or an attached picture (svg, png, jpg, gif, webp)' });
  }
  return out;
}
