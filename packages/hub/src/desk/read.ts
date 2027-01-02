/**
 * What the Desk reads for a person (VAN-5017): their own work (`@me`,
 * VAN-3024), which waiting items are proposals, the mentions they have not
 * answered, the connectors and publications an admin must approve, and the items of theirs a release carried or a proof owes. Every
 * list reads through find or the mentions, so a row is one the reader may see.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { ASKS_PAGE, mine, type Mine } from '../tracking/mine.ts';
import { find, people, type Row } from '../tracking/read.ts';
import { rootOf, type KindDef } from '../tracking/kinds.ts';
import { GO_OPEN } from '../tracking/go.ts';
import { isProposal, proposalAsk, type ProposalAsk } from '../tracking/proposal.ts';
import { isInsight } from '../insights/insight.ts';
import { listMentions, type MentionItem } from '../mentions.ts';
import { deskQueue, firstWords, type Desk, type DeskInput, type PlanFacts, type Question } from './queue.ts';
import { reviewCards } from '../review/read.ts';
import { headOf } from '../tracking/question-shape.ts';
import { weighRows } from './weight.ts';
import { snoozeMine, snoozeParts } from './snoozed-view.ts';
import { agentsShown, type AgentRef } from '../auth/agents-shown.ts';
import { waitingGates } from './gates.ts';
import { questionFor } from '../tracking/questions.ts';
import type { ItemState } from '../tracking/state.ts';
import { startedOn } from '../tracking/started.ts';
import { closable } from './closes.ts';
import { setsOn } from '../tracking/request-set.ts';
import { placesIn, programNext, streamKinds } from '../tracking/next.ts';

/** How long a mention stays on the Desk unanswered. */
export const MENTION_DAYS = 7;

/** The longest a step's title reads on its row. */
const HEAD_MAX = 120;

/** The most rows each check list reads. */
const CHECK_PAGE = 20;

/** The keys among these whose kind is a proposal, an insight, or a task, and what each proposal asks of its approver, and the sprints among them with their days and what shipped. */
async function formKeys(ctx: AppContext, orgId: string, keys: readonly string[]): Promise<{ proposals: Set<string>; insights: Set<string>; tasks: Set<string>; proposalAsks: Map<string, ProposalAsk>; plans: Map<string, PlanFacts> }> {
  const proposals = new Set<string>();
  const insights = new Set<string>();
  const tasks = new Set<string>();
  const sprints: string[] = [];
  const rows = keys.length ? await ctx.dbRead.query<{ key: string; definition: KindDef }>('select i.key, k.definition from item_rows i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.key = any($2::text[])', [orgId, [...keys]]) : [];
  for (const r of rows) {
    if (isProposal(r.definition)) proposals.add(r.key);
    else if (isInsight(r.definition)) insights.add(r.key);
    else if (rootOf(r.definition) === 'task') tasks.add(r.key);
    else if (rootOf(r.definition) === 'plan') sprints.push(r.key);
  }
  const bodies = proposals.size ? await ctx.dbRead.query<{ key: string; text: string }>('select i.key, b.text from item_rows i join item_bodies b on b.id = i.body_id where i.org_id = $1 and i.key = any($2::text[])', [orgId, [...proposals]]) : [];
  const read = bodies.flatMap((b) => {
    const a = proposalAsk(b.text);
    return a ? [[b.key, a] as const] : [];
  });
  // A plan that started by itself and found work to change names itself on the row (plan-auto.ts).
  const refreshed = read.flatMap(([, a]) => (a.plan ? [a.plan] : []));
  const ran = new Map(refreshed.length ? (await ctx.dbRead.query<{ key: string; title: string }>("select key, title from items where org_id = $1 and key = any($2::text[]) and class = 'in-progress' and auto ? 'ran'", [orgId, refreshed])).map((r) => [r.key, r.title] as const) : []);
  const proposalAsks = new Map(read.map(([key, a]) => [key, a.plan && ran.has(a.plan) ? { ...a, starts: ran.get(a.plan)! } : a] as const));
  const planned = sprints.length
    ? await ctx.dbRead.query<{ key: string; start: string | null; end: string | null; items: number; shipped: number }>(
        `select i.key, i.labels ->> 'start' as start, i.labels ->> 'end' as end, count(x.id)::int as items, count(x.id) filter (where x.class = 'done')::int as shipped
           from item_rows i left join items x on x.plan_id = i.id where i.org_id = $1 and i.key = any($2::text[]) group by i.id, i.key, i.labels`,
        [orgId, sprints],
      )
    : [];
  const reviews = await reviewCards(ctx.dbRead, orgId, sprints);
  const plans = new Map(planned.map((r) => [r.key, { ...(reviews.has(r.key) ? { review: reviews.get(r.key)! } : {}), ...(r.start ? { start: r.start } : {}), ...(r.end ? { end: r.end } : {}), items: r.items, shipped: r.shipped }]));
  return { proposals, insights, tasks, proposalAsks, plans };
}

