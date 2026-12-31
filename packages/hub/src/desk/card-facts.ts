/**
 * The three lines the hub writes on every question card, from its own
 * facts and never the asker's (VAN-0014 point 2): what happened on the
 * item that led here, what each answer starts, and what stays stuck with
 * no answer. The reader is a person back from a month away, so the
 * lead-up starts at the last thing they did on the item themselves. A
 * question the hub wrote keeps the lines it was written with: the hub
 * knew why it asked.
 */
import type { AppContext } from '../context.ts';
import { saysAgent } from '../auth/agents-shown.ts';
import { dayOf, dayText } from '../day.ts';
import type { Found } from '../tracking/access.ts';
import { stateOf } from '../tracking/kinds.ts';
import { people } from '../tracking/read.ts';
import type { Explained, QuestionCard } from '../tracking/questions.ts';
import type { Choice, EventData, ItemState, Question } from '../tracking/state.ts';
import { outcomeOf } from './other-end.ts';
import { byId } from '../load/loader.ts';
import { stepsExplained } from './explain-steps.ts';

/** What the hub adds to a question's card. Each choice carries what picking it starts. */
export interface CardFacts {
  readonly before: string;
  readonly silent: string;
  readonly choices: readonly (Choice & { readonly then: string })[];
  /** What any answer in the reader's own words starts. */
  readonly then: string;
}

interface Row {
  readonly position: string;
  readonly at: Date;
  readonly type: EventData['type'];
  readonly actor_id: string | null;
  readonly agent_id: string | null;
  readonly run: string | null;
  readonly data: EventData;
}

/** The events that are a person's or an agent's act on the item; a watch, a renewal, and a read are not. */
const ACTS: readonly EventData['type'][] = ['created', 'changed', 'moved', 'ticked', 'noted', 'asked', 'answered', 'assigned', 'delegated', 'claimed', 'held', 'released', 'linked', 'attached', 'run-ended'];

/** A day as a sentence says it: today, yesterday, or on Wed, Dec 2. */
function on(at: Date): string {
  const text = dayText(dayOf(at));
  return /^[A-Z]/.test(text) ? `on ${text}` : text;
}

const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const list = (parts: readonly string[]): string => new Intl.ListFormat('en', { type: 'conjunction' }).format(parts);

/** What a person did, in a few words that need no history to read. */
function did(d: EventData, state: (id: string) => string): string {
  switch (d.type) {
    case 'created':
      return 'filed it';
    case 'moved':
      return d.grade === 'approved' ? 'approved it' : `moved it to ${state(d.to)}`;
    case 'answered':
      return 'answered a question on it';
    case 'noted':
      return 'left a note on it';
    case 'assigned':
      return 'named its owner';
    case 'delegated':
      return d.to ? 'handed it to agents' : 'took it back from agents';
    case 'ticked':
      return 'marked a step of it met';
    case 'claimed':
    case 'held':
      return 'started working on it';
    case 'released':
      return 'stopped working on it';
    default:
      return 'changed it';
  }
}

/** Each item's acts, oldest first, read with the request's other cards' in one statement (VAN-3123). */
async function actsOn(ctx: AppContext, itemId: string): Promise<readonly Row[]> {
  const read = async (ids: readonly string[]): Promise<Map<string, Row[]>> => {
    const out = new Map(ids.map((id) => [id, [] as Row[]]));
    for (const r of await ctx.dbRead.query<Row & { item_id: string }>('select item_id, position, at, type, actor_id, agent_id, run, data from item_events where item_id = any($1::text[]) and type = any($2::text[]) order by item_id, position', [[...ids], ACTS])) out.get(r.item_id)?.push(r);
    return out;
  };
  return (await byId('item-acts', itemId, ['item_events'], read)) ?? [];
}

