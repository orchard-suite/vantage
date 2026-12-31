/**
 * How a read of items is narrowed (VAN-3024, VAN-3042): the filters a
 * caller names, and what the caller may see. A list, a count, a roadmap,
 * a query, and a command narrow the same way, so a filter means the same
 * everywhere; the query language compiles to this and nothing else.
 */
import { kindIsNamed, kindNames } from './kinds.ts';
import type { BaseKind } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { typedWhere } from './typed.ts';
import { HttpError, badRequest } from '../http.ts';
import { requireDecision } from '../decisions/read.ts';
import { blended, findItem, visibleWhere, type Reach } from './access.ts';
import { planNamed } from './plans.ts';
import { checkScope, ownerOf, scopeArgs, scopeSql, scopeTree } from './owner.ts';
import { dueWhere, type DueFilter } from './due.ts';
import { instantOf } from '../day.ts';
import { factWhere, type Fact, type Readiness } from './facts.ts';
import { factsKept, horizonSql, readinessIn, underIds } from './item-facts.ts';
import { showcaseWhere, type ShowcaseState } from './showcase-rules.ts';
import { dayOf } from '../day.ts';
import { LIST_SEPARATOR, type ItemState, type LinkRel } from './state.ts';
import type { Sort } from './query.ts';
import { personByAddress } from '../auth/people.ts';
import { RUN_GONE_SQL } from './liveness.ts';
import { publicArm } from './public-rows.ts';
import { aboutForms } from './about.ts';
import { ITEM_GROUND } from './sql-rules.ts';

/** What `rests-on:` names: a record by its citation, else an item by its key. */
async function groundOf(ctx: AppContext, p: Principal, reach: Reach, ref: string): Promise<{ kind: 'record' | 'item'; id: string }> {
  try {
    return { kind: 'record', id: (await requireDecision(ctx, p, ref, 'viewer')).row.id };
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 404) throw err;
  }
  return { kind: 'item', id: (await findItem(ctx, p, ref, reach)).item.id };
}

