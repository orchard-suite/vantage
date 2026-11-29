/**
 * A deck's HTML slides drawn to pictures (VAN-3033). An author writes a
 * finished slide as HTML, as for any slide software, and names it as a
 * drawn slide's picture. The hub sends it, with the files it names, to the
 * slide renderer beside it, and keeps the picture by the hash of what it
 * drew from, so a slide is drawn once however often the deck is. A save's
 * check and a render with no renderer use only what was kept.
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

/** The HTML slides a version's decks name, by their path from the document's folder. */
export function htmlSlidePaths(yaml: string, files: Readonly<Record<string, Uint8Array>>): string[] {
  const out = new Set<string>();
  for (const v of loadStored(yaml).model?.views ?? []) {
    if (v.kind !== 'deck') continue;
    const text = v.text ?? (v.file !== undefined && files[v.file] ? new TextDecoder().decode(files[v.file]) : undefined);
    if (text === undefined) continue;
    for (const f of parseDeck(text, () => undefined).files) if (isHtmlSlide(f)) out.add(docFileRef(v, f));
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

/** Each HTML slide's picture as PNG bytes: kept, or drawn now when the render reads live and a renderer is configured. */
export async function htmlSlidesFor(ctx: AppContext, yaml: string, files: Readonly<Record<string, Uint8Array>>, read: DeckDataRead): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {};
  for (const path of htmlSlidePaths(yaml, files)) {
    const html = files[path];
    if (!html) continue;
    const deps = slideDeps(path, files);
    const key = (await htmlSlideKey(path, files))!;
    const kept = await ctx.blob.get(key);
    if (kept) {
      out[path] = kept;
      continue;
    }
    if (read !== 'live' || !ctx.config.SLIDE_RENDERER_URL) continue;
    const started = Date.now();
    try {
      const res = await ctx.fetch(`${ctx.config.SLIDE_RENDERER_URL}/render`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ html: new TextDecoder().decode(html), path, files: Object.fromEntries(deps.map((p) => [p, Buffer.from(files[p]!).toString('base64')])), ...SLIDE }),
        signal: AbortSignal.timeout(DRAW_WAIT_MS),
      });
      if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
      const png = new Uint8Array(await res.arrayBuffer());
      await ctx.blob.put(key, png, 'image/png');
      out[path] = png;
      ctx.log.info('slide.drawn', { path, ms: Date.now() - started, bytes: png.byteLength });
    } catch (e) {
      ctx.log.warn('slide.unread', { path, ms: Date.now() - started, error: (e as Error).message });
    }
  }
  return out;
}
