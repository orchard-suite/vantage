/**
 * A deck's HTML slides drawn to pictures (VAN-3033). An author writes a
 * finished slide as HTML, as for any slide software, and names it as a
 * drawn slide's picture. The hub sends it, with the files it names, to the
 * slide renderer beside it, and keeps the picture by the hash of what it
 * drew from, so a slide is drawn once however often the deck is. A save's
 * check and a render with no renderer use only what was kept. A few slides
 * are asked for at once, so the renderer is never idle while a deck waits;
 * an ask for one slide draws only that slide; and a caller that gives up
 * asks for no more.
 */
import { loadStored } from './model.ts';
import { docFileRef, isHtmlSlide, parseDeck, slideFiles } from '@vantage/render';
import type { AppContext } from '../context.ts';
import { sha256Bytes } from '../crypto.ts';
import type { DeckDataRead } from './deck-data.ts';

/** Changes when what the renderer draws changes, so every slide is drawn again. */
const RENDERER_GENERATION = 1;
/** A slide's size in CSS pixels, and how many device pixels each takes. */
const SLIDE = { width: 1920, height: 1080, scale: 2 } as const;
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

function slideDeps(path: string, files: Readonly<Record<string, Uint8Array>>): string[] {
  return slideFiles(path, (p) => files[p]).filter((p) => files[p] !== undefined).sort();
}

/** Where an HTML slide's picture is kept: the hash of the slide and every file it names, so it changes when what it draws from does. Undefined when the slide is not attached. */
export async function htmlSlideKey(path: string, files: Readonly<Record<string, Uint8Array>>): Promise<string | undefined> {
  const html = files[path];
  if (!html) return undefined;
  const deps = slideDeps(path, files);
  const parts = [new TextEncoder().encode(`${RENDERER_GENERATION}\n${path}\n`), html, ...deps.flatMap((p) => [new TextEncoder().encode(`\n${p}\n`), files[p]!])];
  const joined = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) (joined.set(p, at), (at += p.byteLength));
  return `slides/${await sha256Bytes(joined)}`;
}

/** Each HTML slide's picture as PNG bytes: kept, or drawn now when the render reads live and a renderer is configured. `only` narrows it to one slide; `signal` stops asking once its caller gave up. */
export async function htmlSlidesFor(ctx: AppContext, yaml: string, files: Readonly<Record<string, Uint8Array>>, read: DeckDataRead, opts: { only?: OneSlide | undefined; signal?: AbortSignal | undefined } = {}): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  const todo: { path: string; key: string }[] = [];
  for (const path of htmlSlidePaths(yaml, files, opts.only)) {
    if (!files[path]) continue;
    const key = (await htmlSlideKey(path, files))!;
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
      const png = kept ?? (await drawOne(ctx, renderer, s.path, files, opts.signal));
      if (!png) continue;
      if (!kept) await ctx.blob.put(s.key, png, 'image/png');
      out[s.path] = png;
    }
  };
  await Promise.all(Array.from({ length: Math.min(DRAWS_AT_ONCE, todo.length) }, drawEach));
  return out;
}

/** One slide drawn by the renderer, or undefined with why in the log. */
async function drawOne(ctx: AppContext, renderer: string, path: string, files: Readonly<Record<string, Uint8Array>>, signal: AbortSignal | undefined): Promise<Uint8Array | undefined> {
  const started = Date.now();
  const deps = slideDeps(path, files);
  try {
    const wait = AbortSignal.timeout(DRAW_WAIT_MS);
    const res = await ctx.fetch(`${renderer}/render`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ html: new TextDecoder().decode(files[path]!), path, files: Object.fromEntries(deps.map((p) => [p, Buffer.from(files[p]!).toString('base64')])), ...SLIDE }),
      signal: signal ? AbortSignal.any([wait, signal]) : wait,
    });
    if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
    const png = new Uint8Array(await res.arrayBuffer());
    ctx.log.info('slide.drawn', { path, ms: Date.now() - started, bytes: png.byteLength });
    return png;
  } catch (e) {
    ctx.log.warn('slide.unread', { path, ms: Date.now() - started, error: (e as Error).message, ...(signal?.aborted ? { gaveUp: true } : {}) });
    return undefined;
  }
}
