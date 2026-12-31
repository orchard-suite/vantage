/**
 * A parsed query turned into the hub's one filter (VAN-3042): every clause
 * becomes a field of FindQuery, which `where.ts` narrows by, access
 * included. A name the clause gives (a person, a parent, a link's target)
 * is read as the caller may see it, so a query never reaches past them. A
 * saved query named with `saved:` is read in place, as its reader.
 */
import { BASE_KINDS, STATE_CLASSES, type BaseKind, type StateClass } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { dayOf } from '../day.ts';
import { requireDecision } from '../decisions/read.ts';
import { forecastOf } from '../forecast/plan.ts';
import { findItem, type Reach } from './access.ts';
import { AROUND_MAX, aroundIds } from './around.ts';
import { DUE_FILTERS, type DueFilter } from './due.ts';
import { FACTS, READINESS, factNamed, isReadiness, type Readiness } from './facts.ts';
import { SHOWCASE_STATES, type ShowcaseState } from './showcase-rules.ts';
import { LINK_RELS, type LinkRel } from './state.ts';
import { ITEM_RELS } from './links.ts';
import { dateRange, parseQuery, type Clause, type ParsedQuery, type QueryBranch } from './query.ts';
import { savedText } from './saved-query.ts';
import { PERSONAL } from '../text/workspace-at.ts';
import { memberWorkspaces } from '../authz.ts';
import type { FindQuery } from './where.ts';
import { sizeWords } from './size-scale.ts';

/** How deep one saved query may name another. */
const SAVED_DEPTH = 3;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const yes = (field: string, v: string): boolean => {
  if (['yes', 'true'].includes(v)) return true;
  if (['no', 'false'].includes(v)) return false;
  throw badRequest(`${field}: is yes or no`);
};

const list = (v: string): string[] => v.split(',').map((x) => x.trim()).filter(Boolean);

/** A link's target in the form the hub keeps it: an item's id, a record's id, or a document's box or view. */
async function linkTarget(ctx: AppContext, p: Principal, reach: Reach, rel: LinkRel, target: string): Promise<string> {
  if (ITEM_RELS.includes(rel) || rel === 'proof' || rel === 'became') {
    if (/^[A-Z][A-Z0-9]{1,11}-\d{1,9}$/.test(target) && rel !== 'became') return (await findItem(ctx, p, target, reach)).item.id;
  }
  if (rel === 'decision') return (await requireDecision(ctx, p, target, 'viewer')).row.id;
  return target;
}

