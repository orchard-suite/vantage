/**
 * What an ended turn rests on and names, kept as one `turn.things` event
 * (VANW-151): the things its tools read, the searches they made, and the
 * apps that did not answer (sources.ts), the marks its facts carry that
 * hold (fact-marks.ts), each key
 * its words or its sources name, resolved for the person through the one
 * resolver (VAN-0005), and the keys among them that wait on the person,
 * whose own question cards the chat draws under the answer (VAN-3142
 * point 4, asked.ts). The hub calls it once a host's turn ends. A turn that ended before the hub kept them has them kept once,
 * after the migrations (`backfillTurnThings`). A turn holds one such
 * event however many keepers reach it at once: the keeper checks while it
 * holds the conversation, and the table's index refuses a second.
 */
import { splitKeys } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { personPrincipal } from '../models/desk.ts';
import { linksFor } from '../text/links.ts';
import { setOrgSetting } from '../org-settings.ts';
import { agentShelf } from '../templates/shelf.ts';
import { waitingCard } from '../web/waiting-card.ts';
import type { EventBody, NewsLine, TurnLink } from './contract.ts';
import { heldMarks, turnSources, type Call, type Source } from './sources.ts';
import type { ToolSaid } from './source-apps.ts';
import { append } from './store.ts';
import { askSites } from '../sites/linked.ts';
import { sitesIn } from '../sites/named.ts';
import { noProving } from '../proving/org.ts';

export interface EndedTurn {
  readonly userId: string;
  readonly conversationId: string;
  readonly turn: string;
}

/** The most keys one turn resolves: an answer that names more is a list, and its first ones are enough. */
const KEYS_MAX = 60;
/** The organization setting that says its turns from before the hub kept a turn's things as they are now have theirs. */
const BACKFILLED = 'sprout-turn-sources';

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
 * new one. One kept before a source named its app has its sources read
 * again from the same calls. Runs with the migrations, once for each
 * organization: its setting says it is done. Pods that migrate at once may
 * each run it; each turn is still kept once (`keepTurnThings`).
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
    const said = await toolsOf(ctx, org.id);
    for (const t of rows) {
      if (t.kind === 'turn.things') kept += Number(await readAgain(ctx, { userId: t.user_id, conversationId: t.conversation_id, turn: t.turn }, said));
      if (t.kind !== 'turn.ended' || has.has(`${t.conversation_id}\n${t.turn}`)) continue;
      if (await keepTurnThings(ctx, { userId: t.user_id, conversationId: t.conversation_id, turn: t.turn }, true)) kept++;
    }
    await setOrgSetting(ctx.db, org.id, BACKFILLED, true);
  }
  if (orgs.length) ctx.log.info('sprout.turn-things.backfilled', { orgs: orgs.length, kept });
  return kept;
}

/** What the organization's shelf says of each tool: the product it calls. */
async function toolsOf(ctx: AppContext, orgId: string): Promise<ToolSaid> {
  const by = new Map((await agentShelf(ctx.db, orgId))?.map((t) => [t.id, { product: t.product }]));
  return (server) => by.get(server);
}

/** The turn's own tool calls that ended, in order; a subagent's are its own. */
async function callsOf(db: Db, t: EndedTurn): Promise<Call[]> {
  const rows = await db.query<{ call: string; name: string; input: unknown; output: string; error: boolean; at: Date }>(
    // Each side is read out of its events once, then joined on those words: a join on the events themselves opens each one again for every call it is held against.
    `with began as materialized (
       select s.seq, s.body->>'call' as call, s.body->>'name' as name, s.body->'input' as input
         from sprout_events s where s.conversation_id = $1 and s.body->>'kind' = 'tool.started' and s.body->>'turn' = $2 and not (s.body ? 'parent')),
          ended as materialized (
       select e.at, e.body->>'call' as call, e.body->'input' as input, e.body->>'output' as output, (e.body->>'error')::boolean as error
         from sprout_events e where e.conversation_id = $1 and e.body->>'kind' = 'tool.ended')
     select b.call, b.name, coalesce(e.input, b.input) as input, e.output, e.error, e.at
       from began b join ended e on e.call = b.call order by b.seq`,
    [t.conversationId, t.turn],
  );
  return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
}

