/**
 * What happened on a desk's tickets, as cases (VAN-5108 point 3): each time
 * the desk owed something and how it went, each ticket it solved, and what
 * the customer said of it. Every number of the desk, of one person, and of
 * its Playbook's talk counts these, so a number and the cases behind it
 * are one thing. All of it is read from the tickets' own history when it is
 * asked for, and nothing of it is kept.
 */
import type { Db } from '../../db/db.ts';
import type { WorkCalendar } from '../../time/working.ts';
import { NOT_SOLVED, SOLVED, SOLVED_HEAD } from '../../tracking/hub-questions.ts';
import type { NextStep } from '../../tracking/next-step.ts';
import type { Owner } from '../../tracking/state.ts';
import { requestTargets, type RequestTargets, type TargetName } from '../../tracking/targets.ts';
import { waysOf, type DeskWay } from '../playbook/answers.ts';
import { isHigh, spanOf } from '../rules.ts';
import { wordsOn, type TalkRow } from '../step.ts';
import type { What } from './shape.ts';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** The most tickets one look reads. */
const MOST = 4_000;

/** One time something was owed, or one thing that was solved. */
export interface Case {
  readonly what: What;
  readonly id: string;
  /** What it is about: a ticket by its id, a call as `call:<key>`, a mail as `mail:<key>`. */
  readonly of: string;
  readonly desk: string;
  readonly at: number;
  readonly good: boolean;
  /** Whose it was, by id. */
  readonly who?: string;
  /** When it was due, and how far past that it came, in the desk's working time. */
  readonly due?: number;
  readonly late?: number;
  /** When somebody said it would happen. */
  readonly said?: number;
  /** It has not happened yet. */
  readonly open?: true;
  /** How long it took, in the desk's working time, or how many it took. */
  readonly size?: number;
}

/** Where the working time of a solved ticket went. */
export interface Spent {
  readonly us: number;
  readonly customer: number;
  readonly other: number;
}

export interface RecordTicket {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly desk: string;
  readonly askerId: string;
  /** What it is about, by its `about` link. */
  readonly about?: string;
  readonly type?: string;
  /** The list of steps it follows. */
  readonly play?: string;
  readonly high: boolean;
  readonly created: number;
  readonly open: boolean;
  /** It is solved now. */
  readonly solved: boolean;
  /** Who had it, from when on. */
  readonly owners: readonly { readonly at: number; readonly id?: string }[];
  /** How often the customer wrote, and the desk, before it was solved. */
  readonly words: { readonly ours: number; readonly theirs: number };
  readonly spent?: Spent;
  /** When work it became was open. */
  readonly works: readonly { readonly at: number; readonly ended?: number }[];
}

export interface DeskRecord {
  readonly tickets: ReadonlyMap<string, RecordTicket>;
  readonly cases: readonly Case[];
  readonly ways: ReadonlyMap<string, DeskWay>;
  /** There were more tickets than one look reads, so the oldest are left out. */
  readonly cut?: true;
}

/** Who had a ticket at a moment. */
export const hadBy = (t: Pick<RecordTicket, 'owners'>, at: number): string | undefined => t.owners.filter((o) => o.at <= at).at(-1)?.id;

interface Row {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly workspace_id: string;
  readonly asker_id: string;
  readonly askers: readonly string[] | null;
  readonly type: string | null;
  readonly priority: string | null;
  readonly play: string | null;
  readonly about: string | null;
  readonly created_at: Date;
  /** When it reached the desk, when it was filed later. */
  readonly came: string | null;
  readonly open: boolean;
}

interface Event {
  readonly item_id: string;
  readonly position: string | number;
  readonly at: Date;
  readonly type: 'created' | 'assigned' | 'next' | 'moved' | 'asked' | 'answered' | 'rekinded' | 'mirrored';
  readonly actor_id: string | null;
  readonly actor_kind: string;
  readonly step: NextStep | null;
  readonly class: string | null;
  readonly quiet: boolean;
  readonly owner: Owner | null;
  readonly owns: boolean;
  readonly desk: string | null;
  readonly header: string | null;
  readonly helped: boolean;
  readonly to: readonly { readonly kind: string; readonly id: string }[] | null;
  readonly asked: string | null;
  readonly answer: string | null;
}

/** A piece of work a ticket became, while it was open. */
interface Work {
  readonly ticket: string;
  readonly at: Date;
  readonly ended: Date | null;
}

const byItem = <T extends { readonly item_id: string }>(all: readonly T[]): ReadonlyMap<string, readonly T[]> => {
  const of = new Map<string, T[]>();
  for (const x of all) {
    const had = of.get(x.item_id);
    if (had) had.push(x);
    else of.set(x.item_id, [x]);
  }
  return of;
};

interface Spoke {
  readonly position: number;
  readonly at: number;
  readonly theirs: boolean;
}

