/**
 * A deck view as slides (VAN-3033): its Markdown read, each slide placed in
 * its layout and drawn, the views it embeds drawn from the model, and what
 * does not fit reported as an error the save refuses, with its line.
 */
import { figureOf, layoutSlide, layoutView, RULES, type SlideContent, type SlideFigure, type SlideFrame } from '@vantage/layout';
import { isLiveView, type Diagnostic, type Model, type ResolvedDeckView } from '@vantage/model';
import { renderSvg } from '../render-svg.ts';
import { assetHref, dataUrl, mimeOf, type DeckResources } from '../hrefs.ts';
import { awayPicture, awayView, splitAway, type AwaySource } from '../away.ts';
import { isHtmlSlide, slideFiles } from './html.ts';
import { slideFontProblems } from './slide-fonts.ts';
import { declaredSize, jpegSize, pngSize } from '../png.ts';
import { docFileRef, docText } from '../doc-pages.ts';
import type { Theme, ThemeName } from '../theme.ts';
import { FileStyleSource } from '../style/file-styles.ts';
import { coverTheme, resolveStyle, styledChrome, styledTheme, type SlideStyle, type StyleProblem } from '../style/style.ts';
import { drawSlide, type FigureDraw } from './draw.ts';
import { linkSvgText } from '../keys-svg.ts';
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
  /** Where its HTML slide shows live over the picture, on the slide, and the page it opens; a reader in the hub has one. */
  readonly live?: LiveSlide;
  /** The whole slide as its picture, when it is one drawn HTML slide whose picture is drawn: a look at it answers this as it is. */
  readonly picture?: Uint8Array;
}

/** An HTML slide's own page and the part of the slide it fills. */
export interface LiveSlide {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly src: string;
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

/** Whether `name`, a slide's id or its number from 1, names the slide at `i`. */
export function namesSlide(name: string, id: string, i: number): boolean {
  return id === name || String(i + 1) === name;
}

const readDeck = (model: Model, view: ResolvedDeckView, text: string, res: DeckResources): ParsedDeck => parseDeck(text, (id) => boxName(model, id, res.away), deckSets(view, res));

/** What a deck's slides say, its box names and data sets filled in, with nothing drawn; undefined when its Markdown is missing. */
export function deckSlides(model: Model, view: ResolvedDeckView, res: DeckResources): readonly SlideContent[] | undefined {
  const text = docText(view, res.assets);
  return text === undefined ? undefined : readDeck(model, view, text, res).slides;
}

/** A deck's slides placed and drawn, or given `only`, the one slide it names; undefined when its Markdown is missing. */
export function drawDeck(model: Model, view: ResolvedDeckView, res: DeckResources & { readonly theme?: ThemeName }, opts: { readonly only?: string | undefined } = {}): DrawnDeck | undefined {
  const text = docText(view, res.assets);
  if (text === undefined) return undefined;
  // A deck in a file reads styles from beside it when nothing else holds them.
  const resolved = resolveStyle(view.style, res.styles ?? (view.dir !== undefined ? new FileStyleSource(view.dir) : undefined));
  const style = resolved.style;
  const theme = styledTheme(res.theme ?? (model.theme === 'dark' ? 'dark' : 'light'), style);
  const chrome = styledChrome(style, view.title);
  const parsed = readDeck(model, view, text, res);
  const pictures = new Map<string, { svg: string; w: number; h: number } | undefined>();
  const viewPicture = (id: string): { svg: string; w: number; h: number } | undefined => {
    // A view of another document of the workspace is drawn from that document's head (VAN-3040).
    const away = splitAway(id);
    if (away) return res.away ? awayPicture(res.away, away.document, away.ref, theme.name) : undefined;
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
      const path = docFileRef(view, f.ref);
      const at = res.slides?.href?.(path);
      if (at !== undefined) return at;
      const png = res.slides?.get(path);
      return png ? dataUrl('image/png', png) : undefined;
    }
    return assetHref(/^https?:/i.test(f.ref) ? f.ref : docFileRef(view, f.ref), res.assets);
  };
  // A picture's bytes, wherever its href points, so its size is read the same whether it is inlined or served by address.
  const fileOf = (f: SlideFigure): PictureFile | undefined => {
    const inline = /^data:([^;,]+);base64,(.*)$/.exec(f.ref);
    if (inline) return { mime: inline[1]!, bytes: new Uint8Array(Buffer.from(inline[2]!, 'base64')) };
    if (isHtmlSlide(f.ref)) {
      const png = res.slides?.get(docFileRef(view, f.ref));
      return png ? { mime: 'image/png', bytes: png } : undefined;
    }
    if (/^https?:/i.test(f.ref)) return undefined;
    const path = docFileRef(view, f.ref);
    const mime = mimeOf(path);
    const bytes = mime ? res.assets?.read(path) : undefined;
    return mime && bytes ? { mime, bytes } : undefined;
  };
  const figure: FigureDraw = (f) => {
    if (f.kind === 'view') {
      const p = viewPicture(f.ref);
      return p ? { svg: p.svg } : undefined;
    }
    const h = href(f);
    return h ? { href: h } : undefined;
  };
  const slides = parsed.slides.flatMap((content, i) => {
    if (opts.only !== undefined && !namesSlide(opts.only, content.id, i)) return [];
    const frame = layoutSlide(content, {
      number: i + 1,
      deckTitle: view.title,
      // An HTML slide is drawn at the slide's own size, so it takes its room whether its picture is drawn yet or not.
      figureSize: (f) => (f.kind === 'view' ? viewPicture(f.ref) : isHtmlSlide(f.ref) ? { w: RULES.slide.width, h: RULES.slide.height } : pictureSize(fileOf(f))),
      ...(style?.fonts ? { fonts: style.fonts } : {}),
      ...(chrome ? { chrome } : {}),
    });
    const live = liveOf(frame, (ref) => res.slides?.page?.(docFileRef(view, ref)));
    // A drawn slide is its picture edge to edge with nothing added, so that picture is the slide.
    const whole = content.layout === 'drawn' && frame.items.length === 1 ? frame.items[0] : undefined;
    const picture = whole?.kind === 'figure' && whole.figure.kind === 'picture' && isHtmlSlide(whole.figure.ref) ? res.slides?.get(docFileRef(view, whole.figure.ref)) : undefined;
    const drawn: DrawnSlide = {
      id: content.id,
      title: content.title,
      line: content.line,
      layout: content.layout,
      ...(content.notes !== undefined ? { notes: content.notes } : {}),
      ...(live ? { live } : {}),
      ...(picture ? { picture } : {}),
      frame,
      svg: linkSvgText(drawSlide(frame, content.layout === 'cover' ? coverTheme(theme, style) : theme, figure, `s${i}`, { ...(style?.logo ? { logo: theme.name === 'dark' ? (style.logo.dark ?? style.logo.href) : style.logo.href } : {}), ...(style?.cover ? { cover: style.cover.href } : {}) }), res.keys),
    };
    return [drawn];
  });
  return { view: view.id, parsed, slides, ...(style ? { style } : {}), styleProblems: resolved.problems, theme };
}