export interface FindQuery {
  readonly kinds?: readonly string[];
  /** Kinds built on these shipped kinds, at any depth of their chain of bases. */
  readonly bases?: readonly BaseKind[];
  readonly state?: string;
  /** Any of these states. */
  readonly states?: readonly string[];
  readonly class?: ItemState['class'];
  /** Any of these classes. */
  readonly classes?: readonly ItemState['class'][];
  /** `me`, a person's email, or `none`. */
  readonly holder?: string;
  readonly asker?: string;
  /** The key an item keeps from the system it came from: exact, or every key that starts with what comes before a closing `*` (`PEW-*`). */
  readonly ref?: string;
  /** `me`, a person's email, team:<slug>, or `none`. */
  readonly owner?: string;
  /** A scope's id: the items in it and in every scope under it. */
  readonly scope?: string;
  /** Only items delegated to agents, or only items nobody delegated. */
  readonly delegated?: boolean;
  /** `me`, or a person's email: the items they watch. */
  readonly watcher?: string;
  /** `me`, or a person's email: the items an agent of theirs works now, under a live claim. */
  readonly working?: string;
  /** The items an agent works now under a live claim, or holds to resume (VAN-3080): `any`, `none`, or an agent by its name or id. */
  readonly agent?: string;
  /** `me`, or a person's email: the items held for an agent of theirs to resume, after its run ended unfinished (VAN-3080). */
  readonly resuming?: string;
  /** Only items not done and not parked. */
  readonly open?: boolean;
  /** Only items someone holds (true), or only items nobody holds (false). */
  readonly held?: boolean;
  /** Only these items, by key. */
  readonly keys?: readonly string[];
  /** Only items kept in these workspaces, by id. */
  readonly workspaces?: readonly string[];
  /** Only these items, by id: what a forecast clause found. */
  readonly ids?: readonly string[];
  readonly labels?: Readonly<Record<string, string>>;
  /** A goal's year (VAN-3085): its `year` label, or a period from `start` to `end` that reaches into it. */
  readonly year?: number;
  /** A label set to anything (true) or not set (false). */
  readonly labelSet?: Readonly<Record<string, boolean>>;
  /** Items carrying any of these tags (VAN-3219). */
  readonly tags?: readonly string[];
  /** Items with a tag (true), or with none (false). */
  readonly tagged?: boolean;
  /** A parent's key, or `none` for items that are part of nothing. */
  readonly parent?: string;
  /** An epic's key, for every item below it at any depth and never the epic itself; `any` for work that is part of something; `none` for work in no epic: part of nothing, with no part of its own (VAN-3211). */
  readonly epic?: string;
  /** A plan's key or name, for the work in it (VAN-3211); `any` for work in a plan; `none` for the backlog, work in no plan. */
  readonly plan?: string;
  /** An item's key: the item and every item below it, at any depth (VAN-5011). */
  readonly under?: string;
  /** An item's key or a record's citation: the approved items whose footing names it (VAN-3111). */
  readonly restsOn?: string;
  /** Links the item makes: of a relation, to a target in the form the hub keeps it, when one is named. */
  readonly links?: readonly { readonly rel: LinkRel; readonly target?: string }[];
  /** Items about one thing of the catalog (VAN-3160), as `<kind>:<key>`, whichever form their link names it in. `seen`: the catalog just showed the reader the thing, so a request they read in public is told to be about it. */
  readonly about?: { readonly thing: string; readonly seen?: true };
  /** Items with proof (parts, or links named as proof), or with none. */
  readonly proof?: boolean;
  /** Done items by their showcase (VAN-3143): owed one, with one, ruled to get none, or asked for by a person. */
  readonly showcase?: ShowcaseState;
  /** Days an item was made, last changed, or moved to its state: from (inclusive) and to (exclusive), YYYY-MM-DD. */
  readonly dates?: readonly { readonly field: 'created' | 'updated' | 'moved'; readonly from?: string; readonly to?: string }[];
  /** Words in the title, the labels, or the body. */
  readonly q?: string;
  /** What a person has typed so far, as the palette asks it: a key it begins, or words its title holds. */
  readonly typed?: string;
  /** Only the items due soon, or only the items overdue, today in the hub's time zone. */
  readonly due?: DueFilter;
  /** Only the items with a fact the hub works out (VAN-3071): backlog, stale, quiet, blocked, orphan, unproven, or freed. */
  readonly fact?: Fact;
  /** Only the items that stand in one of these places for a person who wants to start work (VAN-5084). */
  readonly readiness?: readonly Readiness[];
  /** Only items after this key, as key order runs: by prefix, then number. */
  readonly after?: string;
  /** Items each of these does not match. */
  readonly not?: readonly FindQuery[];
  /** Items at least one of these matches. */
  readonly any?: readonly FindQuery[];
  /** Items these people own, hold, or asked for, or these teams own, by id (VAN-3126). */
  readonly involves?: { readonly users: readonly string[]; readonly teams: readonly string[] };
  /** Take in the requests whose public view alone the reader reads (VAN-3155), each marked `public`: only a list that shows such a row as it is asks for them. */
  readonly publicly?: boolean;
  /** Only the discarded items (VAN-3109), read from `item_rows`: every other read leaves them out. */
  readonly discarded?: boolean;
  /**
   * The order rows come in; by default a kind's order for one kind, else
   * newest first. A lineup sort names the scope whose lineup it follows
   * (VAN-3086), so the order holds however the query around it is nested.
   */
  readonly sort?: { readonly by: Sort; readonly desc: boolean; readonly scope?: string };
  readonly limit?: number;
  readonly offset?: number;
  /** The caller shows no total: `total` is then only how many rows were read, and nothing is counted for it. */
  readonly uncounted?: boolean;
  /** Answer counts by this field instead of rows. */
  readonly countBy?: 'state' | 'class' | 'kind' | 'holder' | 'asker' | 'owner' | 'type' | 'plan' | 'epic' | 'readiness';
  /** Answer the first `each` rows of every group by where its items stand, in the hub's order of the groups, and how many each holds as counts. */
  readonly groupsOf?: { readonly by: 'readiness'; readonly each: number };
  /** Answer counts by each of these fields instead of rows, all from one read of the items. */
  readonly countsBy?: readonly NonNullable<FindQuery['countBy']>[];
}

/**
 * Whether the item (aliased `i`) has no parts. It asks for one part, by the
 * index on the parent, for each item the list holds: written as `not
 * exists`, a plan kept for many calls may hash every item of the hub
 * instead, on each call, to test a space's few.
 */
export const NO_PARTS = '(select c.id from items c where c.parent_id = i.id limit 1) is null';

/** The epic an item (aliased `i`) sits in (VAN-3211): the item at the top of what it is part of, and none for a top item itself. */
export const TOP_OF = '(with recursive up(id, parent_id) as (select i.id, i.parent_id union all select u.id, u.parent_id from items u join up on u.id = up.parent_id) select up.id from up where up.parent_id is null and up.id <> i.id)';