/**
 * The stopped items among these that a person started (VAN-3211). The
 * check starts such an item again itself, or asks its person on it
 * (VAN-3191), so the stop is no second card.
 */
async function carriedGoals(ctx: AppContext, p: Pick<Principal, 'orgId'>, rows: readonly Row[]): Promise<Set<string>> {
  if (!rows.length) return new Set();
  const found = await ctx.dbRead.query<{ key: string }>(
    `select g.key from items g where g.org_id = $1 and g.key = any($2::text[])
        and ${GO_OPEN}`,
    [p.orgId, rows.map((r) => r.key)],
  );
  return new Set(found.map((r) => r.key));
}

/** The open, recent mentions of the reader that they have not replied to in the comment's thread. */
export async function unansweredMentions(ctx: AppContext, p: Principal, now = Date.now()): Promise<MentionItem[]> {
  const recent = (await listMentions(ctx, p)).filter((m) => !m.resolved && now - m.createdAt.getTime() < MENTION_DAYS * 86_400_000);
  if (!recent.length) return [];
  const replied = new Set((await ctx.dbRead.query<{ reply_to: string }>('select reply_to from comments where author_user_id = $1 and reply_to = any($2::text[])', [p.userId, recent.map((m) => m.commentId)])).map((r) => r.reply_to));
  return recent.filter((m) => !replied.has(m.commentId));
}

/**
 * The open question on each item that waits on the reader's answer
 * (VAN-3137): its words, who asked it, and whether a run still holds the
 * item. One read for the questions, one for the agents' names, and one for
 * the people's.
 */
export async function questionsOf(ctx: AppContext, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds'>, rows: readonly Row[]): Promise<Map<string, Question>> {
  if (!rows.length) return new Map();
  const items = await ctx.dbRead.query<{ key: string; questions: ItemState['questions'] }>('select key, questions from items where org_id = $1 and key = any($2::text[])', [p.orgId, rows.map((r) => r.key)]);
  const asked = items.flatMap((i) => {
    const q = questionFor(i, p);
    return q ? [{ key: i.key, q }] : [];
  });
  const refOf = (q: AgentRef): AgentRef => ({ agent: q.agent, run: q.run });
  const agents = await agentsShown(ctx.dbRead, p.orgId, asked.flatMap((a) => (a.q.agent ? [refOf(a.q)] : [])));
  const persons = await people(ctx, asked.flatMap((a) => (!a.q.agent && a.q.by ? [a.q.by] : [])));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out = new Map<string, Question>();
  for (const { key, q } of asked) {
    const working = !!byKey.get(key)?.run;
    const agent = q.agent ? agents(refOf(q)) : undefined;
    const person = q.by ? persons.get(q.by) : undefined;
    const by: Question['by'] = agent ? { kind: 'agent', name: agent.label, shown: agent, live: working } : person ? { kind: 'person', name: person } : { kind: 'hub' };
    const choices = q.choices?.length ?? q.options?.length ?? 0;
    const head = q.step ? firstWords(headOf(q.text), HEAD_MAX) : q.header;
    const labels = q.multi ? undefined : (q.choices?.map((c) => c.label) ?? q.options);
    out.set(key, { text: q.text, by, working, ...(q.step ? { step: true as const } : {}), ...(choices ? { choices } : {}), ...(head ? { head } : {}), ...(labels?.length ? { labels } : {}) });
  }
  return out;
}

/** When each of these items began to wait on the reader: one that `asks` them something, when its question was asked; any other, when it came to its state. */
async function sinceOf(ctx: AppContext, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds'>, keys: readonly string[], asks: ReadonlySet<string>): Promise<Map<string, string>> {
  if (!keys.length) return new Map();
  const rows = await ctx.dbRead.query<{ key: string; questions: ItemState['questions']; state_since: Date }>('select key, questions, state_since from items where org_id = $1 and key = any($2::text[])', [p.orgId, keys]);
  return new Map(rows.map((r) => [r.key, (asks.has(r.key) ? questionFor(r, p)?.at : undefined) ?? r.state_since.toISOString()]));
}

/**
 * What is free for the reader to start: items of theirs whose waits all
 * closed, except that an item in an initiative is free only when it is that
 * initiative's next item in the lineup (VAN-3164, VAN-3165); every next
 * item of theirs is.
 */
