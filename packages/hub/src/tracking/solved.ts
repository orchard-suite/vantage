/**
 * Whether a resolved request is solved, asked of the one person who knows:
 * each person who asked for it. The hub asks as the request resolves, in
 * the same write, one question each, so one person's answer never stands
 * for another's. What a space asks, and how often it asks the same person,
 * is in its Playbook (VAN-3223).
 *
 * A yes is kept and moves nothing. A no is the asker's own answer back: it
 * opens the request again with their words. The hub's own answer to a
 * request still open is asked about the same way, and a yes to that one
 * resolves it. A request the desk closed because nobody wrote back is never
 * asked about: its person was asked already, and said nothing.
 */
import type { Principal } from '../auth/principal.ts';
import { clockOf } from '../day.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { waysOf } from '../service-desk/playbook/answers.ts';
import { askersOf } from './asker-shape.ts';
import { membersOf, namedBy } from './gate.ts';
import { isSolvedAsk, NOT_SOLVED, SOLVED, SOLVED_HEAD, solvedQuestion } from './hub-questions.ts';
import { classOf, kindById, rootOf, type KindDef } from './kinds.ts';
import { itemLanes } from './lanes.ts';
import { EDITED } from './note-sql.ts';
import type { Appended } from './notify-items.ts';
import { askedEvent, asks } from './questions.ts';
import type { EventData, ItemState, Question } from './state.ts';
import { append, HUB } from './store.ts';
import { ratingsText } from './rating-shape.ts';
import type { Pending } from './write.ts';

const DAY_MS = 86_400_000;

/** SQL: an ask whether it is solved is about what the desk did, and not about the hub's own answer. */
const OF_DESK = (e: string): string => `not ${e}.data ? 'helped'`;

/** Whether a write's event brings whoever asked the hub's own answer, from the help pages: as it is written, or as a person sends the draft it waited as. */
export const answersItself = (a: Pick<Appended, 'data'>): boolean => (a.data.type === 'noted' ? a.data.answer !== undefined && !a.data.draft : a.data.type === 'note-audience' && a.data.helped === true);

/** The words of the hub's own answer, as they went out. */
async function answerText(tx: Db, a: Appended): Promise<string | undefined> {
  if (a.data.type === 'noted') return a.data.text;
  if (a.data.type !== 'note-audience') return undefined;
  return (await maybe<{ text: string }>(tx, `select coalesce(${EDITED('e')}, e.data ->> 'text') as text from item_events e where e.item_id = $1 and e.position = $2`, [a.after.id, a.data.note]))?.text;
}

const isClosed = (s: Pick<ItemState, 'class'> | undefined): boolean => s?.class === 'done' || s?.class === 'parked';

/** Whether a write's event resolved its request: it moved into done, and not because nobody wrote back. */
const resolves = (a: Appended): boolean => a.data.type === 'moved' && a.after.class === 'done' && a.before?.class !== 'done' && !a.data.quiet;

/** Who among these people was asked this in the space since a moment, on any request they asked for. */
async function askedSince(tx: Db, s: Pick<ItemState, 'orgId' | 'workspaceId'>, people: readonly string[], since: Date): Promise<Set<string>> {
  const rows = await tx.query<{ id: string }>(
    `select distinct o ->> 'id' as id
       from items i join item_events e on e.item_id = i.id and e.type = 'asked' and e.at > $4 and e.data ->> 'header' = $5 and e.actor_kind = 'system' and ${OF_DESK('e')}
       cross join jsonb_array_elements(e.data -> 'to') o
      where i.org_id = $1 and i.workspace_id = $2 and (i.asker_id = any($3::text[]) or i.askers ?| $3::text[]) and o ->> 'id' = any($3::text[])`,
    [s.orgId, s.workspaceId, [...people], since, SOLVED_HEAD],
  );
  return new Set(rows.map((r) => r.id));
}

/**
 * Asks each person who asked for a request whether it solved it, and
 * answers the state after. Nobody is asked what they said by their own act,
 * and nobody twice. `told` takes each question, so its person hears of it
 * once the write is in. About the hub's own answer, everyone who asked is
 * asked, whatever the space asks once its team resolves one: only their
 * yes makes that answer count.
 */