/** Where a slide's HTML figure shows live: its room, fitted to the slide's shape and centred as its picture is. */
function liveOf(frame: SlideFrame, page: (ref: string) => string | undefined): LiveSlide | undefined {
  for (const it of frame.items) {
    if (it.kind !== 'figure' || it.figure.kind !== 'picture' || !isHtmlSlide(it.figure.ref)) continue;
    const src = page(it.figure.ref);
    if (src === undefined) return undefined;
    const k = Math.min(it.w / RULES.slide.width, it.h / RULES.slide.height);
    const w = RULES.slide.width * k, h = RULES.slide.height * k;
    return { x: it.x + (it.w - w) / 2, y: it.y + (it.h - h) / 2, w, h, src };
  }
  return undefined;
}

/** A box's name, in this document or, as `document>id`, in another of the workspace; undefined when it is not there. */
function boxName(model: Model, id: string, away: AwaySource | undefined): string | undefined {
  const at = splitAway(id);
  if (!at) return model.nodes.get(id)?.name;
  return away ? away.model(at.document)?.nodes.get(at.ref)?.name : undefined;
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
interface PictureFile {
  readonly mime: string;
  readonly bytes: Uint8Array;
}

function pictureSize(file: PictureFile | undefined): { w: number; h: number } | undefined {
  if (!file) return undefined;
  const size = file.mime === 'image/svg+xml' ? declaredSize(new TextDecoder().decode(file.bytes)) : file.mime === 'image/jpeg' ? jpegSize(file.bytes) : pngSize(file.bytes);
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
    // An HTML slide is shown live in each reader's browser and drawn by the renderer: it looks the same in both only with faces it or the set carries.
    for (const [i, s] of deck.parsed.slides.entries()) {
      const ref = s.figure?.kind === 'picture' && isHtmlSlide(s.figure.ref) ? docFileRef(v, s.figure.ref) : undefined;
      if (ref === undefined || !res.assets?.read(ref)) continue;
      for (const p of slideFontProblems(ref, (path) => res.assets!.read(path))) say(s.line, 'deck-slide-font', `slide ${deck.slides[i]?.id ?? s.id}, ${ref}: ${p}`, 'Carry the face with @font-face and its file, or name a face of the slide font set first, such as "Inter", "Geist", or "Noto Sans" (guide#deck-slides)');
    }
    const views = new Map(model.views.map((x) => [x.id, x.kind]));
    const kindOf = (f: string): string | undefined => {
      const away = splitAway(f);
      return away ? (res.away ? awayView(res.away, away.document, away.ref)?.kind : 'relation') : views.get(f);
    };
    const unknown = [
      ...deck.parsed.nodes.filter((n) => boxName(model, n, res.away) === undefined && !(splitAway(n) && !res.away)).map((n) => `box ${n}`),
      ...deck.parsed.figures.filter((f) => { const k = kindOf(f); return k === undefined || k === 'doc' || k === 'deck' || isLiveView(k); }).map((f) => `view ${f}`),
      ...deck.parsed.files.filter((f) => !/^https?:/i.test(f) && ((!mimeOf(f) && !isHtmlSlide(f)) || res.assets?.read(docFileRef(v, f)) === undefined)).map((f) => `file ${f}`),
    ];
    // A document holds one form (VAN-3110): a deck in a diagram's document is the old shape, and the check names the move.
    if (model.views.some((x) => x.kind !== 'doc' && x.kind !== 'deck' && !isLiveView(x.kind))) out.push({ severity: 'warning', code: 'deck-elsewhere', message: `deck ${v.id} sits in a diagram's document, and a document holds one form`, path: `views.${v.id}`, hint: 'Move the deck to a document of its own: name this document\'s boxes as [[document>box]] and embed its pictures with ![](view:document>view)' });
    if (unknown.length) out.push({ severity: 'error', code: 'deck-unknown-target', message: `deck ${v.id} points at what does not exist: ${unknown.join(', ')}`, hint: 'Name a box id or a picture view, of this document or as document>id of another in the space, or an attached picture (svg, png, jpg, gif, webp)' });
  }
  return out;
}
