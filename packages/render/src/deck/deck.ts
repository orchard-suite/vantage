/**
 * A deck view as slides (VAN-3033): its Markdown read, each slide placed in
 * its layout and drawn, the views it embeds drawn from the model, and what
 * does not fit reported as an error the save refuses, with its line.
 */
import { figureOf, layoutSlide, layoutView, RULES, type SlideFigure, type SlideFrame } from '@vantage/layout';
import type { Diagnostic, Model, ResolvedDeckView } from '@vantage/model';
import { renderSvg } from '../render-svg.ts';
import { assetHref, dataUrl, mimeOf, type DeckResources } from '../hrefs.ts';
import { isHtmlSlide, slideFiles } from './html.ts';
import { declaredSize, pngSize } from '../png.ts';
import { docFileRef, docText } from '../doc-pages.ts';
import type { Theme, ThemeName } from '../theme.ts';
import { FileStyleSource } from '../style/file-styles.ts';
import { resolveStyle, styledChrome, styledTheme, type SlideStyle, type StyleProblem } from '../style/style.ts';
import { drawSlide, type FigureDraw } from './draw.ts';
import { parseDeck, type ParsedDeck } from './parse.ts';
import { objectRows, type DeckColumn, type DeckRows, type DeckSets } from './blocks.ts';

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
  const parsed = parseDeck(text, (id) => model.nodes.get(id)?.name, deckSets(view, res));
  const pictures = new Map<string, { svg: string; w: number; h: number } | undefined>();
  const viewPicture = (id: string): { svg: string; w: number; h: number } | undefined => {
    if (!pictures.has(id)) {
      const v = model.views.find((x) => x.id === id);
      const drawable = v && v.kind !== 'doc' && v.kind !== 'deck';
      // A slide shows the drawing alone; what a view writes under it is the page's, not the slide's.
      const layout = drawable ? figureOf(layoutView(model, v)) : undefined;
      pictures.set(id, layout ? { svg: renderSvg(layout, { theme: theme.name, ...res, background: false }), w: layout.width, h: layout.height } : undefined);
    }
    return pictures.get(id);
  };
  const href = (f: SlideFigure): string | undefined => {
    if (isHtmlSlide(f.ref)) {
      const png = res.slides?.get(docFileRef(view, f.ref));
      return png ? dataUrl('image/png', png) : undefined;
    }
    return assetHref(/^https?:/i.test(f.ref) ? f.ref : docFileRef(view, f.ref), res.assets);
  };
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

/** The data sets a deck's blocks read: a file beside the document is read here, every other kind from what the hub read for it. */
export function deckSets(view: ResolvedDeckView, res: DeckResources): DeckSets {
  const data = view.data ?? {};
  const held = new Map<string, DeckRows | undefined>();
  return {
    names: new Set(Object.keys(data)),
    rows(set) {
      if (!held.has(set)) {
        const spec = data[set];
        held.set(set, spec && 'file' in spec ? fileRows(docFileRef(view, spec.file), spec.file, res) : res.data?.get(view.id, set));
      }
      return held.get(set);
    },
  };
}

/** Rows in a JSON file: a list of maps, or `{ columns, rows }` as an Orrery tool answers. */
function fileRows(path: string, from: string, res: DeckResources): DeckRows {
  const bytes = res.assets?.read(path);
  if (!bytes) return { columns: [], rows: [], error: `the document carries no ${from}`, from };
  let doc: unknown;
  try {
    doc = JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    return { columns: [], rows: [], error: `${from} is not JSON: ${(e as Error).message}`, from };
  }
  if (Array.isArray(doc) && doc.every((r) => r && typeof r === 'object' && !Array.isArray(r))) return { ...objectRows(doc as Record<string, unknown>[]), from };
  const t = doc && typeof doc === 'object' ? (doc as { columns?: unknown; rows?: unknown }) : {};
  if (Array.isArray(t.columns) && Array.isArray(t.rows) && t.rows.every(Array.isArray)) {
    const columns = t.columns.map((c) => (typeof c === 'string' ? { id: c } : (c as DeckColumn)));
    return { columns, rows: t.rows as unknown[][], from };
  }
  return { columns: [], rows: [], error: `${from} holds neither a list of rows nor { columns, rows }`, from };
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
    for (const f of parseDeck(text, () => undefined).files) {
      out.push(docFileRef(v, f));
      // An HTML slide keeps the stylesheets, faces, and pictures it names.
      if (isHtmlSlide(f) && res.assets) out.push(...slideFiles(docFileRef(v, f), (p) => res.assets!.read(p)));
    }
    for (const d of Object.values(v.data ?? {})) if ('file' in d) out.push(docFileRef(v, d.file));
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
      ...deck.parsed.files.filter((f) => !/^https?:/i.test(f) && ((!mimeOf(f) && !isHtmlSlide(f)) || res.assets?.read(docFileRef(v, f)) === undefined)).map((f) => `file ${f}`),
    ];
    if (unknown.length) out.push({ severity: 'error', code: 'deck-unknown-target', message: `deck ${v.id} points at what does not exist: ${unknown.join(', ')}`, hint: 'Name a box id, a picture view of this document, or an attached picture (svg, png, jpg, gif, webp)' });
  }
  return out;
}