export async function askSolved(tx: Db, def: KindDef, s: ItemState, by: string | null, told: Appended[], answer?: string): Promise<ItemState> {
  if (rootOf(def) !== 'request') return s;
  const waiting = new Set(s.questions.filter(isSolvedAsk).flatMap((q) => q.to.map((o) => o.id)));
  const people = askersOf(s).filter((u) => u !== by && !u.startsWith('app:') && !waiting.has(u));
  if (!people.length) return s;
  const { asks: what, askEvery } = (await waysOf(tx, s.orgId, [s.workspaceId])).get(s.workspaceId)!.rules;
  const helped = s.class !== 'done';
  if (what === 'nothing' && !helped) return s;
  const lately = askEvery && !helped ? await askedSince(tx, s, people, new Date(Date.now() - askEvery * DAY_MS)) : new Set<string>();
  const members = await membersOf(tx, s.orgId, def);
  let now = s;
  for (const id of people.filter((u) => !lately.has(u))) {
    const q = solvedQuestion(s.key, helped ? 'answered' : 'resolved', what === 'rating' && !helped, answer);
    const before = now;
    const data = askedEvent(null, q.text, [{ kind: 'user', id }], q.shape);
    now = await append(tx, { orgId: s.orgId, itemId: s.id, before, data, actor: HUB, key: undefined, answer: `${s.key}: asked whether it is solved`, named: (x) => namedBy(def, x, members) });
    told.push({ before, after: now, data, actor: HUB });
  }
  return now;
}

/** Asks about each request a person's own write resolved, and each the hub answered by itself, and puts each question among what the write appended. */
export async function askAfter(tx: Db, by: string | null, appended: Appended[]): Promise<void> {
  const last = new Map(appended.map((a) => [a.after.id, a] as const));
  for (const a of appended.filter((x) => resolves(x) || answersItself(x))) {
    const now = last.get(a.after.id)!.after;
    const helped = answersItself(a);
    const def = helped !== (now.class === 'done') ? (await kindById(tx, now.kindId))?.definition : undefined;
    if (def) await askSolved(tx, def, now, helped ? null : by, appended, helped ? await answerText(tx, a) : undefined);
  }
}

/** What answering whether it is solved writes beside the answer. Only the person asked says it, and words alone say neither. */
export function solvedAnswered(def: KindDef, s: ItemState, q: Question, p: Principal, picked: string | undefined, words: string | undefined): { readonly events: Pending[]; readonly line: string } {
  if (!asks(q, p)) throw forbidden(`${s.key} asks someone else whether it is solved, and only they know`);
  if (picked !== SOLVED && picked !== NOT_SOLVED) throw badRequest(`answer ${s.key} with "${SOLVED}" or "${NOT_SOLVED}"; your words go with it`);
  const move = (to: string, by: KindDef['moves'][number], note: string): Pending => ({ id: s.id, data: { type: 'moved', from: s.state, to, class: classOf(def, to)!, note, audience: 'public', ...(classOf(def, to) === 'done' ? { grade: 'attested' as const } : {}) }, move: by });
  if (picked === SOLVED) {
    if (isClosed(s)) return { events: [], line: 'it stays solved' };
    // The hub answered it, and its asker says that was it: nothing is left for the team.
    const done = def.moves.find((m) => m.from === s.state && classOf(def, m.to) === 'done' && !m.who?.every((w) => w === 'proof'));
    return done ? { events: [move(done.to, done, words ?? 'The hub answered it, and that solved it.')], line: 'it is solved' } : { events: [], line: `it stays in ${s.state}` };
  }
  if (!isClosed(s)) return { events: [], line: 'it stays with the team' };
  const back = def.moves.find((m) => m.from === s.state && m.who?.includes('asker') && !['done', 'parked'].includes(classOf(def, m.to) ?? ''));
  if (!back) throw new HttpError(409, `${s.key} is ${s.state}, which its asker cannot answer back; file a new one that links it`);
  return { events: [move(back.to, back, words ?? 'It is not solved yet.')], line: 'it is open again, and its team reads what you wrote' };
}

/** Whether an event is an answer that says nothing its team must read by itself: a yes with no words, or an answer whose move tells it. A no to the hub's own answer moves nothing, so its team reads it. */
export function plainSolved(before: Pick<ItemState, 'questions'> | undefined, data: EventData): boolean {
  const q = data.type === 'answered' ? before?.questions.find((x) => x.id === data.asked) : undefined;
  if (!q || !isSolvedAsk(q) || data.type !== 'answered') return false;
  return q.helped ? data.answer === SOLVED : data.answer === NOT_SOLVED || !data.text;
}