/** A word of the hub's own vocabulary as a SQL literal; anything else is refused, so no caller's text reaches the statement. */
function vocabulary(word: string): string {
  if (!/^[a-z][a-z-]*$/.test(word)) throw badRequest(`${word} is not a word the hub knows here`);
  return `'${word}'`;
}

const DATE_COLUMN = { created: 'i.created_at', updated: 'i.active_at', moved: 'i.state_since' } as const;

/** What every row of the list holds, whatever part of the query is read: the spaces it is narrowed to, by id. */
interface Within {
  readonly spaces?: readonly string[];
}

/** The conditions one query adds, with its parameters pushed onto `params`. */
async function conditions(ctx: AppContext, p: Principal, q: FindQuery, reach: Reach, params: unknown[], within: Within = {}): Promise<string[]> {
  const where: string[] = [];
  const add = (sql: (n: number) => string, v: unknown): void => {
    params.push(v);
    where.push(sql(params.length));
  };
  // The kinds are found first, so the items are read by their kind's index, never every item of a class.
  if (q.kinds?.length) {
    params.push(p.orgId);
    add((n) => `i.kind_id = any(array(select kn.id from item_kinds kn where kn.org_id = $${n - 1} and ${kindIsNamed('kn', n)}))`, kindNames(q.kinds));
  }
  // A shipped kind's name is a word of the hub's own, written into the text so a plan kept for many calls still sees it.
  if (q.bases?.length) where.push(`k.root in (${q.bases.map(vocabulary).join(', ')})`);
  if (q.state) add((n) => `i.state = $${n}`, q.state);
  if (q.states?.length) add((n) => `i.state = any($${n}::text[])`, [...q.states]);
  if (q.class) add((n) => `i.class = $${n}`, q.class);
  if (q.classes?.length) add((n) => `i.class = any($${n}::text[])`, [...q.classes]);
  const person = async (who: string): Promise<string> => (who === 'me' ? p.userId : (await personByAddress(ctx.db, p.orgId, who)) ?? '-');
  if (q.holder === 'none') where.push("i.holders = '[]'::jsonb");
  else if (q.holder) add((n) => `i.holders ? $${n}`, await person(q.holder));
  if (q.asker) add((n) => `(i.asker_id = $${n} or i.askers ? $${n})`, await person(q.asker));
  if (q.ref) {
    const prefix = q.ref.endsWith('*');
    add((n) => (prefix ? `starts_with(i.ref, $${n})` : `i.ref = $${n}`), prefix ? q.ref.slice(0, -1) : q.ref);
  }
  if (q.watcher) add((n) => `i.watchers ? $${n}`, await person(q.watcher));
  // A run that ended or went quiet works nothing, though the pass has not yet ended its claim (VAN-3080).
  if (q.resuming) add((n) => `(i.resume_until > now() and (i.claim_user is null or i.claim_until <= now()) and exists (select 1 from agents a where a.id = i.resume_agent and a.user_id = $${n}))`, await person(q.resuming));
  if (q.working) add((n) => `(i.claim_user = $${n} and i.claim_agent is not null and i.claim_until > now() and not exists (select 1 from runs r where r.org_id = i.org_id and r.id = i.claim_run and ${RUN_GONE_SQL}))`, await person(q.working));
  if (q.agent) {
    // An agent holds an item while its claim lives and its run has not gone quiet, or while the item waits for it to resume.
    const live = (ids: string): string => `((i.claim_agent ${ids} and i.claim_until > now() and not exists (select 1 from runs r where r.org_id = i.org_id and r.id = i.claim_run and ${RUN_GONE_SQL})) or (i.resume_agent ${ids} and i.resume_until > now() and (i.claim_user is null or i.claim_until <= now())))`;
    if (q.agent === 'any') where.push(live('is not null'));
    else if (q.agent === 'none') where.push(`not ${live('is not null')}`);
    else add((n) => live(`in (select a.id from agents a where a.org_id = i.org_id and (a.id = $${n} or lower(a.name) = lower($${n})))`), q.agent);
  }
  if (q.open) where.push("i.class not in ('done', 'parked')");
  if (q.discarded) where.push('i.discarded is not null');
  if (q.held !== undefined) where.push(q.held ? "i.holders <> '[]'::jsonb" : "i.holders = '[]'::jsonb");
  // By any key the item holds or held (VAN-3144). The keys are read once by the organization's own id: tied to the item's, they would be read again for every item.
  if (q.keys) add((n) => `i.id in (select x.item_id from item_keys x where x.org_id = $1 and x.key = any($${n}::text[]))`, [...q.keys]);
  if (q.ids) add((n) => `i.id = any($${n}::text[])`, [...q.ids]);
  if (q.workspaces) add((n) => `i.workspace_id = any($${n}::text[])`, [...q.workspaces]);
  if (q.owner === 'none') where.push('i.owner_id is null');
  else if (q.owner) {
    const o = await ownerOf(ctx.db, p, q.owner).catch(() => undefined);
    if (!o) where.push('false');
    else {
      where.push(`i.owner_kind = ${vocabulary(o.kind)}`);
      add((n) => `i.owner_id = $${n}`, o.id);
    }
  }
  if (q.scope) {
    const n = params.length + 1;
    params.push(...scopeArgs(await scopeTree(ctx.db, p.orgId, await checkScope(ctx.db, p.orgId, q.scope))));
    // Where the facts are kept, the scope's items are read first by index and found by their key: never every item of the organization tested against the set.
    where.push((await factsKept(ctx.dbRead)) ? `i.id = any(${underIds('$1', `$${n}::text[]`, `array[$${n + 1}::text]`)})` : scopeSql(1, n));
  }
  if (q.delegated !== undefined) where.push(q.delegated ? 'i.delegated_by is not null' : 'i.delegated_by is null');
  const labelName = (name: string): string => {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) throw badRequest(`${name} is not a label name`);
    return name;
  };
  // A text label may hold a list joined by the list separator (a mirror's Labels or Components): it matches any one of its values too.
  // The horizon reads as a label, but the hub works it out from plans (VAN-3211): `horizon: now` is the work of the running plans.
  // A type and a priority match in any case: the shipped lists are lower case, and a tracker's own words are not.
  for (const [name, value] of Object.entries(q.labels ?? {})) add((n) => (name === 'type' || name === 'priority' ? `lower(i.labels ->> '${name}') = lower($${n})` : name === 'horizon' ?`${horizonSql('i')} = $${n}` : `(i.labels ->> '${labelName(name)}' = $${n} or $${n} = any(string_to_array(i.labels ->> '${labelName(name)}', '${LIST_SEPARATOR}')))`), value);
  if (q.year !== undefined) {
    params.push(String(q.year), `${q.year}-01-01`, `${q.year}-12-31`);
    const n = params.length;
    where.push(`(i.labels ->> 'year' = $${n - 2} or (i.labels ->> 'start' <= $${n} and i.labels ->> 'end' >= $${n - 1}))`);
  }
  for (const [name, set] of Object.entries(q.labelSet ?? {})) where.push(name === 'horizon' ? `${horizonSql('i')} is ${set ? 'not ' : ''}null` : `${set ? '' : 'not '}(i.labels ? '${labelName(name)}')`);
  if (q.tags?.length) add((n) => `i.tags && $${n}::text[]`, [...q.tags]);
  if (q.tagged !== undefined) where.push(q.tagged ? "i.tags <> '{}'" : "i.tags = '{}'");
  if (q.parent === 'none') where.push('i.parent_id is null');
  else if (q.parent) {
    const parent = await findItem(ctx, p, q.parent, reach);
    add((n) => `i.parent_id = $${n}`, parent.item.id);
  }
  if (q.epic === 'any') where.push('i.parent_id is not null');
  else if (q.epic === 'none') where.push(`(i.parent_id is null and ${NO_PARTS})`);
  else if (q.epic) {
    const top = await findItem(ctx, p, q.epic, reach);
    add((n) => `i.id in (with recursive t(id) as (select c.id from items c where c.parent_id = $${n}::text union select c.id from items c join t on c.parent_id = t.id) select id from t)`, top.item.id);
  }
  if (q.plan === 'any') where.push('i.plan_id is not null');
  else if (q.plan === 'none') where.push('i.plan_id is null');
  else if (q.plan) add((n) => `i.plan_id = $${n}`, (await planNamed(ctx, p, q.plan)).item.id);
  if (q.under) {
    const top = await findItem(ctx, p, q.under, reach);
    add((n) => `i.id in (with recursive t(id) as (select $${n}::text union select c.id from items c join t on c.parent_id = t.id) select id from t)`, top.item.id);
  }
  if (q.restsOn) {
    const ground = await groundOf(ctx, p, reach, q.restsOn);
    // Approved work by what it was approved against, and work not approved yet by the records it rests on now, as a write that would shake it reads them (VAN-0025).
    const planned = (n: number): string => (ground.kind === 'record' ? ` or (i.class not in ('done', 'parked') and exists (select 1 from ${ITEM_GROUND} g where g.item_id = i.id and g.record_id = $${n}))` : '');
    add((n) => `(i.footing -> '${ground.kind}s' @> jsonb_build_array(jsonb_build_object('id', $${n}::text))${planned(n)})`, ground.id);
  }
  for (const l of q.links ?? []) {
    params.push(l.rel);
    const rel = params.length;
    if (l.target === undefined) where.push(`exists (select 1 from item_links l where l.item_id = i.id and l.rel = $${rel})`);
    else add((n) => `exists (select 1 from item_links l where l.item_id = i.id and l.rel = $${rel} and l.target = $${n})`, l.target);
  }
  if (q.about) add((n) => `i.id = any(array(select l.item_id from item_links l where l.rel = 'about' and l.target = any($${n}::text[])))`, await aboutForms(ctx.db, p.orgId, q.about.thing));
  if (q.showcase) where.push(showcaseWhere(q.showcase));
  if (q.proof !== undefined) where.push(`${q.proof ? '' : 'not '}(exists (select 1 from items c where c.parent_id = i.id) or exists (select 1 from item_links l where l.item_id = i.id and l.rel = 'proof'))`);
  // A day starts at midnight on the estate's clock, never at midnight UTC: an item filed this evening was filed today.
  const start = (day: string): string => instantOf(Date.parse(`${day}T00:00:00Z`)).toISOString();
  for (const d of q.dates ?? []) {
    if (d.from) add((n) => `${DATE_COLUMN[d.field]} >= $${n}::timestamptz`, start(d.from));
    if (d.to) add((n) => `${DATE_COLUMN[d.field]} < $${n}::timestamptz`, start(d.to));
  }
  if (q.after) {
    const m = /^([A-Z][A-Z0-9]{1,11})-(\d{1,9})$/.exec(q.after);
    if (!m) throw badRequest('after names an item by its key, SW-12');
    params.push(m[1]);
    add((n) => `(split_part(i.key, '-', 1) > $${n - 1} or (split_part(i.key, '-', 1) = $${n - 1} and i.number > $${n}::int))`, Number(m[2]));
  }
  if (q.q?.trim()) add((n) => `i.search @@ plainto_tsquery('english', $${n})`, q.q.trim());
  if (q.typed?.trim()) where.push(typedWhere(q.typed.trim(), (text) => `$${params.push(text)}`));
  if (q.due) {
    const d = dueWhere(q.due, params.length + 1, dayOf(), ctx.config.DUE_SOON_DAYS);
    params.push(...d.params);
    where.push(d.sql);
  }
  if (q.fact) where.push(factWhere(q.fact));
  if (q.readiness?.length) {
    const kept = await factsKept(ctx.dbRead);
    if (kept && within.spaces) params.push([...within.spaces]);
    const spaces = kept && within.spaces ? `$${params.length}::text[]` : undefined;
    add((n) => readinessIn(kept, '$1', `$${n}::text[]`, spaces), [...q.readiness]);
  }
  if (q.involves) where.push(`i.id = any(array(${namedIds(q.involves, params)}))`);
  if (q.any?.length) where.push(await anyOf(ctx, p, q.any, reach, params, within));
  // A clause that does not hold, null included: a missing label is not the label.
  for (const n of q.not ?? []) {
    // Not (none of these) is one of them, and not (not this) is this: written plainly, so a space or a key it names stays a condition an index answers.
    const twice = Object.keys(n).length === 1 ? n.not : undefined;
    if (twice?.length === 1) where.push(...(await conditions(ctx, p, twice[0]!, reach, params, within)));
    else if (twice?.length) where.push(await anyOf(ctx, p, twice, reach, params, within));
    else {
      const sub = await conditions(ctx, p, n, reach, params, within);
      if (sub.length) where.push(`not coalesce((${sub.join(' and ')}), false)`);
    }
  }
  return where;
}