/** The open items that wait on each item, by number, at most 20, read with the request's other cards' in one statement. */
async function behind(ctx: AppContext, itemId: string): Promise<readonly { readonly key: string; readonly title: string }[]> {
  const read = async (ids: readonly string[]): Promise<Map<string, { key: string; title: string }[]>> => {
    const out = new Map(ids.map((id) => [id, [] as { key: string; title: string }[]]));
    const rows = await ctx.dbRead.query<{ target: string; key: string; title: string }>(`select distinct l.target, i.key, i.title, i.number from items i join item_links l on l.item_id = i.id and l.rel = 'waits-on' and l.target = any($1::text[]) where i.class not in ('done', 'parked') order by l.target, i.number`, [[...ids]]);
    for (const r of rows) {
      const list = out.get(r.target);
      if (list && list.length < 20) list.push({ key: r.key, title: r.title });
    }
    return out;
  };
  return (await byId('item-behind', itemId, ['item_rows', 'item_links'], read)) ?? [];
}

/**
 * What happened on the item that led to this question: the reader's own
 * last act on it, then what moved since. With no act of theirs, who filed
 * it and what moved since then.
 */
export async function leadUp(ctx: AppContext, f: Found, q: Pick<Question, 'id' | 'at'>, reader: string): Promise<string> {
  const s = f.item;
  const state = (id: string): string => stateOf(f.kind.definition, id)?.text ?? id.replace(/-/g, ' ');
  const asked = Date.parse(q.at);
  const rows = (await actsOn(ctx, s.id)).filter((r) => new Date(r.at).getTime() <= asked);
  const own = (r: Row): boolean => r.actor_id === reader && !r.agent_id;
  const last = rows.findLast((r) => own(r) && !(r.type === 'asked' && r.data.type === 'asked' && r.data.id === q.id));
  const first = rows[0];
  let opens: string;
  if (last) opens = `You last acted on ${s.key} ${on(last.at)}: you ${did(last.data, state)}.`;
  else {
    const who = s.askerId ? (await people(ctx, [s.askerId])).get(s.askerId) : undefined;
    const forYou = s.askerId === reader && !!first?.agent_id;
    opens = forYou ? `An agent filed ${s.key} for you ${on(first.at)}, and you have not acted on it yourself.` : first ? `${who ?? 'Someone'} filed ${s.key} ${on(first.at)}, and you have not acted on it.` : `You have not acted on ${s.key}.`;
  }
  const since = rows.filter((r) => (last ? BigInt(r.position) > BigInt(last.position) : r !== first) && !(r.data.type === 'asked' && r.data.id === q.id));
  const moves = since.filter((r): r is Row & { data: Extract<EventData, { type: 'moved' }> } => r.data.type === 'moved');
  const runs = new Set(since.filter((r) => r.agent_id && r.run).map((r) => r.run)).size;
  const notes = since.filter((r) => r.type === 'noted').length;
  const parts = [
    ...(moves.length ? [`it went from ${state(moves[0]!.data.from)} to ${state(moves.at(-1)!.data.to)}`] : []),
    ...(runs ? [`an agent worked on it ${times(runs)}`] : []),
    ...(notes ? [`${notes === 1 ? 'a note was' : `${notes} notes were`} added`] : []),
  ];
  return `${opens} ${parts.length ? `Since then ${list(parts)}.` : 'Nothing else happened on it before this question.'}`;
}

/** What stays stuck with no answer: who keeps waiting, where the item stays, and what waits behind it. */
export async function noAnswer(ctx: AppContext, f: Found, q: Partial<Pick<Question, 'agent' | 'run' | 'step'>>, idle = q.step ? 'the step stays open' : 'the question stays open'): Promise<string> {
  const s = f.item;
  const at = stateOf(f.kind.definition, s.state)?.text ?? s.state;
  const held = !!q.run && s.waiter?.run === q.run;
  const agent = held && q.agent ? await saysAgent(ctx.dbRead, s.orgId, { agent: q.agent, run: q.run }, f.caller.userId) : undefined;
  // One is named with its title and the rest are counted, so the line stays short on a phone.
  const after = await behind(ctx, s.id);
  const one = after[0];
  const waits = one ? ` ${one.key} (${one.title})${after.length > 1 ? ` and ${after.length - 1} more wait` : ' waits'} on it.` : '';
  return `${q.step ? 'Until you do it' : 'With no answer'}, ${agent ? `${agent} keeps waiting` : idle}, and ${s.key} stays in ${at}.${waits}`;
}