/** The question whether it is solved that one write asked each person, by person, for the request it resolved or the hub answered. */
export function solvedWith(appended: readonly Appended[], a: Appended): ReadonlyMap<string, string> {
  if (!resolves(a) && !answersItself(a)) return new Map();
  return new Map(appended.flatMap((x) => (x.after.id === a.after.id && x.data.type === 'asked' && asksSolved(x) ? x.data.to.map((o) => [o.id, x.data.type === 'asked' ? x.data.id : ''] as const) : [])));
}

/** Whether an event is the hub asking if a request is solved. */
export const asksSolved = (a: Pick<Appended, 'data'>): boolean => a.data.type === 'asked' && isSolvedAsk(a.data);

/** How a resolved request stands with the people who asked for it. */
export type Fate = 'yes' | 'no' | 'silent' | 'unasked';

interface Ended {
  readonly id: string;
  readonly type: string | null;
  readonly fate: Fate | 'declined';
  /** How many people were asked to rate it, and what each who did gave. */
  readonly rates: number;
  readonly stars: readonly number[] | null;
}

/** How far back the count looks. */
const COUNT_DAYS = 90;

/**
 * Each request last resolved or declined since a moment, and how it ended:
 * answered back when one who asked opened it again, solved when one said
 * yes and none said no, silent when somebody was asked and said neither. One
 * its team opened again by itself is open work, and is not counted.
 */
async function endedSince(db: Db, orgId: string, kindId: string, since: Date, declined: readonly string[]): Promise<Ended[]> {
  return db.query<Ended>(
    `select i.id, i.labels ->> 'type' as type,
            case when m.data ->> 'class' = 'parked' then 'declined'
                 when a.no then 'no' when a.yes or helped.yes then 'yes' when a.asked then 'silent' else 'unasked' end as fate,
            a.rates, a.stars
       from items i
       cross join lateral (select e.position, e.data from item_events e where e.item_id = i.id and e.type = 'moved' and e.data ->> 'quiet' is null and e.at >= $3
                              and ((e.data ->> 'class' = 'done' and not exists (select 1 from item_events w where w.item_id = i.id and w.position > e.position and w.type = 'moved' and w.data ->> 'class' = 'done'))
                                or (e.data ->> 'to' = any($4::text[]) and i.state = any($4::text[])))
                            order by e.position desc limit 1) m
       cross join lateral (select coalesce(bool_or(x.type = 'asked' and x.data ->> 'header' = $5), false) as asked,
                                  count(*) filter (where x.type = 'asked' and (x.data ->> 'rate')::boolean)::int as rates,
                                  array_agg((x.data ->> 'stars')::int) filter (where x.type = 'rated') as stars,
                                  coalesce(bool_or(x.type = 'answered' and x.data ->> 'answer' = $6), false) as yes,
                                  coalesce(bool_or((x.type = 'answered' and x.data ->> 'answer' = $7)
                                    or (x.type = 'moved' and x.data ->> 'from' = m.data ->> 'to' and x.data ->> 'class' <> 'done' and (x.actor_id = i.asker_id or i.askers ? x.actor_id))), false) as no
                             from item_events x where x.item_id = i.id and x.position > m.position and x.type in ('asked', 'answered', 'moved', 'rated')) a
       -- A yes to the hub's own answer is what resolved it, so it comes just before the move.
       cross join lateral (select exists (select 1 from item_events y join item_events q on q.item_id = y.item_id and q.type = 'asked' and q.data ->> 'id' = y.data ->> 'asked' and q.data ? 'helped'
                                           where y.item_id = i.id and y.type = 'answered' and y.data ->> 'answer' = $6 and y.position < m.position
                                             and not exists (select 1 from item_events z where z.item_id = i.id and z.type = 'moved' and z.position > y.position and z.position < m.position)) as yes) helped
      where i.org_id = $1 and i.kind_id = $2 and i.asker_id is not null and i.updated_at >= $3 and (i.class in ('done', 'parked') or a.no)`,
    [orgId, kindId, since, [...declined], SOLVED_HEAD, SOLVED, NOT_SOLVED],
  );
}

/** What the people a space asked since a moment said: how many it asked, how many said yes or no, and the ratings they gave. */
export interface Told {
  readonly asked: number;
  readonly yes: number;
  readonly no: number;
  /** How many of them were asked for a rating too. */
  readonly rates: number;
  readonly stars: readonly number[];
}

