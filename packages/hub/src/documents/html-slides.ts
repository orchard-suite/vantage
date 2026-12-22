/**
 * A deck's HTML slides (VAN-3033). An author writes a finished slide as
 * HTML, as for any slide software, and names it as a drawn slide's
 * picture. The hub makes each one a page that carries all it draws, which
 * a reader's browser shows live, and the renderer beside the hub draws the
 * same page to a picture, kept by the hash of the page, so a slide is drawn
 * once however often the deck is. A render reads only kept pictures and
 * never waits on a draw: the pictures it lacks are drawn after it, in the
 * background (`worker/pictures.ts`), at twice the slide's size, for every
 * export. A caller that waits on a picture (an agent's look at a slide)
 * asks the renderer to draw it first, at the size it asks for: a look
 * takes the slide at its own size, a quarter of the pixels, kept apart
 * from the export's picture. A few slides
 * are asked for at once, so the renderer is never idle while a deck waits;
 * an ask for one slide draws only that slide; and a caller that gives up
 * asks for no more.
 */
import { loadStored } from './model.ts';
import { docFileRef, isHtmlSlide, parseDeck, slidePage } from '@vantage/render';
import type { AppContext } from '../context.ts';
import { sha256Bytes } from '../crypto.ts';
import type { DeckDataRead } from './deck-data.ts';

/** Changes when what the renderer draws changes, so every slide is drawn again. */
const RENDERER_GENERATION = 2;
/** A slide's size in CSS pixels. */
const SLIDE = { width: 1920, height: 1080 } as const;
/** How many device pixels a CSS pixel takes: twice for every export and copy, once for a look at the slide alone. */
export type SlideScale = 1 | 2;
/** How long the hub waits on the renderer for one slide. */
const DRAW_WAIT_MS = 30_000;
/** How many slides one caller asks the renderer for at once: enough to keep its draws busy. */
const DRAWS_AT_ONCE = 4;

/** One slide of a deck, as `deck#slide` names it: its id, or its number from 1. */
export interface OneSlide {
  readonly view: string;
  readonly slide: string;
}

/** The HTML slides a version's decks name, by their path from the document's folder; given `only`, that one slide's. */
export function htmlSlidePaths(yaml: string, files: Readonly<Record<string, Uint8Array>>, only?: OneSlide): string[] {
  const out = new Set<string>();
  for (const v of loadStored(yaml).model?.views ?? []) {
    if (v.kind !== 'deck' || (only && v.id !== only.view)) continue;
    const text = v.text ?? (v.file !== undefined && files[v.file] ? new TextDecoder().decode(files[v.file]) : undefined);
    if (text === undefined) continue;
    const deck = parseDeck(text, () => undefined);
    if (only) {
      const one = deck.slides.find((s, i) => s.id === only.slide || String(i + 1) === only.slide);
      if (one?.figure?.kind === 'picture' && isHtmlSlide(one.figure.ref)) out.add(docFileRef(v, one.figure.ref));
    } else for (const f of deck.files) if (isHtmlSlide(f)) out.add(docFileRef(v, f));
  }
  return [...out];
}

/** Whether any HTML slide the document carries has no picture among `slides`. */
export function missingPictures(yaml: string, files: Readonly<Record<string, Uint8Array>>, slides: Readonly<Record<string, Uint8Array>> | undefined): boolean {
  return htmlSlidePaths(yaml, files).some((path) => files[path] !== undefined && slides?.[path] === undefined);
}

/** An HTML slide's page and the hash of its bytes. */
export interface SlidePage {
  readonly bytes: Uint8Array;
  readonly hash: string;
}

/** Each version's pages, made once however many parts of a render ask: by the files they are made from. */
const madePages = new WeakMap<Readonly<Record<string, Uint8Array>>, Map<string, Promise<SlidePage | undefined>>>();

/** The page an HTML slide is shown and drawn as; undefined when the slide is not attached. */
export function slidePageOf(path: string, files: Readonly<Record<string, Uint8Array>>): Promise<SlidePage | undefined> {
  let made = madePages.get(files);
  if (!made) madePages.set(files, (made = new Map()));
  let page = made.get(path);
  if (!page) {
    const text = slidePage(path, (p) => files[p]);
    const bytes = text === undefined ? undefined : new TextEncoder().encode(text);
    page = bytes ? sha256Bytes(bytes).then((hash) => ({ bytes, hash })) : Promise.resolve(undefined);
    made.set(path, page);
  }
  return page;
}