/** How one chosen step went: kept, missed, or neither, as when the customer spoke first. */
function wentOf(step: NextStep, rest: readonly Spoke[], cal: WorkCalendar, now: number): 'kept' | 'missed' | undefined {
  const by = Date.parse(step.at);
  // A customer who went quiet is asked again within a working day of the time set.
  const until = step.what === 'write' ? by : askUntil(by, cal);
  const first = rest[0];
  if (first?.theirs && first.at <= until) return undefined;
  if (first && !first.theirs && first.at <= until) return step.what === 'wait' && first.at < by ? undefined : 'kept';
  return until <= now ? 'missed' : undefined;
}
const askUntil = (by: number, cal: WorkCalendar): number => cal.after(by, cal.dayHours * HOUR_MS) ?? by + DAY_MS;

const ENDS: ReadonlySet<string | null> = new Set(['done', 'parked']);

type Hand = keyof Spent | 'closed';

/** Whose turn an event makes it; none when it changes nothing. */
function turnOf(e: Event, askerId: string): Hand | 'open' | undefined {
  if (e.type === 'next' && e.step) return e.step.what === 'wait' ? 'customer' : 'us';
  if (e.type === 'asked') return e.header !== SOLVED_HEAD && e.to?.some((o) => o.id === askerId) ? 'customer' : undefined;
  if (e.type === 'moved') return ENDS.has(e.class) ? 'closed' : 'open';
  return undefined;
}

/** Where the working time went between a ticket's start and its solve. Work it became counts as another team's while the desk itself had the next word. */
function spentOn(created: number, solved: { readonly at: number; readonly position: number }, words: readonly TalkRow[], events: readonly Event[], works: readonly Work[], askerId: string, cal: WorkCalendar): Spent {
  const turns = [
    ...words.filter((w) => w.theirs).map((w) => ({ position: Number(w.position), at: +w.at, turn: 'us' as const })),
    ...events.flatMap((e) => {
      const turn = turnOf(e, askerId);
      return turn ? [{ position: Number(e.position), at: +e.at, turn }] : [];
    }),
  ]
    .filter((t) => t.position < solved.position)
    .sort((a, b) => a.position - b.position);
  const out = { us: 0, customer: 0, other: 0 };
  let [hand, from] = ['us' as Hand, created];
  for (const t of [...turns, { at: solved.at, turn: 'closed' as const }]) {
    if (hand !== 'closed' && t.at > from) {
      const ms = cal.between(from, t.at);
      const away = hand === 'us' ? Math.min(ms, overlap(works, from, t.at, cal)) : 0;
      out[hand] += ms - away;
      out.other += away;
    }
    from = Math.max(from, t.at);
    // A move that leaves the ticket open changes no turn, unless it opens it again.
    if (t.turn !== 'open') hand = t.turn;
    else if (hand === 'closed') hand = 'us';
  }
  return out;
}

/** The working time between two moments in which some of this work was open. */
function overlap(works: readonly Work[], from: number, to: number, cal: WorkCalendar): number {
  const spans = works.map((w) => [Math.max(from, +w.at), Math.min(to, w.ended ? +w.ended : to)] as const).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  let [sum, at] = [0, from];
  for (const [a, b] of spans) {
    if (b <= at) continue;
    sum += cal.between(Math.max(a, at), b);
    at = b;
  }
  return sum;
}

interface Log {
  readonly row: Row;
  readonly events: readonly Event[];
  readonly words: readonly TalkRow[];
  readonly works: readonly Work[];
  readonly targets: RequestTargets | undefined;
}