/** One of these filters holds. */
async function anyOf(ctx: AppContext, p: Principal, any: readonly FindQuery[], reach: Reach, params: unknown[], within: Within): Promise<string> {
  // Each branch that names a person or keys is a few items found by index: their union is read first, as an array, never every item tested against each.
  if (any.every(narrow)) {
    const sets: string[] = [];
    for (const n of any) sets.push(await idsOf(ctx, p, n, reach, params, within));
    return `i.id = any(array(${sets.join(' union ')}))`;
  }
  const subs: string[] = [];
  for (const n of any) {
    const sub = await conditions(ctx, p, n, reach, params, within);
    subs.push(sub.length ? `coalesce((${sub.join(' and ')}), false)` : 'true');
  }
  return `(${subs.join(' or ')})`;
}

/** The ids of the items a narrow query holds; the query that reads them joins the items, so a branch read from its own index needs no second read of them. */
async function idsOf(ctx: AppContext, p: Principal, q: FindQuery, reach: Reach, params: unknown[], within: Within): Promise<string> {
  const only = Object.keys(q).filter((k) => q[k as keyof FindQuery] !== undefined);
  if (only.length === 1 && q.involves) return namedIds(q.involves, params);
  if (only.length === 1 && q.keys) {
    params.push([...q.keys]);
    return `select x.item_id from item_keys x where x.org_id = $1 and x.key = any($${params.length}::text[])`;
  }
  return `select i.id from items i where i.org_id = $1 and ${(await conditions(ctx, p, q, reach, params, within)).join(' and ')}`;
}

