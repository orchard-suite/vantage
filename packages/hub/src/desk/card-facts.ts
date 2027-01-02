/**
 * What the hub adds to a question's card from its own facts (VAN-0014
 * point 2): what each answer starts, and what stays stuck with no answer.
 * What led here is its asker's to say, in words the cold reader passed
 * before the card was shown. A question the hub wrote keeps the lines it
 * was written with: the hub knew why it asked.
 */
import type { AppContext } from '../context.ts';
import { dayOf, dayText } from '../day.ts';
import type { Found } from '../tracking/access.ts';
import { people } from '../tracking/read.ts';
import type { Explained, FirstWords, QuestionCard } from '../tracking/questions.ts';
import type { Choice, ItemState, Question } from '../tracking/state.ts';
import { outcomeOf } from './other-end.ts';
import { byId } from '../load/loader.ts';
import { stepsExplained } from './explain-steps.ts';
import { firstOnCard } from '../writing/first-words.ts';

/** What the hub adds to a question's card. Each choice carries what picking it starts. */
export interface CardFacts {
  /** What led here, on a question the hub wrote itself. */
  readonly before?: string;
  /** What its agent first wrote, where the hub said it again in plainer words. */
  readonly first?: readonly FirstWords[];
  readonly silent: string;
  readonly choices: readonly (Choice & { readonly then: string })[];
  /** What any answer in the reader's own words starts. */
  readonly then: string;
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

/** Who asked for this work, and when: what led to a card the hub draws itself. */
export async function askedFor(ctx: AppContext, f: Found, reader: string): Promise<string> {
  const s = f.item;
  const day = dayText(dayOf(new Date(s.createdAt)));
  const when = /^[A-Z]/.test(day) ? `on ${day}` : day;
  if (s.askerAgent) return `An agent wrote this ${s.askerId === reader ? 'for you ' : ''}${when}.`;
  const who = s.askerId ? (s.askerId === reader ? 'You' : (await people(ctx, [s.askerId])).get(s.askerId)) : undefined;
  return who ? `${who} asked for this ${when}.` : `This came in ${when}.`;
}

/** What stays stuck with no answer, in one or two sentences: what waits, and the first thing that waits behind it. */
export async function noAnswer(ctx: AppContext, f: Found, q: Partial<Pick<Question, 'step'>>, idle = 'this work waits'): Promise<string> {
  // One is named and the rest are counted, so the line stays short on a phone.
  const after = await behind(ctx, f.item.id);
  const one = after[0];
  const waits = one ? ` ${after.length === 1 ? 'One other piece of work waits' : `${after.length} other pieces of work wait`} for it${after.length === 1 ? '' : ', the first'}: ${one.title} (${one.key}).` : '';
  return `${q.step ? 'Until you do it' : 'With no answer'}, ${idle}.${waits}`;
}

/** What the hub adds to one open question, as its reader's card draws it. */
export async function cardFactsOf(ctx: AppContext, f: Found, q: Question): Promise<CardFacts> {
  const goes = (await outcomeOf(ctx, f, { type: 'answered' }, 'answer')).before;
  const choices = (q.choices ?? (q.options ?? []).map((label): Choice => ({ label, line: '' }))).map((c) => ({ ...c, then: c.then ?? goes }));
  const first = q.agent ? await firstOnCard(ctx, f.item.id, q.id) : undefined;
  return { ...(q.before ? { before: q.before } : {}), ...(first ? { first } : {}), silent: q.silent ?? (await noAnswer(ctx, f, q)), choices, then: goes };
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