/** One ticket as its history tells it, and its cases since a moment: pure. */
function told({ row, events, words, works, targets }: Log, way: DeskWay, from: number, now: number): { readonly ticket: RecordTicket; readonly cases: readonly Case[] } {
  const cal = way.calendar;
  const high = isHigh(row.priority);
  const created = row.came ? Date.parse(row.came) : +row.created_at;
  const owners = events.filter((e) => e.owns).map((e) => ({ at: +e.at, ...(e.owner?.kind === 'user' ? { id: e.owner.id } : {}) }));
  const ours = words.filter((w) => !w.theirs);
  const base = { of: row.id, desk: row.workspace_id };
  const out: Case[] = [];
  const put = (c: Omit<Case, 'of' | 'desk' | 'id'>, n: number | string = ''): void => void (c.at >= from && out.push({ ...c, ...base, id: `${row.id}:${n}` }));
  const who = (id: string | null | undefined): { who?: string } => (id ? { who: id } : {});
  const past = (due: number, at: number): { late?: number } => (at > due ? { late: cal.between(due, at) } : {});

  // The first word, by what its group is promised, or by the desk's own time.
  const first = ours[0];
  const promised = target(targets, 'answer');
  if (promised) {
    const at = promised.ended ?? promised.due ?? created;
    put({ what: 'first', at, good: promised.good, ...who(first?.actor_id ?? hadBy({ owners }, at)), ...(promised.due === undefined ? {} : { due: promised.due, ...(promised.good ? {} : past(promised.due, promised.ended ?? now)) }), ...(promised.ended === undefined ? { open: true as const } : { size: cal.between(created, promised.ended) }) });
  } else if (!targets?.targets.some((t) => t.what === 'answer')) {
    const due = cal.after(created, spanOf(way.rules.reply, high)) ?? created;
    if (first) put({ what: 'first', at: +first.at, good: +first.at <= due, ...who(first.actor_id), due, ...past(due, +first.at), size: cal.between(created, +first.at) });
    else if (row.open && due <= now) put({ what: 'first', at: due, good: false, ...who(hadBy({ owners }, due)), due, ...past(due, now), open: true });
  }
  put({ what: 'came', at: created, good: true });
  const solve = target(targets, 'resolve');
  if (solve) {
    const at = solve.ended ?? solve.due ?? created;
    put({ what: 'solve', at, good: solve.good, ...who(hadBy({ owners }, at)), ...(solve.due === undefined ? {} : { due: solve.due, ...(solve.good ? {} : past(solve.due, solve.ended ?? now)) }), ...(solve.ended === undefined ? { open: true as const } : {}) });
  }

  // Each time somebody said when they write, or how long they wait. The end of a ticket is a word too.
  const ends = events.filter((e) => (e.type === 'moved' && ENDS.has(e.class)) || (e.type === 'rekinded' && e.desk));
  const spoke: Spoke[] = [...words.map((w) => ({ position: Number(w.position), at: +w.at, theirs: w.theirs === true })), ...ends.map((e) => ({ position: Number(e.position), at: +e.at, theirs: false }))].sort((a, b) => a.position - b.position);
  for (const e of events) {
    if (e.type !== 'next' || !e.step) continue;
    // A reply and the step it ends with are one act, so the next word is the one after both.
    const rest = spoke.filter((w) => w.position > Number(e.position));
    const went = wentOf(e.step, rest, cal, now);
    if (!went) continue;
    const by = Date.parse(e.step.at);
    const due = e.step.what === 'write' ? by : askUntil(by, cal);
    const wrote = rest.find((w) => !w.theirs);
    put({ what: e.step.what === 'write' ? 'word' : 'chase', at: by, said: +e.at, good: went === 'kept', ...who(e.actor_id), due, ...(went === 'kept' ? {} : past(due, wrote?.at ?? now)), ...(wrote ? {} : { open: true as const }) }, Number(e.position));
  }

  // Each time it was solved, and whether that held.
  const asker = (e: Event): boolean => e.actor_id === row.asker_id || (row.askers ?? []).includes(e.actor_id ?? '') || e.actor_kind !== 'person';
  let done = false;
  let last: Event | undefined;
  for (const e of events) {
    if (e.type !== 'moved') continue;
    const now_ = e.class === 'done';
    if (now_ && !done && !e.quiet) {
      const again = events.find((x) => x.type === 'moved' && Number(x.position) > Number(e.position) && !ENDS.has(x.class));
      const back = again && asker(again) ? again : undefined;
      put({ what: 'back', at: +e.at, good: !back, ...who(hadBy({ owners }, +e.at) ?? e.actor_id), ...(back ? { size: cal.between(+e.at, +back.at) } : {}) }, Number(e.position));
      last = e;
    }
    done = now_;
  }
  let [spent, count]: [Spent | undefined, RecordTicket['words']] = [undefined, { ours: ours.length, theirs: words.length - ours.length }];
  if (last && !row.open && done) {
    const upTo = Number(last.position);
    const before = words.filter((w) => Number(w.position) <= upTo);
    count = { ours: before.filter((w) => !w.theirs).length, theirs: before.filter((w) => w.theirs).length };
    spent = spentOn(created, { at: +last.at, position: upTo }, before, events, works, row.asker_id, cal);
    const mine = who(hadBy({ owners }, +last.at) ?? last.actor_id);
    put({ what: 'messages', at: +last.at, good: true, ...mine, size: count.ours });
    put({ what: 'time', at: +last.at, good: true, ...mine, size: spent.us + spent.customer + spent.other });
  }

  // What each person who was asked said of it. What the hub answered by itself is not the desk's.
  const questions = new Map(events.filter((e) => e.type === 'asked' && e.header === SOLVED_HEAD && e.actor_kind === 'system' && !e.helped).map((e) => [e.asked, e]));
  for (const e of events) {
    const q = e.type === 'answered' ? questions.get(e.asked) : undefined;
    if (q && (e.answer === SOLVED || e.answer === NOT_SOLVED)) put({ what: 'solved', at: +e.at, good: e.answer === SOLVED, ...who(hadBy({ owners }, +q.at)) }, Number(e.position));
  }
  if (row.open) out.push({ what: 'age', id: `${row.id}:`, ...base, at: created, good: true, ...who(hadBy({ owners }, now)), size: cal.between(created, now), open: true });
  const ticket: RecordTicket = { id: row.id, key: row.key, title: row.title, desk: row.workspace_id, askerId: row.asker_id, ...(row.about ? { about: row.about } : {}), ...(row.type ? { type: row.type } : {}), ...(row.play ? { play: row.play } : {}), high, created, open: row.open, solved: !row.open && done, owners, words: count, ...(spent ? { spent } : {}), works: works.map((w) => ({ at: +w.at, ...(w.ended ? { ended: +w.ended } : {}) })) };
  return { ticket, cases: out };
}