/** A source the hub knows by key has its title and its page. */
const titled = (sources: readonly Source[], links: Readonly<Record<string, TurnLink>>): Source[] =>
  sources.map((s) => {
    const l = s.address ? links[s.address] : undefined;
    return l ? { ...s, ...(l.title && s.title === s.address ? { title: l.title } : {}), ...(s.link ? {} : { link: l.url }) } : s;
  });

/** Reads a kept turn's sources again, where they were kept before a source named its app; whether it did. */
async function readAgain(ctx: AppContext, t: EndedTurn, said: ToolSaid): Promise<boolean> {
  const [row] = await ctx.db.query<{ seq: number; links: Record<string, TurnLink> }>(
    `select seq, body->'links' as links from sprout_events where conversation_id = $1 and body->>'kind' = 'turn.things' and body->>'turn' = $2 and jsonb_array_length(body->'sources') > 0 and not (body->'sources'->0 ? 'app')`,
    [t.conversationId, t.turn],
  );
  if (!row) return false;
  const sources = titled(turnSources(await callsOf(ctx.db, t), said), row.links);
  await ctx.db.query(`update sprout_events set body = jsonb_set(body, '{sources}', $3::jsonb) where conversation_id = $1 and seq = $2`, [t.conversationId, row.seq, JSON.stringify(sources)]);
  return true;
}

/** The `turn.things` event of one ended turn, or none when it holds nothing. */
export async function turnThings(ctx: AppContext, t: EndedTurn): Promise<Extract<EventBody, { kind: 'turn.things' }> | undefined> {
  const person = await personPrincipal(ctx.db, t.userId);
  if (!person) return undefined;
  const turn = await ctx.db.query<{ body: EventBody }>(`select body from sprout_events where conversation_id = $1 and body->>'turn' = $2 and body->>'kind' = 'text' order by seq`, [t.conversationId, t.turn]);
  const calls = await callsOf(ctx.db, t);
  const sources = turnSources(calls, await toolsOf(ctx, person.orgId));
  const says = turn.flatMap((r) => (r.body.kind === 'text' ? (r.body.marks ?? []).map((m) => m.says) : []));
  const marks = says.length ? heldMarks(says, sources, calls) : [];
  // Each reply is its own text: joined bare, a key that opens one would read as the tail of the last.
  const replies = new Map<number, string>();
  for (const r of turn) if (r.body.kind === 'text') replies.set(r.body.block, (replies.get(r.body.block) ?? '') + r.body.delta);
  const words = [...replies.values()].join('\n');
  // The marks its links and its sources wear, fetched now so no reader's browser asks a site.
  await askSites(ctx.db, person.orgId, [...new Set([...sitesIn(words), ...sources.flatMap((s) => (s.how === 'read' && s.site ? [s.site] : []))])]);
  const keysIn = (text: string): string[] => splitKeys(text).flatMap((p) => ('key' in p ? [p.key] : []));
  // What may wait on the person: a thing the answer names, or one the turn opened.
  const named = new Set([...keysIn(words), ...sources.flatMap((s) => (s.how === 'read' && s.address ? keysIn(s.address) : []))]);
  // A wake's own items link in the chat beside what the turn read, whether its words name them or not.
  const woke = (await ctx.db.query<{ news: readonly NewsLine[] | null }>('select news from sprout_queue where conversation_id = $1 and turn = $2 and news is not null', [t.conversationId, t.turn])).flatMap((r) => (r.news ?? []).flatMap((l) => (l.what === 'chat' ? [] : [l.key])));
  const keys = new Set([...named, ...woke, ...sources.flatMap((s) => (s.address ? keysIn(s.address) : []))]);
  if (!sources.length && !keys.size) return undefined;
  const resolved = keys.size ? await linksFor(ctx, person, [...keys].slice(0, KEYS_MAX)) : new Map();
  const links: Record<string, TurnLink> = {};
  for (const [key, l] of resolved) links[key] = { url: l.url, kind: l.kind, ...(l.title ? { title: l.title } : {}), ...(l.aside ? { aside: l.aside } : {}) };
  // Each thing the answer names that waits on the person, in the order it names them: its card asks it, so the answer never has to.
  const asks: string[] = [];
  for (const [key, l] of Object.entries(links)) {
    if (l.kind === 'term' || !named.has(key)) continue;
    if (await waitingCard(ctx, person, key, l.kind)) asks.push(key);
  }
  return { kind: 'turn.things', turn: t.turn, sources: titled(sources, links), links, asks, ...(marks.length ? { marks } : {}) };
}