async function toStart(ctx: AppContext, p: Principal): Promise<Row[]> {
  const kinds = await streamKinds(ctx.dbRead, p.orgId);
  const [freed, places, streams] = await Promise.all([find(ctx, p, { owner: 'me', fact: 'freed', limit: CHECK_PAGE }), placesIn(ctx.dbRead, p.orgId, kinds), programNext(ctx.dbRead, p.orgId, kinds)]);
  const inStreams = new Set([...places.values()].map((x) => x.key));
  const next = streams.flatMap((s) => (s.next ? [s.next.key] : []));
  const mineNext = next.length ? (await find(ctx, p, { owner: 'me', keys: next, limit: next.length })).rows : [];
  const out = [...mineNext, ...freed.rows.filter((r) => !inStreams.has(r.key))];
  return out.filter((r, i) => out.findIndex((x) => x.key === r.key) === i).slice(0, CHECK_PAGE);
}

import { holding } from '../tracking/held.ts';

/** What the Desk's queue is folded from, beside the reader's own work their address, and the names of their spaces. */
export type DeskParts = Omit<DeskInput, 'mine' | 'names' | 'me'>;

/** The work each ruling that waits on the reader holds (VAN-0025), by the row's ref: a record's citation, or `conflict:<n>`. */
async function holdingRulings(ctx: AppContext, p: Principal, m: Mine): Promise<Map<string, string[]>> {
  const records = m.waiting.records.rows.map((r) => [`record:${r.id}`, r.ref] as const);
  const clashes = m.waiting.conflicts.rows.map((c) => [`conflict:${c.number}`, `conflict:${c.number}`] as const);
  const held = await holding(ctx.dbRead, p.orgId, [...records, ...clashes].map(([t]) => t));
  return new Map([...records, ...clashes].flatMap(([t, ref]) => (held.has(t) ? [[ref, held.get(t)!] as const] : [])));
}

/** What the reader's Desk is folded from, with the work it reads. With elsewhere false, only what the hub holds. */
export async function deskParts(ctx: AppContext, p: Principal, opts: { readonly elsewhere?: boolean } = {}): Promise<{ parts: DeskParts; mine: Mine }> {
  const m = await mine(ctx, p, undefined, { ...opts, asks: ASKS_PAGE });
  const [{ proposals, insights, tasks, proposalAsks, plans }, mentions, orphan, freed, gates] = await Promise.all([
    formKeys(ctx, p.orgId, m.waiting.rows.map((r) => r.key)),
    unansweredMentions(ctx, p),
    find(ctx, p, { owner: 'me', fact: 'orphan', limit: CHECK_PAGE }),
    toStart(ctx, p),
    waitingGates(ctx, p),
  ]);
  const asking = m.waiting.rows.filter((r) => (m.waiting.why[r.key] ?? []).includes('answer its question'));
  const keys = [...new Set([...m.waiting.rows, ...m.start.rows, ...orphan.rows, ...freed, ...m.stopped.rows, ...m.due.rows, ...m.waiting.insights.map((g) => g.first)].map((r) => r.key))];
  const [weights, questions, since, carried, held, started, closes, sets] = await Promise.all([weighRows(ctx, p, keys, m.waiting.records.rows.map((r) => r.id)), questionsOf(ctx, p, asking), sinceOf(ctx, p, m.waiting.rows.map((r) => r.key), new Set(asking.map((r) => r.key))), carriedGoals(ctx, p, m.stopped.rows), holdingRulings(ctx, p, m), startedOn(ctx, p, keys), closable(ctx, p, orphan.rows.map((r) => r.key)), setsOn(ctx.dbRead, p.orgId, m.waiting.rows.map((r) => r.key).filter((k) => ![proposals, insights, tasks].some((s) => s.has(k))))]);
  return { parts: { proposals, proposalAsks, insights, tasks, carried, mentions, orphan: orphan.rows, closes, freed, weights, questions, since, plans, gates, holds: held, started, sets }, mine: m };
}

/** The reader as an item names who filed it. */
export const meOf = async (ctx: AppContext, p: Principal): Promise<string | undefined> => (await people(ctx, [p.userId])).get(p.userId);

/** The reader's Desk read from its sources, with the work it was folded from for the Floor column. With elsewhere false, only the rows the hub holds. */
export async function readDesk(ctx: AppContext, p: Principal, names: (slug: string) => string, opts: { readonly elsewhere?: boolean } = {}): Promise<{ desk: Desk; mine: Mine }> {
  const { parts, mine: work } = await deskParts(ctx, p, opts);
  const m = await snoozeMine(ctx, p, work, parts);
  return { desk: deskQueue({ ...snoozeParts(parts, m), mine: m, me: await meOf(ctx, p), names }), mine: m };
}
