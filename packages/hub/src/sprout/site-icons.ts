/**
 * The icon of a site a chat read a page of (VANW-7618). The hub fetches it
 * once and keeps it, so a reader's browser never tells the site it was
 * read. Only a site that a turn of the conversation read is ever asked,
 * over https, at a public address (`guard/outbound.ts`): every name and
 * every redirect is held to that before it is fetched.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { HOST, mayFetch, resolved, type Resolve } from '../guard/outbound.ts';

export interface SiteIcon {
  readonly type: string;
  readonly bytes: Uint8Array;
}

const ICON_BYTES = 100_000;
const PAGE_BYTES = 300_000;
const TAKES_MS = 5_000;
const REDIRECTS = 4;
/** A site that had no icon is asked again after this long. */
const AGAIN = "interval '7 days'";

interface Got {
  readonly url: URL;
  readonly type: string;
  readonly bytes: Uint8Array;
}

/** One thing off the internet, each redirect held to the same rule, and no more of it than `most`; none when it is not there, not allowed, or too big. */
async function got(fetcher: typeof fetch, resolve: Resolve, from: URL, most: number, cut: boolean, signal: AbortSignal): Promise<Got | undefined> {
  let url = from;
  for (let i = 0; i <= REDIRECTS; i++) {
    if (url.port !== '' || !(await mayFetch(url, resolve))) return undefined;
    const res = await fetcher(url.href, { redirect: 'manual', signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; site-icon)', accept: '*/*' } });
    const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (to) {
      await res.body?.cancel();
      url = new URL(to, url);
      continue;
    }
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = res.ok ? res.body?.getReader() : undefined;
    if (!reader) return undefined;
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      parts.push(part.value);
      size += part.value.length;
      if (size <= most) continue;
      await reader.cancel();
      if (!cut) return undefined;
      break;
    }
    return { url, type: (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase(), bytes: new Uint8Array(Buffer.concat(parts)) };
  }
  return undefined;
}

const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m?.[1] ?? m?.[2] ?? m?.[3];
};

/** The icons a page names, the sharpest at a small size first. */
export function iconsIn(html: string): string[] {
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].flatMap(([tag]) => {
    const rel = attr(tag, 'rel')?.toLowerCase().split(/\s+/) ?? [];
    const href = attr(tag, 'href')?.replace(/&amp;/g, '&');
    if (!href || !(rel.includes('icon') || rel.includes('apple-touch-icon'))) return [];
    const size = Number(/(\d+)x/i.exec(attr(tag, 'sizes') ?? '')?.[1] ?? 0);
    const drawn = /svg/i.test(attr(tag, 'type') ?? '') || /\.svg(\?|$)/i.test(href);
    return [{ href, fit: drawn ? 0 : size >= 32 && size <= 96 ? 1 : rel.includes('icon') ? 2 : 3 }];
  });
  return links.sort((a, b) => a.fit - b.fit).map((l) => l.href);
}

/** What kind of picture bytes are, by the bytes themselves; none for what is no picture. */
function pictureOf(bytes: Uint8Array): string | undefined {
  const head = Buffer.from(bytes.subarray(0, 512)).toString('latin1');
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\x00\x00\x01\x00')) return 'image/x-icon';
  if (head.startsWith('GIF8')) return 'image/gif';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  if (/^\s*(?:\xef\xbb\xbf)?(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE svg[\s\S]*?>\s*)?<svg[\s>]/i.test(head)) return 'image/svg+xml';
  return undefined;
}

/** A site's icon, from the ones its first page names or from where one always was; none when it has none. */
export async function fetchSiteIcon(fetcher: typeof fetch, host: string, resolve: Resolve = resolved): Promise<SiteIcon | undefined> {
  const signal = AbortSignal.timeout(TAKES_MS);
  const quiet = (url: URL, most: number, cut: boolean): Promise<Got | undefined> => got(fetcher, resolve, url, most, cut, signal).catch(() => undefined);
  // A source's site is said without its www, and some answer only with it.
  const page = (await quiet(new URL(`https://${host}/`), PAGE_BYTES, true)) ?? (await quiet(new URL(`https://www.${host}/`), PAGE_BYTES, true));
  const at = page?.url ?? new URL(`https://${host}/`);
  const named = page ? iconsIn(Buffer.from(page.bytes).toString('utf8')).slice(0, 3) : [];
  for (const href of [...named, '/favicon.ico']) {
    if (!URL.canParse(href, at)) continue;
    const icon = await quiet(new URL(href, at), ICON_BYTES, false);
    const type = icon && pictureOf(icon.bytes);
    if (type) return { type, bytes: icon.bytes };
  }
  return undefined;
}

/** Whether a turn of a conversation read a page of a site. */
const readBy = async (ctx: AppContext, conversationId: string, host: string): Promise<boolean> =>
  (await maybe(ctx.db, `select 1 as read from sprout_events where conversation_id = $1 and body->>'kind' = 'turn.things' and body->'sources' @> $2::jsonb limit 1`, [conversationId, JSON.stringify([{ site: host }])])) !== undefined;

const asked = new Map<string, Promise<SiteIcon | undefined>>();

/** The icon of a site a conversation read, kept from the first time anybody's needed it; none for a site it did not read, or that has none. */
export async function siteIcon(ctx: AppContext, conversationId: string, host: string): Promise<SiteIcon | undefined> {
  if (!HOST.test(host) || !(await readBy(ctx, conversationId, host))) return undefined;
  const kept = await maybe<{ type: string | null; bytes: Uint8Array | null }>(ctx.db, `select type, bytes from sprout_site_icons where host = $1 and (type is not null or fetched_at > now() - ${AGAIN})`, [host]);
  if (kept) return kept.type && kept.bytes ? { type: kept.type, bytes: kept.bytes } : undefined;
  const under = asked.get(host);
  if (under) return under;
  const now = fetchSiteIcon(ctx.fetch, host)
    .then(async (icon) => {
      await ctx.db.query('insert into sprout_site_icons (host, type, bytes) values ($1, $2, $3) on conflict (host) do update set type = excluded.type, bytes = excluded.bytes, fetched_at = now()', [host, icon?.type ?? null, icon?.bytes ?? null]);
      return icon;
    })
    .finally(() => asked.delete(host));
  asked.set(host, now);
  return now;
}
