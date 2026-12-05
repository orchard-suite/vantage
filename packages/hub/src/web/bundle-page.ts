/**
 * Bundles in the Library (VAN-3049): one bundle's page, with what it holds
 * as its reader reads it, who stewards and reads it, its editions, and the
 * reader's acts (join, ask, follow, leave, download); and the Library's
 * strip of the bundles a person reads or may ask for. Every act posts to
 * the route the MCP tool's verb answers.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { pageHeader } from './grammar.ts';
import { plural } from './library.ts';
import { shownDocumentById } from '../access/narrowing.ts';
import { documentsIn } from '../bundles/contents.ts';
import { bundleBySlug, listedInLibrary, membersOf, readableBundles, stewards, type Audience, type BundleRow, type Person } from '../bundles/repo.ts';
import { calendarDay, dayOf } from '../day.ts';
import { sharedItems } from '../bundles/items.ts';
import { siteStates, type SiteState } from '../bundles/site-acts.ts';
import { holdsOf, type Hold } from '../publishing/site-holds.ts';

/** Where a person stands with a bundle. */
export type BundleStanding = 'steward' | 'joined' | 'reader' | 'asked' | 'outside';

export interface BundleCard {
  readonly slug: string;
  readonly name: string;
  readonly line: string;
  readonly standing: BundleStanding;
  readonly public: boolean;
}

export interface BundleModel {
  readonly b: BundleRow;
  readonly standing: BundleStanding;
  readonly following: boolean;
  readonly stewards: readonly string[];
  readonly audience: readonly string[];
  /** What it holds that the reader reads, by address or item key; empty for one outside its audience. */
  readonly documents: readonly { readonly address: string; readonly name: string; readonly href: string }[];
  /** Members that are not documents: queries and the bundles it holds. */
  readonly others: readonly string[];
  readonly editions: readonly { readonly edition: number; readonly note: string; readonly at: Date }[];
  /** For a steward: who asked to read it. */
  readonly asked: readonly { readonly email: string; readonly note: string }[];
  /** For a steward: its public sites, their last sends, and what is held off them (VAN-3089). */
  readonly sites: readonly SiteState[];
  readonly holds: readonly Hold[];
}

export const bundleHref = (slug: string): string => `/bundles/${encodeURIComponent(slug)}`;


async function mine(ctx: AppContext, p: Principal, bundleIds: readonly string[]): Promise<Map<string, Set<string>>> {
  const rows = await ctx.db.query<{ bundle_id: string; kind: string }>('select bundle_id, kind from bundle_people where user_id = $1 and bundle_id = any($2::text[])', [p.userId, [...bundleIds]]);
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.bundle_id, (out.get(r.bundle_id) ?? new Set()).add(r.kind));
  return out;
}

function standingOf(b: BundleRow, p: Principal, reads: ReadonlySet<string>, kinds: ReadonlySet<string> | undefined): BundleStanding {
  if (stewards(b, p)) return 'steward';
  if (reads.has(b.id)) return kinds?.has('joined') ? 'joined' : 'reader';
  return kinds?.has('asked') ? 'asked' : 'outside';
}

/** The Library's bundles: those the person reads or stewards, and those the organization may browse. */
export async function libraryBundles(ctx: AppContext, p: Principal): Promise<BundleCard[]> {
  const reads = await readableBundles(ctx.db, p);
  const all = await ctx.db.query<BundleRow>('select * from bundles where org_id = $1 order by name', [p.orgId]);
  const shown = all.filter((b) => reads.has(b.id) || listedInLibrary(b) || stewards(b, p));
  const people = await mine(ctx, p, shown.map((b) => b.id));
  return shown.map((b) => ({ slug: b.slug, name: b.name, line: b.summary || b.description, standing: standingOf(b, p, reads, people.get(b.id)), public: b.audience.some((x) => x.kind === 'public') }));
}