/** One clause as the part of FindQuery it sets. */
async function clauseQuery(ctx: AppContext, p: Principal, reach: Reach, c: Clause, depth: number): Promise<FindQuery> {
  const v = c.value;
  switch (c.field) {
    case 'kind':
      return { kinds: list(v) };
    case 'base': {
      // A shipped kind: every kind whose chain of bases ends at it, at any depth.
      const bases = list(v);
      for (const b of bases) if (!(BASE_KINDS as readonly string[]).includes(b)) throw badRequest(`base: names a shipped kind, ${BASE_KINDS.join(', ')}; a kind of your own is kind: ${/^[A-Z][A-Z0-9]{1,11}$/.test(b) || b.includes('/') ? b : `<space>/work/${b}`}`);
      return { bases: bases as BaseKind[] };
    }
    case 'key':
      return { keys: list(v).map((k) => k.toUpperCase()) };
    case 'state': {
      // A state's id, a class, or open: one word for the states a person means.
      const words = list(v);
      if (words.length === 1 && words[0] === 'open') return { open: true };
      const classes = words.filter((w): w is StateClass => (STATE_CLASSES as readonly string[]).includes(w));
      const states = words.filter((w) => !(STATE_CLASSES as readonly string[]).includes(w));
      if (words.includes('open')) throw badRequest('state: open stands alone; to add states to it, name the classes: state: not-started,in-progress,review');
      // Either a class or a state: not (in none of the classes and none of the states).
      if (classes.length && states.length) return { not: [{ not: [{ classes }, { states }] }] };
      return classes.length ? { classes } : { states };
    }
    case 'class': {
      const classes = list(v);
      for (const x of classes) if (!(STATE_CLASSES as readonly string[]).includes(x)) throw badRequest(`class is one of ${STATE_CLASSES.join(', ')}`);
      return { classes: classes as StateClass[] };
    }
    case 'owner':
      return { owner: v };
    case 'holder':
      return { holder: v };
    case 'asker':
      return { asker: v };
    case 'ref':
      return { ref: v };
    case 'watcher':
      return { watcher: v };
    case 'working':
      return { working: v };
    case 'agent':
      return { agent: v };
    case 'scope':
      return { scope: v };
    case 'delegated':
      return { delegated: yes('delegated', v) };
    case 'proof':
      return { proof: yes('proof', v) };
    case 'showcase': {
      const state = v.toLowerCase();
      if (!(SHOWCASE_STATES as readonly string[]).includes(state)) throw badRequest(`showcase: is ${SHOWCASE_STATES.join(', ')}: a done item owed its page, with its page, or ruled to get none, or an item a person asked for one of`);
      return { showcase: state as ShowcaseState };
    }
    // A tag is a plain word the item carries (VAN-3219): any of the words named, any tag at all, or none.
    case 'tag': {
      const words = list(v.toLowerCase());
      if (words.length === 1 && (words[0] === '*' || words[0] === 'none')) return { tagged: words[0] === '*' };
      return { tags: words };
    }
    case 'label': {
      const at = v.indexOf('=');
      if (at < 1) throw badRequest(`label: is name=value, name=* for any value, or name= for none; a plain word an item carries is a tag: tag: ${v.toLowerCase() || 'performance'}`);
      const name = v.slice(0, at);
      const value = v.slice(at + 1);
      if (value === '*') return { labelSet: { [name]: true } };
      if (value === '') return { labelSet: { [name]: false } };
      if (name === 'size') {
        const any = list(value).flatMap(sizeWords).map((w) => ({ labels: { size: w } }));
        return any.length === 1 ? any[0]! : { not: [{ not: any }] };
      }
      return { labels: { [name]: value } };
    }
    // Type and priority are places every piece of work stands in (VAN-3211), so a clause names them as it names a state.
    case 'type':
    case 'priority':
    // The horizon reads as a label, worked out from plans (VAN-3211): now is the work of the running plans.
    case 'horizon': {
      if (v === '*') return { labelSet: { [c.field]: true } };
      if (v.toLowerCase() === 'none') return { labelSet: { [c.field]: false } };
      const values = [...new Set(list(v).map((w) => w.toLowerCase()))];
      const any = values.map((w) => ({ labels: { [c.field]: w } }));
      return any.length === 1 ? any[0]! : { not: [{ not: any }] };
    }
    case 'parent':
      return { parent: v === 'none' ? 'none' : v.toUpperCase() };
    // The epic a piece of work sits in (VAN-3211) is the item at the top of what it is part of: one epic's work, work in any epic, or work in none.
    case 'epic':
      return { epic: v === '*' ? 'any' : v.toLowerCase() === 'none' ? 'none' : v.toUpperCase() };
    // The plan a piece of work is in (VAN-3211), by its key or its name: one plan's work, work in any plan, or the backlog.
    case 'plan':
      return { plan: v === '*' ? 'any' : v.toLowerCase() === 'none' ? 'none' : v };
    case 'under':
      return { under: v.toUpperCase() };
    case 'rests-on':
      return { restsOn: v.toUpperCase() };
    case 'around': {
      const keys = list(v).map((k) => k.toUpperCase());
      if (keys.length > AROUND_MAX) throw badRequest(`around: names at most ${AROUND_MAX} items`);
      return { ids: await aroundIds(ctx, p, reach, keys) };
    }
    case 'link': {
      const at = v.indexOf('=');
      const rel = (at < 0 ? v : v.slice(0, at)) as LinkRel;
      if (!(LINK_RELS as readonly string[]).includes(rel)) throw badRequest(`link: names a relation, ${LINK_RELS.join(', ')}, and may name its target: link: waits-on=SW-12`);
      // A thing of the catalog is one thing, whichever connector the clause and the link name it through.
      const target = v.slice(at + 1);
      if (rel === 'about' && at >= 0 && target.includes(':')) return { about: { thing: target.slice(target.indexOf(':') + 1) } };
      return { links: [at < 0 ? { rel } : { rel, target: await linkTarget(ctx, p, reach, rel, target) }] };
    }
    case 'due':
      if (!(DUE_FILTERS as readonly string[]).includes(v)) throw badRequest(`due: is ${DUE_FILTERS.join(' or ')}`);
      return { due: v as DueFilter };
    case 'is':
      // The discarded items (VAN-3109), which every other query leaves out: what a command restores.
      if (v === 'discarded') {
        if (c.not) throw badRequest('is: discarded is never negated; every query leaves discarded items out already');
        return { discarded: true };
      }
      // A fact the hub works out (VAN-3071), never a stored field.
      const fact = factNamed(v);
      if (!fact) throw badRequest(`is: is ${FACTS.join(', ')}, or discarded`);
      return { fact };
    case 'start': {
      // Where it stands for a person who wants to start work (VAN-5084), never a stored field.
      const words = list(v);
      // Open is every place but done, as state: open is: work set aside is still there to bring back.
      if (words.length === 1 && words[0] === 'open') return { readiness: READINESS.filter((x) => x !== 'done') };
      for (const x of words) if (!isReadiness(x)) throw badRequest(`start: is ${READINESS.join(', ')}, or open for all but done`);
      return { readiness: words as Readiness[] };
    }
    case 'created':
    case 'updated':
    case 'moved':
      return { dates: [{ field: c.field, ...dateRange(c.field, v, dayOf()) }] };
    case 'forecast': {
      // The 85% forecast, the date a plan is read against; none is open work with no forecast.
      const fc = await forecastOf(ctx.db, p.orgId);
      if (v === 'none') return { open: true, not: [{ ids: Object.keys(fc.items) }] };
      const r = dateRange('forecast', v, dayOf());
      return { ids: Object.entries(fc.items).filter(([, f]) => (!r.from || f.p85 >= r.from) && (!r.to || f.p85 < r.to)).map(([id]) => id) };
    }
    case 'workspace': {
      // `~` is the caller's own space, as in every address; a name no space has is refused, never answered as no items (VAN-3207).
      const named = list(v);
      const own = named.includes(PERSONAL) ? (await memberWorkspaces(ctx.db, p)).find((w) => w.kind === 'personal' && w.owner_user_id === p.userId)?.slug : undefined;
      if (named.includes(PERSONAL) && !own) throw badRequest('space: ~ is your own space, and you have none; name the space');
      const slugs = named.map((s) => (s === PERSONAL ? own! : s));
      const rows = await ctx.db.query<{ id: string; slug: string; folded: boolean }>('select id, slug, folded_into is not null as folded from workspaces where org_id = $1 and slug = any($2::text[])', [p.orgId, slugs]);
      const missing = slugs.filter((s) => !rows.some((r) => r.slug === s));
      if (missing.length === slugs.length) throw badRequest(`no space is named ${missing.join(', ')}; ~ is your own space, and vantage_outline lists the others`);
      // A mirror whose work moved into its team's space reads the lists that came from it (VAN-3209).
      const from = rows.filter((r) => r.folded).map((r) => `${r.slug}/`);
      if (!from.length) return { workspaces: rows.map((r) => r.id) };
      const kinds = (await ctx.db.query<{ address: string }>("select address from item_kinds where org_id = $1 and exists (select 1 from unnest(was) x where split_part(x, '/', 1) || '/' = any($2::text[]))", [p.orgId, from])).map((k) => k.address);
      return { not: [{ not: [{ workspaces: rows.map((r) => r.id) }, ...(kinds.length ? [{ kinds }] : [])] }] };
    }
    case 'saved':
      return (await compileParsed(ctx, p, reach, parseQuery(await savedText(ctx, p, v)), depth + 1)).find;
  }
}