/** The items that name these people or teams as owner, holder, or asker: kept by person beside each item (namedBy), so a read finds them by index, never by testing every item. */
function namedIds(who: NonNullable<FindQuery['involves']>, params: unknown[]): string {
  params.push([...who.users], [...who.teams]);
  const [u, t] = [params.length - 1, params.length];
  return `select n.item_id from item_named n where n.why in ('owner', 'holder', 'asker') and ((n.subject_kind = 'user' and n.subject_id = any($${u}::text[])) or (n.subject_kind = 'team' and n.subject_id = any($${t}::text[])))`;
}

/** The clauses that each find a few items by who they name or by key. */
const NARROW: ReadonlySet<string> = new Set(['involves', 'working', 'resuming', 'keys', 'ids']);

/** Whether a query only names a person or keys, so the items it holds are few and found by index. */
function narrow(q: FindQuery): boolean {
  const set = Object.entries(q).filter(([, v]) => v !== undefined);
  return set.length > 0 && set.every(([k]) => NARROW.has(k));
}

/** Whether a query names where it reads: a space, a scope, a kind, or items by key or place in a tree. */
function namesPlace(q: FindQuery): boolean {
  return Boolean(q.workspaces?.length || q.scope || q.kinds?.length || q.keys?.length || q.ids?.length || (q.parent && q.parent !== 'none') || (q.epic && q.epic !== 'any' && q.epic !== 'none') || (q.plan && q.plan !== 'any' && q.plan !== 'none') || q.under || q.restsOn);
}