/** One bundle as the person may see it; undefined when it is not there for them. */
export async function bundleModel(ctx: AppContext, p: Principal, slug: string): Promise<BundleModel | undefined> {
  const b = await bundleBySlug(ctx.db, p.orgId, slug);
  if (!b) return undefined;
  const reads = await readableBundles(ctx.db, p);
  const kinds = (await mine(ctx, p, [b.id])).get(b.id);
  const standing = standingOf(b, p, reads, kinds);
  if (standing === 'outside' && !listedInLibrary(b)) return undefined;
  const name = async (x: Person | Audience): Promise<string> => {
    if (x.kind === 'org') return 'Everyone in the organization';
    if (x.kind === 'public') return 'The public';
    if (x.kind === 'scope') return `Scope ${(await ctx.db.query<{ name: string }>('select name from scopes where id = $1', [x.id]))[0]?.name ?? x.id}`;
    if (x.kind === 'team') return `Team ${(await ctx.db.query<{ name: string }>('select name from teams where id = $1', [x.id]))[0]?.name ?? x.id}`;
    return (await ctx.db.query<{ email: string }>('select email from users where id = $1', [x.id]))[0]?.email ?? 'someone';
  };
  const open = standing !== 'outside' && standing !== 'asked';
  const documents: { address: string; name: string; href: string }[] = [];
  const others: string[] = [];
  if (open) {
    for (const d of await documentsIn(ctx.db, b.id)) {
      const doc = await shownDocumentById(ctx.db, p, d.id);
      if (doc) documents.push({ address: `${d.workspace}/${d.slug}`, name: doc.name, href: `/w/${encodeURIComponent(d.workspace)}/${encodeURIComponent(d.slug)}` });
    }
    for (const m of await membersOf(ctx.db, b.id)) {
      if (m.kind === 'query') {
        const shared = await sharedItems(ctx, { bundleId: b.id, query: m.target });
        for (const i of shared.items) documents.push({ address: i.key, name: i.title, href: `/w/${encodeURIComponent(i.workspace)}/work/${encodeURIComponent(i.key)}` });
        if (shared.total > shared.items.length) others.push(`${shared.total - shared.items.length} more items from ${m.target}`);
      }
      if (m.kind === 'bundle') others.push(`Bundle ${(await ctx.db.query<{ name: string }>('select name from bundles where id = $1', [m.target]))[0]?.name ?? m.target}`);
    }
  }
  const editions = open ? (await ctx.db.query<{ edition: number; note: string; published_at: Date }>('select edition, note, published_at from bundle_editions where bundle_id = $1 order by edition desc limit 10', [b.id])).map((e) => ({ edition: e.edition, note: e.note, at: e.published_at })) : [];
  const asked = standing === 'steward' ? await ctx.db.query<{ email: string; note: string }>("select u.email, bp.note from bundle_people bp join users u on u.id = bp.user_id where bp.bundle_id = $1 and bp.kind = 'asked' order by bp.at", [b.id]) : [];
  return {
    b,
    standing,
    following: kinds?.has('subscribed') ?? false,
    stewards: await Promise.all(b.stewards.map(name)),
    audience: await Promise.all(b.audience.map(name)),
    documents,
    others,
    editions,
    asked,
    sites: standing === 'steward' ? await siteStates(ctx, b.id, 5) : [],
    holds: standing === 'steward' ? await holdsOf(ctx.db, b.id) : [],
  };
}

const STANDING_WORDS: Record<BundleStanding, string> = { steward: 'You steward it', joined: 'Joined', reader: 'You may read it', asked: 'Asked to join', outside: 'Ask to read it' };

/** The Library's strip of bundles; nothing when there are none. */
export function bundleStrip(cards: readonly BundleCard[]): string {
  if (!cards.length) return '';
  const tiles = cards
    .map((c) => `<a class="st" href="${bundleHref(c.slug)}">${ico('layers', 14)}<span><b>${escapeHtml(c.name)}</b><span>${escapeHtml(STANDING_WORDS[c.standing])}${c.public ? ', public' : ''}${c.line ? `: ${escapeHtml(c.line)}` : ''}</span></span></a>`)
    .join('');
  return `<section class="lstar lbund" aria-labelledby="lbund-h"><div class="lstar-h">${ico('layers', 14)}<h2 id="lbund-h">Bundles</h2><span class="ct">${cards.length}</span><span class="hint hide-s">chosen knowledge shared across spaces</span></div><div class="lstar-row">${tiles}</div></section>`;
}