/** The hub's three lines for one open question, as the reader's card draws them. */
export async function cardFactsOf(ctx: AppContext, f: Found, q: Question, reader: string): Promise<CardFacts> {
  const goes = (await outcomeOf(ctx, f, { type: 'answered' }, 'answer')).before;
  const choices = (q.choices ?? (q.options ?? []).map((label): Choice => ({ label, line: '' }))).map((c) => ({ ...c, then: c.then ?? goes }));
  return { before: q.before ?? (await leadUp(ctx, f, q, reader)), silent: q.silent ?? (await noAnswer(ctx, f, q)), choices, then: goes };
}

/** Where a card's ways out that are not an answer are pressed: `explain`, or `back` for leaving to a conversation. */
const cardApi = (key: string, way: 'explain' | 'back'): string => `/api/v1/cards/${encodeURIComponent(key)}/${way}`;

/** What a card shows of its Explain, read from the item's own events: the newest explanation of this card, or who was asked to write one and has not yet. An explanation of words the card no longer says is not shown. */
export async function explainedOf(ctx: AppContext, item: Pick<ItemState, 'id' | 'claim'>, cardId: string): Promise<Explained | undefined> {
  type Said = { item_id: string; card: string; type: string; text: string | null; by: string | null; to: string | null };
  // Read with the request's other cards' in one statement, each card by its item's own walk (VAN-3123).
  const read = async (pairs: readonly string[]): Promise<Map<string, Said>> => {
    const split = pairs.map((x) => x.split('\n') as [string, string]);
    const rows = await ctx.dbRead.query<Said>(
      `select x.item_id, x.card, n.* from unnest($1::text[], $2::text[]) as x(item_id, card)
         cross join lateral (select type, data ->> 'text' as text, data ->> 'by' as by, data ->> 'to' as to, position from item_events e where e.item_id = x.item_id and e.type in ('explain-asked', 'explained') and e.data ->> 'asked' = x.card order by e.position desc limit 1) n
        where n.type <> 'explained' or not exists (select 1 from item_events r where r.item_id = x.item_id and r.type = 'reworded' and r.data ->> 'asked' = x.card and r.position > n.position)`,
      [split.map((x) => x[0]), split.map((x) => x[1])],
    );
    return new Map(rows.map((r) => [`${r.item_id}\n${r.card}`, r]));
  };
  const row = await byId('card-explained', `${item.id}\n${cardId}`, ['item_events'], read);
  if (!row) return undefined;
  if (row.type === 'explained' && row.text) return { text: row.text, by: row.by === 'agent' ? 'agent' : 'sprout' };
  if (row.to === 'sprout') {
    // Sprout's press waits in its own table until a copy that runs Sprout ends it.
    const [press] = await ctx.dbRead.query<{ outcome: string | null }>('select outcome from card_explains where item_id = $1 and card = $2 order by asked_at desc limit 1', [item.id, cardId]);
    return !press ? undefined : press.outcome === 'failed' ? { failed: true } : { writing: 'sprout' };
  }
  // Its agent is writing only while its run still holds the item; once it let go, the next press is Sprout's.
  return row.to && item.claim?.run === row.to && Date.parse(item.claim.until) > Date.now() ? { writing: 'agent' } : undefined;
}

/** A card's two ways out beside an answer (VAN-0014 point 6), and what its Explain shows so far. */
export async function waysOf(ctx: AppContext, item: Pick<ItemState, 'id' | 'key' | 'claim' | 'questions' | 'owner'>, cardId: string, steps?: { readonly userId: string; readonly teamIds: readonly string[] }): Promise<Pick<QuestionCard, 'explained' | 'ways'>> {
  // A card of steps shows what its press did to each step; any other card shows the words written on it.
  const explained = steps ? await stepsExplained(ctx, item, steps) : await explainedOf(ctx, item, cardId);
  return { ways: { explain: cardApi(item.key, 'explain'), back: cardApi(item.key, 'back'), item: item.key }, ...(explained ? { explained } : {}) };
}
