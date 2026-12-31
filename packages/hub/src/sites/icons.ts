/**
 * The icons of sites on the internet (VANW-7790). The hub fetches a site's
 * once and keeps it, so a reader's browser never tells a site that anybody
 * read a link to it. Every name and every redirect is held to a public
 * https address before it is fetched (`guard/outbound.ts`).
 */
import { mayFetch, resolved, type Resolve } from '../guard/outbound.ts';
import { appIconAt } from '../sprout/apps.ts';

export interface SiteIcon {
  readonly type: string;
  readonly bytes: Uint8Array;
}

const ICON_BYTES = 100_000;
const PAGE_BYTES = 300_000;
const TAKES_MS = 5_000;
const REDIRECTS = 4;

interface Got {
  readonly url: URL;
  readonly type: string;
  readonly bytes: Uint8Array;
}

/** The part of a host's name its owner holds, near enough to tell two owners apart. */
const owner = (url: URL): string => url.hostname.split('.').slice(-2).join('.');

/** Whether a redirect hands the reader to somebody else's sign-in page, whose icon is not the site's own. */
const signsIn = (from: URL, to: URL): boolean => owner(from) !== owner(to) && ['client_id', 'SAMLRequest', 'redirect_uri', 'redirect_url'].some((name) => to.searchParams.has(name));

/** One thing off the internet, each redirect held to the same rule, and no more of it than `most`; none when it is not there, not allowed, behind another site's sign-in, or too big. */
async function got(fetcher: typeof fetch, resolve: Resolve, from: URL, most: number, cut: boolean, signal: AbortSignal): Promise<Got | undefined> {
  let url = from;
  for (let i = 0; i <= REDIRECTS; i++) {
    if (url.port !== '' || !(await mayFetch(url, resolve))) return undefined;
    const res = await fetcher(url.href, { redirect: 'manual', signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; site-icon)', accept: '*/*' } });
    const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (to) {
      await res.body?.cancel();
      const next = new URL(to, url);
      if (signsIn(url, next)) return undefined;
      url = next;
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

/** A site's icon: an app's from where its maker keeps it, else from the ones the site's first page names or from where one always was; none when it has none. */
export async function fetchSiteIcon(fetcher: typeof fetch, host: string, resolve: Resolve = resolved): Promise<SiteIcon | undefined> {
  const quiet = (url: URL, most: number, cut: boolean, signal: AbortSignal): Promise<Got | undefined> => got(fetcher, resolve, url, most, cut, signal).catch(() => undefined);
  const first = AbortSignal.timeout(TAKES_MS);
  const app = appIconAt(host);
  const own = app && (await quiet(new URL(app), ICON_BYTES, false, first));
  const drawn = own && pictureOf(own.bytes);
  if (drawn) return { type: drawn, bytes: own.bytes };
  // A source's site is said without its www, and some answer only with it.
  const page = (await quiet(new URL(`https://${host}/`), PAGE_BYTES, true, first)) ?? (await quiet(new URL(`https://www.${host}/`), PAGE_BYTES, true, first));
  const at = page?.url ?? new URL(`https://${host}/`);
  const named = page ? iconsIn(Buffer.from(page.bytes).toString('utf8')).slice(0, 3) : [];
  // The icons have a time of their own, so a first page that never answers does not take theirs.
  const then = AbortSignal.timeout(TAKES_MS);
  for (const href of [...named, '/favicon.ico']) {
    if (!URL.canParse(href, at)) continue;
    const icon = await quiet(new URL(href, at), ICON_BYTES, false, then);
    const type = icon && pictureOf(icon.bytes);
    if (type) return { type, bytes: icon.bytes };
  }
  return undefined;
}
