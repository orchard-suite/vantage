/**
 * What an ended turn rests on and names, kept as one `turn.things` event
 * (VANW-151): the things its tools read or found (sources.ts), each key
 * its words or its sources name, resolved for the person through the one
 * resolver (VAN-0005), and the keys among them that wait on the person,
 * whose own question cards the chat draws under the answer (VAN-3142
 * point 4). The hub calls it once a host's turn ends. A turn that ended before the hub kept them has them kept once,
 * after the migrations (`backfillTurnThings`). A turn holds one such
 * event however many keepers reach it at once: the keeper checks while it
 * holds the conversation, and the table's index refuses a second.
 */
import { splitKeys } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import type { AskCard } from '../tracking/questions.ts';
import { personPrincipal } from '../models/desk.ts';
import { linksFor } from '../text/links.ts';
import { setOrgSetting } from '../org-settings.ts';
import { waitingCard } from '../web/waiting-card.ts';
import type { EventBody, TurnLink } from './contract.ts';
import { turnSources } from './sources.ts';
import { append } from './store.ts';
import { noProving } from '../proving/org.ts';

export interface EndedTurn {
  readonly userId: string;
  readonly conversationId: string;
  readonly turn: string;
}

/** The most keys one turn resolves: an answer that names more is a list, and its first ones are enough. */
const KEYS_MAX = 60;
/** The organization setting that says its turns from before the hub kept a turn's things have theirs. */
const BACKFILLED = 'sprout-turn-things';

/** Says, inside an append, that the turn already holds its things, so the append keeps nothing. */
class Kept extends Error {}

