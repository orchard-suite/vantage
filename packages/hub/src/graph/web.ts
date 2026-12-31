/**
 * Web pages a line quotes (VAN-3221). The hub reads the page once when the
 * line is written, to find the quote, and again each day, to see that the
 * page still says it. It keeps the quote and when it looked, never the
 * page: a paper is linked, never copied.
 */
import { saysQuote } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { publicFetch } from '../guard/outbound.ts';

/** The most of a page the hub reads, the most redirects it follows, and how long it waits for an answer. */
const PAGE_MAX = 5_000_000;
const HOPS_MAX = 5;
const WAIT_MS = 15_000;
/** The most pages one pass reads, and how many at once. */
const A_PASS = 400;
const AT_ONCE = 5;

/** What a look at a page found. `kept`: the site says it did not change since the last look. */
export type Look = { readonly at: 'text'; readonly text: string; readonly etag: string | null; readonly modified: string | null } | { readonly at: 'kept' } | { readonly at: 'gone' } | { readonly at: 'unread'; readonly why: string };

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', hellip: '\u2026' };
const char = (code: number): string => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ');

/** The words of an HTML page, with its tags, scripts, and styles out. */
export function wordsOfHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/?(?:a|abbr|b|cite|code|em|i|mark|q|s|small|span|strong|sub|sup|u|wbr)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, n: string) => char(parseInt(n, 16)))
    .replace(/&#(\d{1,7});/g, (_, n: string) => char(Number(n)))
    .replace(/&([a-z]+);/gi, (all, name: string) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/\s+/g, ' ')
    .trim();
}

async function bodyOf(res: Response): Promise<string | undefined> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.byteLength;
    if (size > PAGE_MAX) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Reads a public page. Each redirect is checked as the first address was, and nothing of the hub or its reader is sent. */
export async function lookAt(ctx: Pick<AppContext, 'fetch' | 'resolveHost'>, url: string, since: { readonly etag: string | null; readonly modified: string | null } = { etag: null, modified: null }): Promise<Look> {
  let at = url;
  try {
    const call = publicFetch(ctx.fetch, ctx.resolveHost);
    for (let hop = 0; hop <= HOPS_MAX; hop++) {
      const res = await call(at, { signal: AbortSignal.timeout(WAIT_MS), headers: { accept: 'text/html, text/plain;q=0.9, */*;q=0.1', 'user-agent': 'Mozilla/5.0 (compatible; quote-check)', ...(since.etag ? { 'if-none-match': since.etag } : {}), ...(since.modified ? { 'if-modified-since': since.modified } : {}) } });
      if (res.status === 304) return { at: 'kept' };
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (next) {
        await res.body?.cancel();
        at = new URL(next, at).href;
        continue;
      }
      if (res.status === 404 || res.status === 410) return { at: 'gone' };
      if (!res.ok) return { at: 'unread', why: `the site answered ${res.status}` };
      const type = res.headers.get('content-type') ?? '';
      if (!/^(text\/|application\/(?:xhtml\+xml|json|xml))/i.test(type)) {
        await res.body?.cancel();
        return { at: 'unread', why: `it is ${type.split(';')[0] || 'no text'}, which the hub cannot look for words in` };
      }
      const body = await bodyOf(res);
      if (body === undefined) return { at: 'unread', why: 'it is too long to read' };
      return { at: 'text', text: /html|xml/i.test(type) ? wordsOfHtml(body) : body, etag: res.headers.get('etag'), modified: res.headers.get('last-modified') };
    }
    return { at: 'unread', why: 'it redirects too many times' };
  } catch (err) {
    return { at: 'unread', why: (err as Error).name === 'TimeoutError' ? 'the site did not answer in time' : (err as Error).message };
  }
}

/** A page a line quotes. */
export interface WebQuote {
  readonly url: string;
  readonly quote: string;
}

const pairKey = (q: WebQuote): string => `${q.url}\0${q.quote}`;

/** Of these quotes, the ones a look at their page has found and that still hold. */
export async function webHeld(db: Db, orgId: string, quotes: readonly WebQuote[]): Promise<ReadonlySet<string>> {
  if (!quotes.length) return new Set();
  return new Set((await db.query<WebQuote>('select url, quote from web_sources where org_id = $1 and url = any($2::text[]) and holds', [orgId, [...new Set(quotes.map((q) => q.url))]])).map(pairKey));
}
export const isHeld = (held: ReadonlySet<string>, q: WebQuote): boolean => held.has(pairKey(q));