export async function toldSince(db: Db, orgId: string, spaces: readonly string[], since: Date): Promise<Told> {
  const row = await maybe<Omit<Told, 'stars'> & { readonly stars: number[] | null }>(
    db,
    `select count(*)::int as asked, count(*) filter (where a.data ->> 'answer' = $5)::int as yes, count(*) filter (where a.data ->> 'answer' = $6)::int as no,
            count(*) filter (where (q.data ->> 'rate')::boolean)::int as rates, array_agg((r.data ->> 'stars')::int) filter (where r.data is not null) as stars
       from items i join item_events q on q.item_id = i.id and q.type = 'asked' and q.at > $3 and q.data ->> 'header' = $4 and q.actor_kind = 'system' and ${OF_DESK('q')}
       left join item_events a on a.item_id = i.id and a.type = 'answered' and a.data ->> 'asked' = q.data ->> 'id'
       left join item_events r on r.item_id = i.id and r.type = 'rated' and r.data ->> 'asked' = q.data ->> 'id'
      where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.updated_at > $3`,
    [orgId, [...spaces], since, SOLVED_HEAD, SOLVED, NOT_SOLVED],
  );
  return { asked: row?.asked ?? 0, yes: row?.yes ?? 0, no: row?.no ?? 0, rates: row?.rates ?? 0, stars: row?.stars ?? [] };
}

/** How many requests of a kind the hub answered by itself since a moment, and what those who asked said of it. */
async function helpedSince(db: Db, kindId: string, since: Date): Promise<string> {
  const row = await maybe<{ readonly n: number; readonly yes: number; readonly no: number }>(
    db,
    `select count(*)::int as n, count(*) filter (where w.yes)::int as yes, count(*) filter (where w.no and not w.yes)::int as no
       from items i join item_events e on e.item_id = i.id and e.type = 'noted' and e.data ? 'answer' and e.at > $2 and (not e.data ? 'draft' or exists (select 1 from item_events o where o.item_id = e.item_id and o.type = 'note-audience' and o.data ? 'sent' and (o.data ->> 'note')::bigint = e.position))
       cross join lateral (select coalesce(bool_or(a.data ->> 'answer' = $3), false) as yes, coalesce(bool_or(a.data ->> 'answer' = $4), false) as no
                             from item_events q join item_events a on a.item_id = q.item_id and a.type = 'answered' and a.data ->> 'asked' = q.data ->> 'id'
                            where q.item_id = i.id and q.type = 'asked' and q.data ? 'helped') w
      where i.kind_id = $1 and i.updated_at > $2`,
    [kindId, since, SOLVED, NOT_SOLVED],
  );
  return row?.n ? `answered from the help pages before anyone took them up: ${row.n}; ${row.yes} solved by the word of who asked, ${row.no} not, ${row.n - row.yes - row.no} with no word yet` : '';
}

type Tally = Record<Fate | 'declined' | 'rates', number> & { stars: number[] };

/** How many of a kind's resolved requests were solved, by lane and type, beside those it declined: its `#solved` part. */
export async function solvedPart(db: Db, orgId: string, at: string, def: KindDef, kindId: string, now = Date.now()): Promise<string> {
  const parked = [...new Set(def.moves.filter((m) => m.label === 'decline').map((m) => m.to))];
  const rows = await endedSince(db, orgId, kindId, new Date(now - COUNT_DAYS * DAY_MS), parked);
  const lanes = await itemLanes(db, rows.map((r) => r.id));
  const by = new Map<string, Tally>();
  for (const r of rows) {
    const row = `${lanes.get(r.id)?.[0]?.name ?? 'no lane'}  ${r.type ?? 'no type'}`;
    const t = by.get(row) ?? by.set(row, { yes: 0, no: 0, silent: 0, unasked: 0, declined: 0, rates: 0, stars: [] }).get(row)!;
    t[r.fate]++;
    t.rates += r.rates;
    t.stars.push(...(r.stars ?? []));
  }
  const helped = await helpedSince(db, kindId, new Date(now - COUNT_DAYS * DAY_MS));
  const head = `${at} resolved requests and whether they were solved, by lane and type, for the last ${COUNT_DAYS} days (as of ${clockOf(now)}; guide#solved)`;
  if (!by.size) return `${head}: none was resolved or declined${helped ? `\n  ${helped}` : ''}`;
  const words = (t: Tally): string => `${t.yes} solved by the word of who asked, ${t.no} answered back, ${t.silent} asked and not answered${t.unasked ? `, ${t.unasked} not asked` : ''}; ${t.declined} declined${t.rates ? `; ${ratingsText(t.rates, t.stars)}` : ''}`;
  return [`${head}:`, ...[...by].sort((a, b) => a[0].localeCompare(b[0])).map(([row, t]) => `  ${row}: ${words(t)}`), ...(helped ? [`  ${helped}`] : [])].join('\n');
}
