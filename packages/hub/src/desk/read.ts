/**
 * What the Desk reads for a person (VAN-5017): their own work (My work,
 * VAN-3024), which waiting items are proposals, the mentions they have not
 * answered, the connectors and publications an admin must approve, and the items of theirs a release carried or a proof owes. Every
 * list reads through find or the mentions, so a row is one the reader may see.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { mine, type Mine } from '../tracking/mine.ts';
import { find, people, type Row } from '../tracking/read.ts';
import { kindByPrefix } from '../tracking/kinds.ts';
import { isProposal } from '../tracking/proposal.ts';
import { isInsight } from '../insights/insight.ts';
import { listMentions, type MentionItem } from '../mentions.ts';
import { deskQueue, type Desk, type DeskInput, type Question } from './queue.ts';
import { weighRows } from './weight.ts';
import { agentLabels } from '../auth/agents.ts';
import { waitingGates } from './gates.ts';

/** How long a mention stays on the Desk unanswered. */
export const MENTION_DAYS = 7;

/** The most rows each check list reads. */
const CHECK_PAGE = 20;

/** The keys among these whose kind is a proposal, and those whose kind is an insight, each kind read once. */
async function formKeys(ctx: AppContext, orgId: string, keys: readonly string[]): Promise<{ proposals: Set<string>; insights: Set<string> }> {
  const kinds = new Map<string, 'proposal' | 'insight' | undefined>();
  const proposals = new Set<string>();
  const insights = new Set<string>();
  for (const key of keys) {
    const prefix = key.slice(0, key.lastIndexOf('-'));
    if (!kinds.has(prefix)) {
      const kind = await kindByPrefix(ctx.dbRead, orgId, prefix);
      kinds.set(prefix, !kind ? undefined : isProposal(kind.definition) ? 'proposal' : isInsight(kind.definition) ? 'insight' : undefined);
    }
    const form = kinds.get(prefix);
    if (form === 'proposal') proposals.add(key);
    else if (form === 'insight') insights.add(key);
  }
  return { proposals, insights };
}

/** The open, recent mentions of the reader that they have not replied to in the comment's thread. */
export async function unansweredMentions(ctx: AppContext, p: Principal, now = Date.now()): Promise<MentionItem[]> {
  const recent = (await listMentions(ctx, p)).filter((m) => !m.resolved && now - m.createdAt.getTime() < MENTION_DAYS * 86_400_000);
  if (!recent.length) return [];
  const replied = new Set((await ctx.dbRead.query<{ reply_to: string }>('select reply_to from comments where author_user_id = $1 and reply_to = any($2::text[])', [p.userId, recent.map((m) => m.commentId)])).map((r) => r.reply_to));
  return recent.filter((m) => !replied.has(m.commentId));
}

/**
 * The newest question on each item that waits on the reader's answer: its
 * words, who asked it, and whether a run still holds the item. One read for
 * the events, one for the agents' names, and one for the people's.
 */
export async function questionsOf(ctx: AppContext, orgId: string, rows: readonly Row[]): Promise<Map<string, Question>> {
  if (!rows.length) return new Map();
  const asked = await ctx.dbRead.query<{ key: string; agent_id: string | null; actor_id: string | null; note: string | null }>(
    `select distinct on (e.item_id) i.key, e.agent_id, e.actor_id, e.data->>'note' as note
       from item_events e join items i on i.id = e.item_id
      where i.org_id = $1 and i.key = any($2::text[]) and e.type = 'moved' and (e.data->>'question') = 'true'
      order by e.item_id, e.position desc`,
    [orgId, rows.map((r) => r.key)],
  );
  const agents = await agentLabels(ctx.dbRead, asked.flatMap((a) => (a.agent_id ? [a.agent_id] : [])));
  const persons = await people(ctx, asked.flatMap((a) => (!a.agent_id && a.actor_id ? [a.actor_id] : [])));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out = new Map<string, Question>();
  for (const a of asked) {
    const working = !!byKey.get(a.key)?.run;
    const agent = a.agent_id ? agents.get(a.agent_id) : undefined;
    const person = a.actor_id ? persons.get(a.actor_id) : undefined;
    const by: Question['by'] = agent ? { kind: 'agent', name: agent, live: working } : person ? { kind: 'person', name: person } : { kind: 'hub' };
    out.set(a.key, { text: a.note ?? '', by, working });
  }
  return out;
}

/** What the Desk's queue is folded from, beside the reader's own work and the names of their spaces. */
export type DeskParts = Omit<DeskInput, 'mine' | 'names'>;

/** What the reader's Desk is folded from, with the work it reads. With elsewhere false, only what the hub holds. */
export async function deskParts(ctx: AppContext, p: Principal, opts: { readonly elsewhere?: boolean } = {}): Promise<{ parts: DeskParts; mine: Mine }> {
  const m = await mine(ctx, p, undefined, opts);
  const [{ proposals, insights }, mentions, unreported, unproven, freed, gates] = await Promise.all([
    formKeys(ctx, p.orgId, m.waiting.rows.map((r) => r.key)),
    unansweredMentions(ctx, p),
    find(ctx, p, { owner: 'me', fact: 'unreported', limit: CHECK_PAGE }),
    find(ctx, p, { owner: 'me', fact: 'unproven', limit: CHECK_PAGE }),
    find(ctx, p, { owner: 'me', fact: 'freed', limit: CHECK_PAGE }),
    waitingGates(ctx, p),
  ]);
  const asking = m.waiting.rows.filter((r) => (m.waiting.why[r.key] ?? []).includes('answer its question'));
  const keys = [...new Set([...m.waiting.rows, ...unreported.rows, ...unproven.rows, ...freed.rows, ...m.stopped.rows, ...m.due.rows, ...m.waiting.stale.map((g) => g.first)].map((r) => r.key))];
  const [weights, questions] = await Promise.all([weighRows(ctx, p, keys, m.waiting.records.rows.map((r) => r.id)), questionsOf(ctx, p.orgId, asking)]);
  return { parts: { proposals, insights, mentions, unreported: unreported.rows, unproven: unproven.rows, freed: freed.rows, weights, questions, gates }, mine: m };
}

/** The reader's Desk read from its sources, with the work it was folded from for the Floor column. With elsewhere false, only the rows the hub holds. */
export async function readDesk(ctx: AppContext, p: Principal, names: (slug: string) => string, opts: { readonly elsewhere?: boolean } = {}): Promise<{ desk: Desk; mine: Mine }> {
  const { parts, mine: m } = await deskParts(ctx, p, opts);
  return { desk: deskQueue({ ...parts, mine: m, names }), mine: m };
}