/** How a promised time ended, when it has. */
function target(t: RequestTargets | undefined, what: TargetName): { readonly good: boolean; readonly ended?: number; readonly due?: number } | undefined {
  const x = t?.targets.find((y) => y.what === what);
  if (!x || (x.state !== 'met' && x.state !== 'missed')) return undefined;
  return { good: x.state === 'met', ...(x.ended === undefined ? {} : { ended: x.ended }), ...(x.due === undefined ? {} : { due: x.due }) };
}

/** Everything that happened on these desks since a moment. */
export async function recordOf(db: Db, orgId: string, desks: readonly string[], from: number, now = Date.now()): Promise<DeskRecord> {
  if (!desks.length) return { tickets: new Map(), cases: [], ways: new Map() };
  const [ways, rows] = await Promise.all([
    waysOf(db, orgId, desks),
    db.query<Row>(
      `select i.id, i.key, i.title, i.workspace_id, i.asker_id, i.askers, i.labels ->> 'type' as type, i.labels ->> 'priority' as priority, i.play ->> 'id' as play, i.created_at,
              (select e.data -> 'came' ->> 'at' from item_events e where e.item_id = i.id and e.type = 'created' limit 1) as came,
              i.class not in ('done', 'parked') as open, (select l.target from item_links l where l.item_id = i.id and l.rel = 'about' order by l.target limit 1) as about
         from items i join item_kinds k on k.id = i.kind_id
        where i.org_id = $1 and i.workspace_id = any($2::text[]) and k.root = 'request' and i.asker_id is not null and (i.updated_at >= $3 or i.class not in ('done', 'parked'))
        order by i.updated_at desc limit ${MOST}`,
      [orgId, [...desks], new Date(from)],
    ),
  ]);
  const ids = rows.map((r) => r.id);
  if (!ids.length) return { tickets: new Map(), cases: [], ways };
  const [targets, words, events, works] = await Promise.all([
    requestTargets(db, orgId, ids, now, ways),
    wordsOn(db, ids),
    db.query<Event>(
      `select e.item_id, e.position, e.at, e.type, e.actor_id, e.actor_kind, case when e.type = 'next' then e.data -> 'step' end as step, e.data ->> 'class' as class, e.data ? 'quiet' as quiet,
              e.data -> 'owner' as owner, e.type = 'assigned' or (e.type in ('created', 'mirrored') and e.data ? 'owner') as owns, e.data ->> 'workspaceId' as desk, e.data ->> 'header' as header, e.data ? 'helped' as helped,
              case when e.type = 'asked' then e.data -> 'to' end as to, case when e.type = 'asked' then e.data ->> 'id' else e.data ->> 'asked' end as asked, case when e.type = 'answered' then e.data ->> 'answer' end as answer
         from item_events e where e.item_id = any($1::text[]) and e.type in ('created', 'assigned', 'mirrored', 'next', 'moved', 'asked', 'answered', 'rekinded') order by e.position`,
      [ids],
    ),
    db.query<Work>(
      `select l.target as ticket, x.created_at as at, case when x.class in ('done', 'parked') then (select max(e.at) from item_events e where e.item_id = x.id and e.type = 'moved') end as ended
         from item_links l join items x on x.id = l.item_id where l.rel = 'came-from' and l.target = any($1::text[])`,
      [ids],
    ),
  ]);
  const [said, log, became] = [byItem(words), byItem(events), byItem(works.map((w) => ({ ...w, item_id: w.ticket })))];
  const tickets = new Map<string, RecordTicket>();
  const cases: Case[] = [];
  for (const row of rows) {
    const t = told({ row, events: log.get(row.id) ?? [], words: said.get(row.id) ?? [], works: became.get(row.id) ?? [], targets: targets.get(row.id) }, ways.get(row.workspace_id)!, from, now);
    tickets.set(row.id, t.ticket);
    cases.push(...t.cases);
  }
  return { tickets, cases, ways, ...(rows.length === MOST ? { cut: true as const } : {}) };
}