/**
 * Looks for each quote on its page and keeps the ones it finds, before the
 * write that holds them opens its transaction. Answers why each other one
 * is refused, in words.
 */
export async function findOnWeb(ctx: AppContext, orgId: string, quotes: readonly WebQuote[]): Promise<{ readonly q: WebQuote; readonly why: string }[]> {
  const held = await webHeld(ctx.db, orgId, quotes);
  const left = quotes.filter((q) => !isHeld(held, q));
  const pages = new Map([...new Set(left.map((q) => q.url))].map((url) => [url, lookAt(ctx, url)]));
  const out: { q: WebQuote; why: string }[] = [];
  for (const q of left) {
    const look = await pages.get(q.url)!;
    if (look.at === 'text' && saysQuote(look.text, q.quote)) await keep(ctx.db, orgId, q, look);
    else out.push({ q, why: look.at === 'text' ? 'the page does not say those words' : look.at === 'gone' ? 'the page is not there' : `the hub could not read the page: ${look.at === 'unread' ? look.why : 'nothing came back'}` });
  }
  return out;
}

async function keep(db: Db, orgId: string, q: WebQuote, look: { readonly etag: string | null; readonly modified: string | null }): Promise<void> {
  await db.query(
    `insert into web_sources (org_id, url, quote, holds, etag, modified) values ($1, $2, $3, true, $4, $5)
       on conflict (org_id, url, quote) do update set holds = true, etag = excluded.etag, modified = excluded.modified, read_at = now()`,
    [orgId, q.url, q.quote, look.etag, look.modified],
  );
}

/**
 * Reads again each page a line rests on. A page that is gone, or that no
 * longer says a quote, puts its lines out of date; one that says it again
 * takes them back. A site that does not answer changes nothing.
 */
export async function readWebAgain(ctx: AppContext, orgId: string): Promise<{ read: number; lost: number }> {
  // A line no write holds any more needs no look, and a line that only points at a page is looked at for the page alone.
  await ctx.db.query("delete from web_sources w where org_id = $1 and read_at < now() - interval '1 hour' and not exists (select 1 from supports s where s.org_id = w.org_id and s.source_kind = 'web' and s.source = w.url and coalesce(s.quote, '') = w.quote)", [orgId]);
  await ctx.db.query("insert into web_sources (org_id, url, quote, read_at) select distinct org_id, source, coalesce(quote, ''), 'epoch'::timestamptz from supports where org_id = $1 and source_kind = 'web' on conflict do nothing", [orgId]);
  const pages = await ctx.db.query<{ url: string; quotes: string[]; etag: string | null; modified: string | null; held: boolean }>(
    `select url, array_agg(quote) as quotes, max(etag) as etag, max(modified) as modified, bool_and(holds) and count(distinct coalesce(etag, '')) = 1 as held
       from web_sources where org_id = $1 group by url order by min(read_at) limit ${A_PASS}`,
    [orgId],
  );
  let lost = 0;
  for (let i = 0; i < pages.length; i += AT_ONCE) {
    await Promise.all(
      pages.slice(i, i + AT_ONCE).map(async (page) => {
        // A page that lost a quote is read whole, however little the site says it changed.
        const look = await lookAt(ctx, page.url, page.held ? page : undefined);
        if (look.at === 'unread') return;
        for (const quote of page.quotes) {
          const holds = look.at === 'kept' || (look.at === 'text' && (quote === '' || saysQuote(look.text, quote)));
          if (!holds) lost++;
          await ctx.db.query('update web_sources set holds = $4, read_at = now(), etag = coalesce($5, etag), modified = coalesce($6, modified) where org_id = $1 and url = $2 and quote = $3', [orgId, page.url, quote, holds, look.at === 'text' ? look.etag : null, look.at === 'text' ? look.modified : null]);
        }
      }),
    );
  }
  ctx.log.info('graph.web.read', { orgId, pages: pages.length, lost });
  return { read: pages.length, lost };
}
