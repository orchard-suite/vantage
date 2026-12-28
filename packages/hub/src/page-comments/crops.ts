/**
 * The small picture of the slide's part a comment points at (VAN-5068),
 * drawn when the comment is saved and kept in its person's own store beside
 * the pictures they add. It shows the part as it was when they wrote, so one
 * asked for later is drawn only while the deck has not changed since.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { resourceInputs } from '../documents/assets.ts';
import { parseAddress } from '../text/address.ts';
import { requireDocumentAt } from '../text/things.ts';
import { freshnessDays, observedForDocument } from '../worker/artifacts.ts';
import type { PageComment, SlideAnchor } from './contract.ts';

/** How wide a kept crop is, in pixels: three times the most it is shown at. */
const WIDTH = 240;
/** The tallest a crop gets, as a part of its width; a taller part shows its top. */
const TALLEST = 0.75;
const HASH = 16;

const prefixOf = (userId: string, commentId: string): string => `comments/${userId}/crops/${commentId}-`;

/** One key for one part of one slide, so a comment moved to another part has another picture. */
async function keyOf(userId: string, c: PageComment, a: SlideAnchor): Promise<string> {
  const at = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([c.address, a.view, a.slide, a.region.x, a.region.y, a.region.w, a.region.h]))));
  return `${prefixOf(userId, c.id)}${Buffer.from(at).toString('hex').slice(0, HASH)}.png`;
}

/** What is being drawn now: a second ask for one picture waits for the first. */
const drawing = new WeakMap<AppContext, Map<string, Promise<Uint8Array | undefined>>>();

/** The picture of a comment's part: as kept, or drawn now; none when the comment is on no slide, or the deck changed since it was written. */
export async function cropFor(ctx: AppContext, p: Principal, c: PageComment): Promise<Uint8Array | undefined> {
  const a = c.anchor;
  if (a.kind !== 'slide' || !c.address || a.region.w <= 0 || a.region.h <= 0) return undefined;
  const key = await keyOf(p.userId, c, a);
  const kept = await ctx.blob.get(key);
  if (kept) return kept;
  const now = drawing.get(ctx) ?? new Map<string, Promise<Uint8Array | undefined>>();
  drawing.set(ctx, now);
  let made = now.get(key);
  if (!made) {
    made = draw(ctx, p, c, a, key).finally(() => now.delete(key));
    now.set(key, made);
  }
  return made;
}

async function draw(ctx: AppContext, p: Principal, c: PageComment, a: SlideAnchor, key: string): Promise<Uint8Array | undefined> {
  const at = parseAddress(c.address!);
  if (at.kind !== 'document') return undefined;
  const { doc, head } = await requireDocumentAt(ctx, p, at, 'viewer');
  if (new Date(head.created_at).getTime() > Date.parse(c.createdAt)) return undefined;
  const slide = { view: a.view, slide: String(a.slide + 1) };
  const [resources, observed, thresholdDays] = await Promise.all([
    resourceInputs(ctx, { orgId: doc.org_id, workspaceId: doc.workspace_id, attachments: head.attachments, yaml: head.yaml, read: 'live', slide, scale: 1, waiting: true }),
    observedForDocument(ctx, doc, head),
    freshnessDays(ctx, doc.workspace_id),
  ]);
  const { drawn } = await ctx.render.run('savedDraw', { yaml: head.yaml, imports: head.imports, resources, observed: observed.model, thresholdDays, draw: { view: { view: `${slide.view}#${slide.slide}`, format: 'png', scale: 1 } } });
  if (!drawn) return undefined;
  const size = pngSize(drawn.bytes);
  const x = a.region.x * size.w, y = a.region.y * size.h, w = a.region.w * size.w;
  const h = Math.min(a.region.h * size.h, w * TALLEST);
  const height = Math.max(1, Math.round((h / w) * WIDTH));
  const picture = Buffer.from(drawn.bytes).toString('base64');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${height}" viewBox="${x} ${y} ${w} ${h}"><image width="${size.w}" height="${size.h}" xlink:href="data:image/png;base64,${picture}"/></svg>`;
  const crop = await ctx.render.run('png', { svg, scale: 1 });
  await ctx.blob.put(key, crop, 'image/png');
  return crop;
}

/** A PNG's own size, from its header. */
function pngSize(b: Uint8Array): { readonly w: number; readonly h: number } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: v.getUint32(16), h: v.getUint32(20) };
}

/** Takes away every picture kept of a comment that was removed. */
export async function dropCrops(ctx: AppContext, userId: string, commentId: string): Promise<void> {
  for (const key of await ctx.blob.list(prefixOf(userId, commentId))) await ctx.blob.delete(key);
}