/** Keeps a turn's things, once; a turn that named and read nothing keeps none, and so does one that holds them already. A failure is logged, never the turn's. `late` keeps them long after the turn, so the conversation's own time stays where it was. */
export async function keepTurnThings(ctx: AppContext, t: EndedTurn, late = false): Promise<boolean> {
  try {
    const body = await turnThings(ctx, t);
    if (!body) return false;
    // The append holds the conversation here, so two keepers of one turn go one after the other and the second finds the first's.
    const once = async (tx: Db): Promise<void> => {
      const had = await tx.query(`select 1 from sprout_events where conversation_id = $1 and body->>'kind' = 'turn.things' and body->>'turn' = $2 limit 1`, [t.conversationId, t.turn]);
      if (had.length) throw new Kept();
    };
    await append(ctx.db, t.conversationId, [body], { also: once, ...(late ? { quiet: true as const } : {}) });
    return true;
  } catch (e) {
    if (e instanceof Kept) return false;
    ctx.log.warn('sprout.turn-things.failed', { conversationId: t.conversationId, turn: t.turn, error: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/**
 * Keeps the things of every turn that ended before the hub kept them, so
 * an old answer shows what it read and titles the keys it names like a
 * new one. Runs with the migrations, once for each organization: its
 * setting says it is done. Pods that migrate at once may each run it;
 * each turn is still kept once (`keepTurnThings`).
 */
export async function backfillTurnThings(ctx: AppContext): Promise<number> {
  const orgs = await ctx.db.query<{ id: string }>(`select id from orgs where ${noProving('id')} and not (coalesce(settings, '{}'::jsonb) ? $1) order by id`, [BACKFILLED]);
  let kept = 0;
  for (const org of orgs) {
    // One read of the organization's turn ends and kept things: what ended and kept none is what is owed.
    const rows = await ctx.db.query<{ conversation_id: string; user_id: string; kind: string; turn: string }>(
      `select c.id as conversation_id, c.user_id, e.body->>'kind' as kind, e.body->>'turn' as turn
         from sprout_conversations c join sprout_events e on e.conversation_id = c.id
        where c.org_id = $1 and e.body->>'kind' in ('turn.ended', 'turn.things')
        order by c.id, e.seq`,
      [org.id],
    );
    const has = new Set(rows.flatMap((r) => (r.kind === 'turn.things' ? [`${r.conversation_id}\n${r.turn}`] : [])));
    for (const t of rows) {
      if (t.kind !== 'turn.ended' || has.has(`${t.conversation_id}\n${t.turn}`)) continue;
      if (await keepTurnThings(ctx, { userId: t.user_id, conversationId: t.conversation_id, turn: t.turn }, true)) kept++;
    }
    await setOrgSetting(ctx.db, org.id, BACKFILLED, true);
  }
  if (orgs.length) ctx.log.info('sprout.turn-things.backfilled', { orgs: orgs.length, kept });
  return kept;
}

/** The `turn.things` event of one ended turn, or none when it holds nothing. */
export async function turnThings(ctx: AppContext, t: EndedTurn): Promise<Extract<EventBody, { kind: 'turn.things' }> | undefined> {
  const turn = await ctx.db.query<{ body: EventBody }>(
    `select body from sprout_events where conversation_id = $1 and body->>'turn' = $2 and body->>'kind' in ('text', 'tool.started') order by seq`,
    [t.conversationId, t.turn],
  );
  const started = turn.flatMap((r) => (r.body.kind === 'tool.started' && r.body.parent === undefined ? [r.body] : []));
  const ended = started.length
    ? await ctx.db.query<{ body: EventBody }>(`select body from sprout_events where conversation_id = $1 and body->>'kind' = 'tool.ended' and body->>'call' = any($2::text[])`, [t.conversationId, started.map((s) => s.call)])
    : [];
  const outputs = new Map(ended.flatMap((r) => (r.body.kind === 'tool.ended' && !r.body.error ? [[r.body.call, r.body.output] as const] : [])));
  const sources = turnSources(started.flatMap((s) => (outputs.has(s.call) ? [{ name: s.name, output: outputs.get(s.call)! }] : [])));
  // Each reply is its own text: joined bare, a key that opens one would read as the tail of the last.
  const replies = new Map<number, string>();
  for (const r of turn) if (r.body.kind === 'text') replies.set(r.body.block, (replies.get(r.body.block) ?? '') + r.body.delta);
  const words = [...replies.values()].join('\n');
  const keysIn = (text: string): string[] => splitKeys(text).flatMap((p) => ('key' in p ? [p.key] : []));
  // What may wait on the person: a thing the answer names, or one the turn opened.
  const named = new Set([...keysIn(words), ...sources.flatMap((s) => (s.how === 'read' && s.address ? keysIn(s.address) : []))]);
  const keys = new Set([...named, ...sources.flatMap((s) => (s.address ? keysIn(s.address) : []))]);
  if (!sources.length && !keys.size) return undefined;
  const person = await personPrincipal(ctx.db, t.userId);
  if (!person) return undefined;
  const resolved = keys.size ? await linksFor(ctx, person, [...keys].slice(0, KEYS_MAX)) : new Map();
  const links: Record<string, TurnLink> = {};
  for (const [key, l] of resolved) links[key] = { url: l.url, kind: l.kind, ...(l.title ? { title: l.title } : {}), ...(l.aside ? { aside: l.aside } : {}) };
  // Each thing the answer names that waits on the person, in the order it names them: its card asks it, so the answer never has to.
  const asks: string[] = [];
  for (const [key, l] of Object.entries(links)) {
    if (l.kind === 'term' || !named.has(key)) continue;
    if (await waitingCard(ctx, person, key, l.kind)) asks.push(key);
  }
  // A source the hub knows by key reads with its title.
  const titled = sources.map((s) => (s.address && !s.title && links[s.address]?.title ? { ...s, title: links[s.address]!.title! } : s));
  return { kind: 'turn.things', turn: t.turn, sources: titled, links, asks };
}

/** The cards a turn's things hold for the person now, in the order the turn named them. A thing a later turn names again shows its card there alone, so one card stands for it in the conversation. */
export async function turnCards(ctx: AppContext, p: Principal, conversationId: string, turn: string): Promise<AskCard[]> {
  const row = await ctx.db.query<{ body: EventBody }>(`select body from sprout_events where conversation_id = $1 and body->>'kind' = 'turn.things' and body->>'turn' = $2 order by seq desc limit 1`, [conversationId, turn]);
  const things = row[0]?.body;
  if (things?.kind !== 'turn.things' || !things.asks.length) return [];
  const later = await askedLater(ctx.db, conversationId, turn);
  const cards: AskCard[] = [];
  for (const key of things.asks) {
    if (later.has(key)) continue;
    const kind = things.links[key]?.kind;
    const card = kind === 'item' || kind === 'record' ? await waitingCard(ctx, p, key, kind) : undefined;
    if (card) cards.push(card);
  }
  return cards;
}

/** The things that turns ended after this one name as waiting on the person: by when each turn ended, never by when its things were kept, so a turn kept late (the backfill) keeps its place. */
export async function askedLater(db: Db, conversationId: string, turn: string): Promise<Set<string>> {
  const rows = await db.query<{ key: string }>(
    `select distinct jsonb_array_elements_text(t.body->'asks') as key
       from sprout_events t join sprout_events e on e.conversation_id = t.conversation_id and e.body->>'kind' = 'turn.ended' and e.body->>'turn' = t.body->>'turn'
      where t.conversation_id = $1 and t.body->>'kind' = 'turn.things'
        and e.seq > (select max(seq) from sprout_events where conversation_id = $1 and body->>'kind' = 'turn.ended' and body->>'turn' = $2)`,
    [conversationId, turn],
  );
  return new Set(rows.map((r) => r.key));
}