/** Where an HTML slide's picture is kept: the hash of the page it is drawn from and its scale, so it changes when anything the slide draws does. Undefined when the slide is not attached. */
export async function htmlSlideKey(path: string, files: Readonly<Record<string, Uint8Array>>, scale: SlideScale = 2): Promise<string | undefined> {
  const page = await slidePageOf(path, files);
  return page ? `slides/${await sha256Bytes(new TextEncoder().encode(`${RENDERER_GENERATION}\n${page.hash}${scale === 2 ? '' : `\n@${scale}`}`))}` : undefined;
}

/**
 * Each HTML slide's picture as PNG bytes: kept, or drawn now when the read
 * is live and a renderer is configured. `only` narrows it to one slide;
 * `waiting` says a caller waits on it, so the renderer draws it first;
 * `scale` is the size it is drawn at, twice the slide's unless asked;
 * `signal` stops asking once its caller gave up.
 */
export async function htmlSlidesFor(ctx: AppContext, yaml: string, files: Readonly<Record<string, Uint8Array>>, read: DeckDataRead, opts: { only?: OneSlide | undefined; signal?: AbortSignal | undefined; waiting?: boolean | undefined; scale?: SlideScale | undefined } = {}): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  const todo: { path: string; key: string }[] = [];
  const scale = opts.scale ?? 2;
  for (const path of htmlSlidePaths(yaml, files, opts.only)) {
    if (!files[path]) continue;
    const key = (await htmlSlideKey(path, files, scale))!;
    const kept = await ctx.blob.get(key);
    if (kept) out[path] = kept;
    else todo.push({ path, key });
  }
  const renderer = ctx.config.SLIDE_RENDERER_URL;
  if (read !== 'live' || !renderer || !todo.length) return out;
  const next = (): { path: string; key: string } | undefined => (opts.signal?.aborted ? undefined : todo.shift());
  const drawEach = async (): Promise<void> => {
    for (let s = next(); s; s = next()) {
      // Another caller, such as an agent's ask for this slide, may have kept it since the list was made.
      const kept = await ctx.blob.get(s.key);
      const png = kept ?? (await drawOne(ctx, renderer, s.path, files, { signal: opts.signal, waiting: opts.waiting === true, scale }));
      if (!png) continue;
      if (!kept) {
        const put = ctx.blob.put(s.key, png, 'image/png');
        // A caller who waits has its picture before it is kept; the background's are kept before it moves on.
        if (opts.waiting) put.catch((e: Error) => ctx.log.warn('slide.unkept', { path: s.path, error: e.message }));
        else await put;
      }
      out[s.path] = png;
    }
  };
  await Promise.all(Array.from({ length: Math.min(DRAWS_AT_ONCE, todo.length) }, drawEach));
  return out;
}

/** One slide drawn by the renderer, or undefined with why in the log. */
async function drawOne(ctx: AppContext, renderer: string, path: string, files: Readonly<Record<string, Uint8Array>>, opts: { signal: AbortSignal | undefined; waiting: boolean; scale: SlideScale }): Promise<Uint8Array | undefined> {
  const started = Date.now();
  const { signal } = opts;
  try {
    const page = await slidePageOf(path, files);
    if (!page) return undefined;
    const wait = AbortSignal.timeout(DRAW_WAIT_MS);
    const res = await ctx.fetch(`${renderer}/render${opts.waiting ? '?first=1' : ''}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // The page carries every file it draws; the renderer keeps the slide font set itself.
      body: JSON.stringify({ html: new TextDecoder().decode(page.bytes), path: 'slide.html', files: {}, ...SLIDE, scale: opts.scale }),
      signal: signal ? AbortSignal.any([wait, signal]) : wait,
    });
    if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
    const png = new Uint8Array(await res.arrayBuffer());
    ctx.log.info('slide.drawn', { path, ms: Date.now() - started, bytes: png.byteLength, waiting: opts.waiting, scale: opts.scale });
    return png;
  } catch (e) {
    ctx.log.warn('slide.unread', { path, ms: Date.now() - started, error: (e as Error).message, ...(signal?.aborted ? { gaveUp: true } : {}) });
    return undefined;
  }
}