/** The reader's acts, by where they stand. */
function acts(m: BundleModel): string {
  const btn = (act: string, label: string, primary = false): string => `<button type="button" class="btn sm${primary ? ' primary' : ''}" data-bundle-act="${act}">${escapeHtml(label)}</button>`;
  const download = m.standing !== 'outside' && m.standing !== 'asked' ? `<a class="btn sm" href="/api/v1/bundles/${encodeURIComponent(m.b.slug)}/archive" download>${ico('export', 14)}Download</a>` : '';
  if (m.standing === 'outside') return btn('ask', 'Ask to read it', true);
  if (m.standing === 'asked') return '<span class="pill">Asked; the stewards decide</span>';
  const follow = m.following ? btn('leave', m.standing === 'joined' ? 'Leave' : 'Stop following') : btn('follow', 'Follow changes');
  const join = m.standing === 'reader' ? btn('join', 'Join', true) : '';
  return `${download}${join}${follow}`;
}

export function bundleHtml(m: BundleModel): string {
  const b = m.b;
  const head = pageHeader({ tile: { form: 'icon', icon: 'layers' }, title: b.name, sub: [escapeHtml(STANDING_WORDS[m.standing]), m.standing === 'outside' || m.standing === 'asked' ? '' : plural(m.documents.length, 'document')], actions: `<span data-bundle="${escapeHtml(b.slug)}">${acts(m)}</span>` });
  const about = `<section aria-labelledby="bd-a"><h2 id="bd-a">About</h2><p>${escapeHtml(b.description || 'No description yet.')}</p>${b.summary ? `<p class="bd-for">For agents: ${escapeHtml(b.summary)}</p>` : ''}</section>`;
  const held =
    m.standing === 'outside' || m.standing === 'asked'
      ? `<section aria-labelledby="bd-h"><h2 id="bd-h">What it holds</h2><p>Its readers see what it holds. Ask its stewards to read it.</p></section>`
      : `<section aria-labelledby="bd-h"><h2 id="bd-h">What it holds</h2>${m.documents.length ? `<ul class="lrows">${m.documents.map((d) => `<li class="lr"><a class="lr-main" href="${d.href}"><span class="lr-ico">${ico('book', 14)}</span><span class="lr-name">${escapeHtml(d.name)}</span><span class="lr-path hide-s">${escapeHtml(d.address)}</span></a></li>`).join('')}</ul>` : '<p>No documents yet.</p>'}${m.others.length ? `<ul class="bd-others">${m.others.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul>` : ''}<p class="bd-for">Each reads live where it lives. A section marked sensitive shows as withheld.</p></section>`;
  const list = (xs: readonly string[]): string => (xs.length ? `<ul>${xs.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : '<p>No one yet.</p>');
  const editions = m.editions.length ? `<section><h2>Editions</h2><ul>${m.editions.map((e) => `<li><a href="/api/v1/bundles/${encodeURIComponent(b.slug)}/archive?edition=${e.edition}" download>Edition ${e.edition}</a> <span>${escapeHtml(calendarDay(dayOf(e.at)))}${e.note ? `: ${escapeHtml(e.note)}` : ''}</span></li>`).join('')}</ul></section>` : '';
  const asked = m.asked.length ? `<section><h2>Asked to read it</h2><ul>${m.asked.map((a) => `<li>${escapeHtml(a.email)}${a.note ? `<span>: ${escapeHtml(a.note)}</span>` : ''}</li>`).join('')}</ul><p class="bd-for">Add them to its audience to let them in.</p></section>` : '';
  const side = `<aside class="bd-side" aria-label="About this bundle"><section><h2>Stewards</h2>${list(m.stewards)}</section><section><h2>Audience</h2>${list(m.audience)}</section>${editions}${asked}</aside>`;
  return `<div class="bundlepage">${head}<div class="bd-body"><div class="bd-main">${about}${held}${sitesHtml(m)}</div>${side}</div><p class="work-error" role="alert" hidden></p></div>`;
}

/** For a steward: each public site, its last sends to go back to, what is held off, and the acts. */
function sitesHtml(m: BundleModel): string {
  if (!m.sites.length) return '';
  const act = (a: string, label: string, data: Record<string, string> = {}): string => `<button type="button" class="btn sm" data-bundle-act="${a}"${Object.entries(data).map(([k, v]) => ` data-${k}="${escapeHtml(v)}"`).join('')}>${escapeHtml(label)}</button>`;
  const sites = m.sites
    .map((s) => {
      const url = s.pub.site?.url ?? '';
      const state = s.dark ? '<span class="pill">Dark</span>' : s.sends.length ? '<span class="pill">Live</span>' : '<span class="pill">Never sent</span>';
      const sends = s.sends.length
        ? `<ul class="bd-sends">${s.sends.map((x, i) => `<li><span>${escapeHtml(calendarDay(dayOf(x.created_at)))}, ${escapeHtml(x.act)}${x.recipe ? `, ${plural(x.recipe.documents.length, 'document')}` : ''}</span>${i > 0 && x.recipe ? act('back', 'Go back to this', { site: s.pub.id, manifest: x.id }) : ''}</li>`).join('')}</ul>`
        : '';
      const run = s.pub.last_run?.status === 'failed' ? `<p class="bd-for">The last send failed: ${escapeHtml(s.pub.last_run.error ?? 'see its runs')}</p>` : '';
      return `<li class="bd-site"><div class="bd-site-h"><a href="${escapeHtml(url)}" rel="noopener">${escapeHtml(url || s.pub.name)}</a>${state}<span class="bd-site-acts">${s.dark ? act('back', 'Light it again', { site: s.pub.id }) : act('dark', 'Take it down', { site: s.pub.id })}</span></div>${run}${sends}</li>`;
    })
    .join('');
  const holds = m.holds.length ? `<ul class="bd-sends">${m.holds.map((h) => `<li><span>${escapeHtml(h.address)}</span>${act('release', 'Release', { address: h.address })}</li>`).join('')}</ul>` : '<p class="bd-for">Nothing is held off.</p>';
  return `<section aria-labelledby="bd-s"><h2 id="bd-s">Public site</h2><ul class="bd-sites">${sites}</ul><h3>Held off the site</h3>${holds}<p>${act('pull', 'Pull something off')}</p><p class="bd-for">A pull takes a workspace, a document, or a page off at once, and keeps it off until you release it.</p></section>`;
}

/** Each act posts to the bundle's route and reloads the page. */
export const BUNDLE_SCRIPT = `(function(){var box=document.querySelector('[data-bundle]');if(!box)return;var slug=box.getAttribute('data-bundle'),err=document.querySelector('.bundlepage .work-error');
document.querySelector('.bundlepage').addEventListener('click',function(e){var b=e.target.closest('[data-bundle-act]');if(!b)return;e.preventDefault();var act=b.getAttribute('data-bundle-act'),body={act:act};
if(act==='ask')body.note=prompt('A note for the stewards (optional)')||'';
if(act==='pull'){var a=prompt('What to take off: a workspace, a document, or a page (shop, shop/guide, shop/guide/pages/x.md)');if(!a)return;body.address=a.trim()}
if(act==='dark'&&!confirm('Take the site down? One page will say it is down until you light it again.'))return;
['site','manifest','address'].forEach(function(k){var v=b.getAttribute('data-'+k);if(v)body[k]=v});b.disabled=true;
vtSend('POST','/api/v1/bundles/'+encodeURIComponent(slug),body).then(function(){location.reload()}).catch(function(x){b.disabled=false;err.textContent=(x&&x.message)||'That did not work; try again.';err.hidden=false})})})();`;

export const BUNDLE_CSS = `
.lbund .lstar-h>svg{color:var(--muted);fill:none}
.bundlepage{display:flex;flex-direction:column;gap:20px;min-width:0}
.bd-body{display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:28px;align-items:start}
@container main (max-width: 760px){.bd-body{grid-template-columns:minmax(0,1fr)}}
.bd-main,.bd-side{display:flex;flex-direction:column;gap:20px;min-width:0}
.bundlepage h2{margin:0 0 8px;font:590 var(--fs-s)/1.3 var(--font);color:var(--ink)}
.bundlepage p{margin:0 0 8px}
.bd-for{color:var(--muted);font-size:var(--fs-s)}
.bd-side ul,.bd-others{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:var(--fs-s)}
.bd-side li span{color:var(--muted)}
.bd-others{margin-top:10px;color:var(--muted)}
.bundlepage h3{margin:14px 0 6px;font:590 var(--fs-s)/1.3 var(--font);color:var(--muted)}
.bd-sites,.bd-sends{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:var(--fs-s)}
.bd-site{border:1px solid var(--line);border-radius:var(--r-m);padding:10px 12px}
.bd-site-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.bd-site-acts{margin-left:auto}
.bd-sends{margin-top:8px}
.bd-sends li{display:flex;align-items:center;justify-content:space-between;gap:8px}
.bd-sends li span{color:var(--muted)}
`;
