/**
 * A document's pages of words as one file, a PDF or a Word file: drawn on
 * the render pool, and a PDF printed by the renderer beside the hub. An
 * export, a publication, and a file made in a person's own store all come
 * here.
 */
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import type { PageCopyTask } from '../render/page-copy-task.ts';

/** The longest a page may take to print. */
const PRINT_MS = 60_000;

/** Why a hub with no renderer prints nothing. */
export const NO_PRINTER = 'this hub has no renderer to print a PDF with: make a Word file, .docx, in its place, or ask an admin to turn the renderer on';

/** A page of HTML printed to a PDF by the renderer beside the hub. */
async function printed(ctx: AppContext, html: string): Promise<Uint8Array> {
  const renderer = ctx.config.SLIDE_RENDERER_URL;
  if (!renderer) throw new HttpError(503, NO_PRINTER);
  const res = await ctx.fetch(`${renderer}/print?first=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ html, path: 'page.html', files: {} }), signal: AbortSignal.timeout(PRINT_MS) }).catch((err: unknown) => {
    throw new HttpError(503, `the PDF could not be printed: ${(err as Error).message}`);
  });
  if (!res.ok) throw new HttpError(503, `the PDF could not be printed: the renderer answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** The pages as a Word file or a PDF; none when the document holds no page of words, or none that is named. */
export async function wordsFile(ctx: AppContext, copy: Omit<PageCopyTask, 'hub' | 'as'>, kind: 'word' | 'pdf'): Promise<Uint8Array | undefined> {
  const out = await ctx.render.run('pageCopy', { ...copy, hub: ctx.config.PUBLIC_URL, as: kind === 'word' ? 'word' : 'html' });
  if ('word' in out) return out.word;
  return 'html' in out ? printed(ctx, out.html) : undefined;
}
