/**
 * What a thing rests on, as its page shows it (VAN-3221): the same answer
 * an agent reads at why/<address>, in words with each source a link here.
 * A page says only which reasons are there and which one broke; what a
 * claim's standing comes to is always said with why, never as a score.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { graphUnder } from '../graph/load.ts';
import type { Named } from '../graph/names.ts';
import { breaksOf, FATES, type Broken } from '../graph/say.ts';
import { outOfDate, staleOf } from '../graph/shape.ts';
import { plain, whyOf, whyOpen, type ClaimView, type ShownLine, type WhyView } from '../graph/why.ts';

/** The page that shows why something is believed, and what breaks if it is false. */
export const whyHref = (of: string): string => `/why?of=${encodeURIComponent(of)}`;

export interface WhyPage extends WhyView {
  /** What breaks if it is false, under a heading for each way. */
  readonly breaks: readonly { readonly title: string; readonly rows: readonly Broken[] }[];
  /** Claims that break and that the reader may not open. */
  readonly hidden: number;
}

/** What a page of its own shows of the thing it is about. */
export interface Rests {
  readonly claim: ClaimView;
  /** The page with all of it, and what breaks. */
  readonly href: string;
}

/** Names with their links as paths of this hub, where they lead into it. */
function here(ctx: AppContext): { readonly name: (n: Named) => Named; readonly claim: (c: ClaimView) => ClaimView } {
  const base = `${ctx.config.PUBLIC_URL}/`;
  const name = (n: Named): Named => (n.url?.startsWith(base) ? { ...n, url: n.url.slice(base.length - 1) } : n);
  const line = (l: ShownLine): ShownLine => ({ ...l, ...(l.source ? { source: name(l.source) } : {}), ...(l.rests ? { rests: l.rests.map(line) } : {}) });
  return { name, claim: (c) => ({ ...c, claim: name(c.claim), lines: c.lines.map(line) }) };
}

/** What the record or item its reader has open rests on; undefined when it says nothing. */
export async function restsOf(ctx: AppContext, p: Principal, on: { readonly id: string; readonly key: string; readonly title: string }): Promise<Rests | undefined> {
  const claim = await whyOpen(ctx, p, { id: on.id, named: { name: on.title, key: on.key, address: on.key } }, plain);
  return claim && { claim: here(ctx).claim(claim), href: whyHref(on.key) };
}

/** The passages of an open conflict that their record no longer says, a sentence each. */
export async function movedPassages(ctx: AppContext, p: Principal, n: number): Promise<readonly string[]> {
  return (await whyOf(ctx, p, `conflicts/${n}`, plain)).claims.flatMap((c) => c.stale);
}

/** How a document's claims stand, for the line under its title. */
export interface DocClaims {
  /** The claims it holds. */
  readonly held: number;
  /** Its claims, boxes, and pages whose reason moved; code that moved is said by the page's own mark. */
  readonly stale: number;
  readonly href: string;
}

export async function claimsOfDoc(ctx: AppContext, orgId: string, documentId: string, address: string): Promise<DocClaims | undefined> {
  const rows = await ctx.dbRead.query<{ claim: string; held: boolean }>("select claim, bool_or(slot = 'claim') as held from supports where org_id = $1 and holder_id = $2 and source_kind is distinct from 'code' group by claim", [orgId, documentId]);
  if (!rows.length) return undefined;
  const g = await graphUnder(ctx, orgId, rows.map((r) => r.claim));
  const stale = staleOf(g);
  const held = rows.filter((r) => r.held).length;
  const out = rows.filter((r) => (g.lines.get(r.claim) ?? []).some((l) => l.source_kind !== 'code' && outOfDate(l, stale))).length;
  return held || out ? { held, stale: out, href: whyHref(address) } : undefined;
}

export async function whyPage(ctx: AppContext, p: Principal, of: string): Promise<WhyPage> {
  const [w, b] = await Promise.all([whyOf(ctx, p, of, plain), breaksOf(ctx, p, of)]);
  const { name, claim } = here(ctx);
  return {
    of: name(w.of),
    claims: w.claims.map(claim),
    whole: w.whole && b.whole,
    breaks: FATES.flatMap(([fate, title]) => {
      const rows = b.broken.filter((x) => x.fate === fate);
      return rows.length ? [{ title, rows: rows.map((x) => ({ ...x, claim: name(x.claim) })) }] : [];
    }),
    hidden: b.hidden,
  };
}
