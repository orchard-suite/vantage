/**
 * The queue an agent asks (VAN-3010): what it may pick up, given
 * what it can do. It answers cards and addresses with their sizes, never
 * text, and the last handoff note, which is short enough to come along,
 * or a note a person left for the next run since, cut to that length.
 * What to read first climbs (VAN-3026): past the card and the state's
 * page, the roadmap items above it, their decisions, and its standard.
 */
import { WAKE_HELD } from './wake-hold.ts';
import type { AppContext } from '../context.ts';
import { runOf, type Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { RUN_TEXT_MAX } from './state.ts';
import { kindIsNamed, kindNames, type KindDef } from './kinds.ts';
import { builtOn, lastWord } from './built-on.ts';
import { climb, climbReach } from './climb.ts';
import { ASKED, STARTED, WAITS, factWhere } from './facts.ts';
import { STALE } from './sql-rules.ts';
import { boundAgent, coveredScopes, coveredSql } from './standing.ts';
import { reachOf, withinWhere } from './access.ts';
import { clockOf, dayOf } from '../day.ts';
import { inService } from '../in-service.ts';
import { steered } from '../steering/queue.ts';
import { anySteering } from '../steering/rules.ts';
import { budgetStop } from './budget.ts';
import { spacesOver } from './space-budget.ts';
import { NOT_BUILDERS } from './go.ts';
import { inOneOrder, placesIn, streamKinds } from './next.ts';
import { horizonSql } from './item-facts.ts';

/** The most rows the queue orders under steering before it cuts to the limit. */
const CANDIDATES = 1000;

/** Where a label's value stands in its kind's choices (`k`, the item `i`); a value the kind lacks, or none, after every choice. */
const choiceAt = (label: string): string =>
  `coalesce((select array_position(array(select jsonb_array_elements_text(l -> 'choices')), i.labels ->> '${label}') from jsonb_array_elements(k.definition -> 'labels') l where l ->> 'name' = '${label}' limit 1), 2147483647)`;

/** Whether an item is in a plan that runs. */
const RUNNING = `((select pl.class = 'in-progress' from items pl where pl.id = i.plan_id) is true)`;

/** Work in a plan that runs, in the person's rank there (VAN-3211); the rest after it. */
const PLAN_FIRST = `${RUNNING} desc, i.plan_rank collate "C" nulls last`;

/** The owner's order (VAN-3061, VAN-3211): a running plan's work first, in its rank; then a draft plan's, then priority, highest first, then place on the board, then oldest. */
export const OWNER_ORDER = `${PLAN_FIRST}, coalesce(array_position(array['now', 'next', 'later'], ${horizonSql('i')}), 4), ${choiceAt('priority')}, i.rank collate "C" nulls last, i.updated_at asc, i.key`;

/** What the queue answers: the cards, how many the caller may take now, and under steering how many a cap holds back. */
export interface QueueAnswer {
  readonly cards: QueueCard[];
  readonly total: number;
  /** The order is the steering's (VAN-3086), not the owners'. */
  readonly steered?: true;
  /** New work held back because its program is at its cap. */
  readonly held?: number;
  /** The budget the caller reached (VAN-3054): the queue gives it nothing until the window turns or the budget is raised. */
  readonly budget?: string;
  /** Items held back because every step that starts their work leads into a state at its limit (VAN-3043). */
  readonly limited?: number;
  /** Items held back because the builders in their workspace reached its limit (space-budget.ts). */
  readonly spent?: number;
  /** Items with open parts: their parts are the work, and are offered in their place. */
  readonly turn?: number;
  /** Approved items left out because they are in the backlog: in no plan, not started, and toward no milestone (VAN-3060, VAN-3211). */
  readonly backlog?: number;
}

/**
 * The not-started states, as `<kind id>:<state>`, whose items wait because
 * every move that starts their work leads into an in-progress state at its
 * limit on work in flight (VAN-3043). Items already in flight are never held.
 */
async function fullStarts(ctx: AppContext, orgId: string): Promise<string[]> {
  const kinds = await ctx.db.query<{ id: string; definition: KindDef }>(
    "select id, definition from item_kinds where org_id = $1 and exists (select 1 from jsonb_array_elements(definition -> 'states') st where st ? 'limit')",
    [orgId],
  );
  const out: string[] = [];
  for (const k of kinds) {
    const held = new Map((await ctx.db.query<{ state: string; n: number }>('select state, count(*)::int as n from items where kind_id = $1 group by state', [k.id])).map((r) => [r.state, r.n]));
    const byId = new Map(k.definition.states.map((s) => [s.id, s]));
    const full = (id: string): boolean => {
      const s = byId.get(id);
      return s?.limit !== undefined && (held.get(id) ?? 0) >= s.limit;
    };
    for (const s of k.definition.states.filter((x) => x.class === 'not-started')) {
      const starts = k.definition.moves.filter((m) => m.from === s.id && byId.get(m.to)?.class === 'in-progress').map((m) => m.to);
      if (starts.length && starts.every(full)) out.push(`${k.id}:${s.id}`);
    }
  }
  return out;
}

/** One item an agent may take, with what to read first. */
export interface QueueCard {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly kind: string;
  readonly read: readonly string[];
  readonly handoff?: string;
  /** Each finished item it waited on, with the handoff that item's run left (VAN-3211). */
  readonly builtOn?: readonly string[];
  /** A note a person left for the next run after the last run's handoff, cut to a handoff's length (VAN-3065). */
  readonly next?: string;
  /** Held for this agent to resume after its run before ended unfinished (VAN-3080), until when. */
  readonly resume?: string;
  /** For work already started: how many lines of its Done when a commit or a check still has to meet (VAN-3129). */
  readonly open?: number;
  /** A person answered a question asked on it, and no agent has read the answer yet (VAN-3146). */
  readonly answered?: true;
}

/**
 * Items not done or parked, not waiting for a person or on a ticket in
 * another tracker that is not closed (VAN-3027), not under a live
 * claim of another run, and given to the caller: delegated to the agents
 * of an owner the caller is or belongs to, or of the caller by name, or to
 * the caller's own agent (VAN-3024), waiting on a role the caller holds, or in a scope or a kind
 * a standing delegation in force gives the agent (VAN-2010). Work its
 * owner's people started, with a line of its Done when open that a commit
 * or a check meets, is already work the owner's agents may finish
 * (VAN-3129), unless the owner held it back. Any other item nobody
 * delegated is never offered, nor the backlog: approved work in no plan
 * that nobody started (VAN-3060, VAN-3211). In the owner's order (VAN-3061):
 * a running plan's work first, in the person's rank there (VAN-3211), then
 * a draft plan's, then priority, then place, oldest first only to break a tie,
 * unless a scope above the items steers (VAN-3086): then floors, its
 * lineup, and a rotation across its programs set the order, and a program
 * at its cap holds back new work. An item whose work would start in a state
 * at its limit on work in flight waits (VAN-3043). An automation token is
 * offered only what lies in the workspaces its scope covers (VAN-2014).
 */
export async function queue(ctx: AppContext, p: Principal, opts: { kinds?: readonly string[]; limit?: number } = {}): Promise<QueueAnswer> {
  // An agent at its budget, or its routine's, is given no work (VAN-3054).
  const stop = await budgetStop(ctx, p);
  if (stop) return { cards: [], total: 0, budget: stop };
  const params: unknown[] = [p.orgId, p.agent?.id ?? '', p.userId, [...p.teamIds], runOf(p), dayOf()];
  let kinds = '';
  if (opts.kinds?.length) {
    params.push(kindNames(opts.kinds));
    kinds = ` and ${kindIsNamed('k', params.length)}`;
  }
  const within = withinWhere(await reachOf(ctx, p), params.length + 1);
  params.push(...within.params);
  // A standing delegation offers its items to a background run alone (VAN-2020).
  const bound = boundAgent(p) ?? '';
  params.push(bound);
  const agentAt = params.length;
  params.push(await coveredScopes(ctx.db, p.orgId, bound, params[5] as string));
  const covered = `\n        or ($${agentAt} <> '' and ${coveredSql(1, agentAt, 6, params.length)})`;
  // Work in a workspace whose builders reached its limit waits, but for what this run holds already.
  const over = [...(await spacesOver(ctx.db, p.orgId)).keys()];
  params.push(over, [...NOT_BUILDERS]);
  const paused = `(i.workspace_id = any($${params.length - 1}::text[]) and coalesce(k.root, '') <> all($${params.length}::text[]) and coalesce(i.claim_run, 'user:' || i.claim_user) is distinct from $5)`;
  const full = await fullStarts(ctx, p.orgId);
  params.push(full);
  const limited = `(i.kind_id || ':' || i.state) = any($${params.length}::text[])`;
  // The caller is, or belongs to, the item's owner.
  const OWNED = "((i.owner_kind = 'user' and i.owner_id = $3) or (i.owner_kind = 'team' and i.owner_id = any($4::text[])))";
  // An answer goes back to whoever asked (VAN-3146): the agent that asked, any agent of its person, or, when the hub asked, the owner's agents.
  const ANSWERED = `(i.answer is not null and ((i.answer ->> 'agentId') = $2 or (i.answer ->> 'userId') = $3 or ((i.answer ->> 'userId') is null and ${OWNED})))`;
  // An order is the hub's to carry (VAN-5049): its items are offered, never the order.
  const offered = `i.org_id = $1 and i.class in ('not-started', 'in-progress')${kinds} and coalesce(k.root, '') not in ('order', 'plan') and ${within.sql} and ${inService('i.workspace_id')}
      and (i.claim_until is null or i.claim_until < now() or (i.claim_user = $3 and coalesce(i.claim_run, 'user:' || i.claim_user) = $5))
      and (case when i.resume_woke then not ${WAKE_HELD} else (i.resume_until is null or i.resume_until < now() or i.resume_agent = $2) end) and i.waiter is null
      and not ${ASKED}
      and not ${WAITS}
      and not ${STALE}
      and ((i.delegated_by is not null and ((i.delegated_agent is null and case when i.delegated_user is null then ${OWNED} else i.delegated_user = $3 end) or i.delegated_agent = $2))
        or (${STARTED} and coalesce(i.open_work, 0) > 0 and not i.held_back and i.delegated_by is null and ${OWNED})
        or ${ANSWERED}
        or exists (select 1 from item_named n where n.item_id = i.id and n.why like 'role:%' and ((n.subject_kind = 'user' and n.subject_id = $3) or (n.subject_kind = 'team' and n.subject_id = any($4::text[]))))${covered})`;
  const open = `${offered} and not ${paused}`;
  // The backlog is never offered (VAN-3060): it waits until a person plans it or starts it.
  const backlog = factWhere('backlog');
  const where = `${open} and not ${limited} and not ${backlog}`;
  const total = Number((await ctx.db.query<{ n: number }>(`select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where ${where}`, params))[0]?.n ?? 0);
  const waiting = full.length ? Number((await ctx.db.query<{ n: number }>(`select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where ${open} and ${limited} and not ${backlog}`, params))[0]?.n ?? 0) : 0;
  // The last parameter is the full states, which only the limit reads.
  const shelved = Number((await ctx.db.query<{ n: number }>(`select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where ${open} and ${backlog}`, params.slice(0, -1)))[0]?.n ?? 0);
  const spent = over.length ? Number((await ctx.db.query<{ n: number }>(`select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where ${offered} and ${paused} and not ${backlog}`, params.slice(0, -1)))[0]?.n ?? 0) : 0;
  const limit = Math.min(Math.max(1, opts.limit ?? 5), 20);
  const steers = await anySteering(ctx.db, p.orgId);
  const found = await ctx.db.query<{ id: string; key: string; title: string; state: string; class: string; began: Date | null; address: string; files: number; definition: KindDef; document_id: string; parent_id: string | null; workspace_id: string; scope: string | null; serves: string | null; resume_until: Date | null; open_work: number | null; answered: boolean; running: boolean }>(
    `select i.open_work, i.began, i.id, i.key, i.title, i.state, i.class, k.address, i.files, k.definition, k.document_id, i.parent_id, i.workspace_id, i.scope, coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id)) as serves, case when i.resume_agent = $2 and i.resume_until > now() then i.resume_until end as resume_until, i.answer is not null as answered, ${RUNNING} as running
       from items i join item_kinds k on k.id = i.kind_id where ${where} order by (i.resume_agent = $2 and i.resume_until > now()) desc nulls last, (i.answer is not null) desc, ${OWNER_ORDER} limit ${CANDIDATES}`,
    params,
  );
  // A program's items come in its lineup; an item with open parts gives way to them.
  const places = await placesIn(ctx.db, p.orgId, await streamKinds(ctx.db, p.orgId), found.map((r) => r.id));
  const may = found.filter((r) => !places.get(r.id)?.skip);
  const skipped = found.length - may.length;
  // Under steering the order is worked out over every row the agent may take, then cut to the limit.
  const steer = steers ? await steered(ctx.db, p.orgId, may.map((r) => ({ ...r, scope: r.serves, resume: r.resume_until !== null, row: r })), may.length) : undefined;
  // A running plan's rank is the person's word, so its work keeps its place; the lineup orders the rest.
  const rows = inOneOrder(steer ? steer.picked.map((x) => x.row) : may, (r) => (r.running ? undefined : places.get(r.id))).slice(0, limit);
  const cards: QueueCard[] = [];
  const reach = rows.length ? await climbReach(ctx, p) : undefined;
  for (const r of rows) {
    const read: string[] = [`${r.key} (its card and body)`];
    const page = r.definition.states.find((s) => s.id === r.state)?.page;
    if (page) {
      const doc = await maybe<{ ws: string; slug: string; attachments: { path: string; size: number }[]; version: string }>(ctx.db, 'select w.slug as ws, d.slug, v.attachments, v.id as version from documents d join workspaces w on w.id = d.workspace_id join versions v on v.id = d.head_version_id where d.id = $1', [r.document_id]);
      const a = doc?.attachments.find((x) => x.path === page);
      if (doc && a) read.push(`${doc.ws}/${doc.slug}/${page} (how to work in ${r.state}, ${a.size} bytes, version ${doc.version})`);
    }
    read.push(...(await climb(ctx, p, reach!, { id: r.id, parentId: r.parent_id, workspaceId: r.workspace_id, scope: r.scope })));
    if (r.files) read.push(`${r.key}#files (${r.files})`);
    const last = await lastWord(ctx.db, r.id);
    const handoff = last.handoff;
    const built = await builtOn(ctx, p, r);
    const next = last.next ? (last.next.length > RUN_TEXT_MAX ? `${last.next.slice(0, RUN_TEXT_MAX - 1)}… (${r.key}#notes)` : last.next) : undefined;
    cards.push({ key: r.key, title: r.title, state: r.state, kind: r.address, read, ...(handoff ? { handoff } : {}), ...(built.length ? { builtOn: built } : {}), ...(next ? { next } : {}), ...(r.resume_until ? { resume: clockOf(r.resume_until) } : {}), ...(r.began && r.open_work ? { open: r.open_work } : {}), ...(r.answered ? { answered: true as const } : {}) });
  }
  return { cards, total: total - skipped - (steer?.held ?? 0), ...(steer ? { steered: true, held: steer.held } : {}), ...(waiting ? { limited: waiting } : {}), ...(spent ? { spent } : {}), ...(skipped ? { turn: skipped } : {}), ...(shelved ? { backlog: shelved } : {}) };
}

/** A queue answer as an agent reads it: one card a few lines long, and the call that takes one. */
export function queueText(q: QueueAnswer): string {
  if (q.budget) return `nothing to pick up: ${q.budget}. Note on each item you hold what you did so far, and stop; your owner is told, and a budget is raised at vantage_read budgets`;
  const held = [q.spent ? `${q.spent} more wait: builders in their space reached its limit on what they may spend, and the work goes on when that resets or an admin raises it` : '', q.held ? `${q.held} more wait: their program is at its cap (vantage_read steering)` : '', q.limited ? `${q.limited} more wait: the state their work starts in is at its limit on work in flight` : '', q.turn ? `${q.turn} more have open parts, which are the work and are offered in their place (guide#the-one-order)` : '', q.backlog ? `${q.backlog} more are in the backlog: approved, in no plan, and not started, so not offered until a person plans or starts them` : ''].filter(Boolean).join('; ');
  if (!q.cards.length) return held ? `nothing to pick up now; ${held}` : 'nothing to pick up: every item you may take is done, waiting for a person, or claimed';
  const lines = [`${q.total} item${q.total === 1 ? '' : 's'} you may pick up, ${q.steered ? 'in the order steering sets: programs below their floor, then the lineup, then each program in turn' : "in their owner's order (a running plan's work first, in its rank; then a draft plan's, then priority and place), and a program's items in its one order"}:`];
  if (held) lines.push(held);
  for (const c of q.cards) {
    lines.push('', `${c.key}  ${c.state}  ${c.title}`, `  read first: ${c.read.join('; ')}`);
    if (c.open) lines.push(`  started; ${c.open} line${c.open === 1 ? '' : 's'} of its Done when still open for a commit or a check: meet them and tick each with its evidence (${c.key}#criteria)`);
    if (c.answered) lines.push(`  answered: a person answered the question asked on it; read the answer in ${c.key}#history, and go on`);
    if (c.resume) lines.push(`  yours to resume first, until ${c.resume}: a run of yours stopped on it before it finished, and claiming it reads where it stood`);
    if (c.handoff) lines.push(`  last handoff: ${c.handoff}`);
    for (const b of c.builtOn ?? []) lines.push(`  built on: ${b}`);
    if (c.next) lines.push(`  for the next run: ${c.next}`);
  }
  lines.push('', 'take one: vantage_item {"actions":[{"item":"<key>","claim":true}]}');
  return lines.join('\n');
}