/** Two filters that must both hold: their fields joined, a field both set kept by nesting the second. */
function both(a: FindQuery, b: FindQuery): FindQuery {
  const out: Mutable<FindQuery> = { ...a };
  const rest: Mutable<FindQuery> = {};
  for (const [k, v] of Object.entries(b) as [keyof FindQuery, never][]) {
    if (v === undefined) continue;
    if (k === 'not') out.not = [...(out.not ?? []), ...(v as readonly FindQuery[])];
    else if (k === 'dates' || k === 'links') out[k] = [...((out[k] as readonly never[] | undefined) ?? []), ...(v as readonly never[])] as never;
    else if ((k === 'labels' || k === 'labelSet') && !Object.keys(v).some((n) => out[k] && n in (out[k] as object))) out[k] = { ...(out[k] as object), ...(v as object) } as never;
    else if (out[k] === undefined) out[k] = v;
    else rest[k] = v;
  }
  // A field named twice must hold twice: the second is kept nested, as not (not it).
  if (Object.keys(rest).length) out.not = [...(out.not ?? []), { not: [rest] }];
  return out;
}

export interface Compiled {
  readonly parsed: ParsedQuery;
  readonly find: FindQuery;
}

/** A branch's clauses and words all holding, and each group of alternatives once: as not (none of them), the one filter's own words. */
async function branchFind(ctx: AppContext, p: Principal, reach: Reach, b: QueryBranch, depth: number): Promise<FindQuery> {
  let find: FindQuery = {};
  for (const c of b.clauses) {
    const part = await clauseQuery(ctx, p, reach, c, depth);
    find = both(find, c.not ? { not: [part] } : part);
  }
  if (b.words.length) find = both(find, { q: b.words.join(' ') });
  for (const alts of b.any ?? []) {
    const each: FindQuery[] = [];
    for (const alt of alts) each.push(await branchFind(ctx, p, reach, alt, depth));
    find = both(find, { not: [{ not: each }] });
  }
  return find;
}

async function compileParsed(ctx: AppContext, p: Principal, reach: Reach, parsed: ParsedQuery, depth: number): Promise<Compiled> {
  if (depth > SAVED_DEPTH) throw badRequest(`a saved query names saved queries at most ${SAVED_DEPTH} deep`);
  let find = await branchFind(ctx, p, reach, parsed, depth);
  // A lineup follows the scope the query names at its top, carried on the sort itself.
  if (parsed.sort) find = { ...find, sort: parsed.sort.by === 'lineup' && find.scope ? { ...parsed.sort, scope: find.scope } : parsed.sort };
  if (parsed.after) find = { ...find, after: parsed.after, sort: { by: 'key', desc: false } };
  return { parsed, find };
}

/** A query's text compiled to the one filter, as this reader may see. */
export async function compileQuery(ctx: AppContext, p: Principal, reach: Reach, text: string): Promise<Compiled> {
  return compileParsed(ctx, p, reach, parseQuery(text), 0);
}