/** The parts of a query every row must hold: itself, and each query it holds twice negated, as a query read within another is. */
function musts(q: FindQuery): FindQuery[] {
  return [q, ...(q.not ?? []).flatMap((n) => (Object.keys(n).length === 1 && n.not?.length === 1 ? musts(n.not[0]!) : []))];
}

/**
 * The where clause every read of items narrows by: the query's filters and
 * what the caller may see, over `items i join item_kinds k`, with `$1` the
 * caller's organization. A list, a count, and a roadmap narrow the same way.
 */
export async function itemWhere(ctx: AppContext, p: Principal, q: FindQuery, wide: Reach): Promise<{ where: string[]; params: unknown[]; /** Whether the reader reads the row whole, when the list holds public rows too. */ whole?: string }> {
  // Estate reach opens the place a query names; a query across the hub reads as its person's own (VAN-3132).
  const reach = namesPlace(q) ? wide : blended(wide);
  const params: unknown[] = [p.orgId];
  // A list held to some spaces reads where its items stand from those spaces' facts alone.
  const spaces = musts(q).find((x) => x.workspaces)?.workspaces;
  const where = ['i.org_id = $1', ...(await conditions(ctx, p, q, reach, params, spaces ? { spaces } : {}))];
  const vis = visibleWhere(reach, params.length + 1);
  params.push(...vis.params);
  const pub = publicArm(reach, q, params);
  where.push(pub ? `(${vis.sql} or ${pub})` : vis.sql);
  return { where, params, ...(pub ? { whole: vis.sql } : {}) };
}
