/**
 * What a desk's own tickets say beside a question of its Playbook
 * (VAN-3223): how things stand now, and what an answer would change on the
 * desk today. Both are worked out when they are asked for, by the same
 * rules the queue works by, so what a manager reads here is what the desk
 * will see.
 */
import type { Db } from '../../db/db.ts';
import { dayStartOf, dayOf } from '../../day.ts';
import { HOUR_MS } from '../../time/working.ts';
import { ownerKey, ownerLabels } from '../../tracking/owner.ts';
import { namesFor } from '../../web/people.ts';
import { byOwed, type DeskRow } from '../rows.ts';
import { ratingsText } from '../../tracking/rating-shape.ts';
import { toldSince } from '../../tracking/solved.ts';
import { openTickets, type Ticket } from '../tickets.ts';
import { tried, type DeskWay } from './answers.ts';
import type { Answer } from './questions.ts';
import { listed } from './words.ts';

const DAY_MS = 86_400_000;
const MONTH = 30;
/** How long a customer waits before a manager should look. */
const LONG_DAYS = 14;

/** How one thing stands on the desk: a number, and what it counts. */
export interface Fact {
  readonly big: string;
  readonly line: string;
  /** The same, as a whole sentence. */
  readonly says: string;
}

const COUNT = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'] as const;
/** A number that starts a sentence. */
const word = (n: number): string => COUNT[n] ?? String(n);
const tickets = (n: number): string => `${n} ticket${n === 1 ? '' : 's'}`;
const has = (n: number, one: string, many: string): string => (n === 1 ? one : many);

const share = (n: number, of: number, line: string, says: string): Fact => ({ big: `${n} of ${of}`, line, says });
const count = (n: number, line: string, says: string): Fact => ({ big: String(n), line, says });

interface Past {
  /** When each request of the last month came in. */
  readonly came: readonly number[];
  /** How long each one that closed in the last month took, as working time. */
  readonly took: readonly number[];
}

async function pastOf(db: Db, orgId: string, spaceId: string, way: DeskWay, now: number): Promise<Past> {
  const rows = await db.query<{ created_at: Date; closed: Date | null }>(
    `select i.created_at, case when i.class = 'done' then i.state_since end as closed from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and i.workspace_id = $2 and k.root = 'request' and (i.created_at > $3 or i.class = 'done' and i.state_since > $3)`,
    [orgId, spaceId, new Date(now - MONTH * DAY_MS)],
  );
  const from = now - MONTH * DAY_MS;
  return { came: rows.map((r) => +r.created_at).filter((t) => t > from), took: rows.flatMap((r) => (r.closed && +r.closed > from ? [way.calendar.between(+r.created_at, +r.closed)] : [])).sort((a, b) => a - b) };
}

/** Whether a desk is open at a moment: some of it is working time. */
const open = (way: DeskWay, at: number): boolean => way.calendar.between(at, at + 60_000) > 0;

/** How long ago, in days a person counts. */
const daysAgo = (at: number, now: number): number => Math.floor((now - at) / DAY_MS);

/** Where a High ticket stands in the order a desk works in. */
function firstHigh(all: readonly Ticket[], now: number): number {
  const rows = all.filter((t) => t.step.what !== 'wait').map((t): DeskRow & { readonly high: boolean } => ({ id: t.id, kind: 'ticket', title: t.title, since: new Date(t.created).toISOString(), owed: t.owed, high: t.high, ...(t.way.rules.highFirst && t.high ? { ahead: true as const } : {}) }));
  return rows.sort(byOwed(now)).findIndex((r) => r.high) + 1;
}

/** How a desk stands on what a question settles; none where its tickets say nothing of it. */
export async function factOf(db: Db, orgId: string, place: { readonly id: string; readonly people: number }, question: string, all: readonly Ticket[], way: DeskWay, now: number): Promise<Fact | undefined> {
  const n = all.length;
  const waits = all.filter((t) => t.step.what === 'wait' || t.step.what === 'chase');
  const past = (): Promise<Past> => pastOf(db, orgId, place.id, way, now);
  switch (question) {
    case 'who-asks': {
      const people = (await db.query<{ n: number }>("select count(distinct i.asker_id)::int as n from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.workspace_id = $2 and k.root = 'request' and i.created_at > $3", [orgId, place.id, new Date(now - MONTH * DAY_MS)]))[0]!.n;
      return people ? count(people, `${has(people, 'person', 'people')} asked this desk in the last ${MONTH} days.`, `${people} ${has(people, 'person', 'people')} asked this desk for help in the last ${MONTH} days.`) : undefined;
    }
    case 'hours': {
      const { came } = await past();
      const shut = came.filter((t) => !open(way, t)).length;
      return came.length ? share(shut, came.length, `tickets came in while the desk was closed, in the last ${MONTH} days.`, `${tickets(came.length)} came in over the last ${MONTH} days. ${word(shut)} came while the desk was closed.`) : undefined;
    }
    case 'high': {
      const high = all.filter((t) => t.high).length;
      return n ? share(high, n, `open tickets ${has(high, 'is', 'are')} High now.`, `${tickets(n)} ${has(n, 'is', 'are')} open. ${word(high)} ${has(high, 'is', 'are')} High.`) : undefined;
    }
    case 'order': {
      const at = firstHigh(all, now);
      return at ? count(at, `is the place of the first High ticket in the queue now.`, `The first High ticket stands at number ${at} in the queue now.`) : undefined;
    }
    case 'answer': {
      const none = all.filter((t) => t.step.what === 'first');
      const oldest = daysAgo(Math.min(...none.map((t) => t.created)), now);
      return n ? share(none.length, n, `open tickets have no answer yet.${none.length && oldest ? ` The oldest came ${oldest} day${oldest === 1 ? '' : 's'} ago.` : ''}`, `${tickets(n)} ${has(n, 'is', 'are')} open. ${word(none.length)} ${has(none.length, 'has', 'have')} no answer yet.`) : undefined;
    }
    case 'solve': {
      const { took } = await past();
      const mid = took[Math.floor((took.length - 1) / 2)];
      if (mid === undefined) return undefined;
      const hours = mid / HOUR_MS;
      const long = hours < way.calendar.dayHours ? `${Math.max(1, Math.round(hours))} h` : `${Math.round(hours / way.calendar.dayHours)} d`;
      return { big: long, line: `of working time is what half of the ${took.length} tickets solved in the last ${MONTH} days took, or less.`, says: `Half of the ${took.length} tickets solved in the last ${MONTH} days took ${long} of working time or less.` };
    }
    case 'take': {
      const none = all.filter((t) => !t.owner).length;
      return n ? share(none, n, `open tickets ${has(none, 'has', 'have')} nobody's name on ${has(none, 'it', 'them')}.`, `${tickets(n)} ${has(n, 'is', 'are')} open. ${word(none)} ${has(none, 'has', 'have')} nobody's name on ${has(none, 'it', 'them')}.`) : undefined;
    }
    case 'chase': {
      const long = waits.filter((t) => t.talk?.ours && daysAgo(t.talk.ours.at, now) > LONG_DAYS).length;
      return waits.length ? share(long, waits.length, 'tickets that wait on a customer have waited more than two weeks.', `${tickets(waits.length)} ${has(waits.length, 'waits', 'wait')} on a customer today. ${word(long)} ${has(long, 'has', 'have')} waited more than two weeks.`) : undefined;
    }
    case 'hears': {
      const ours = all.filter((t) => t.step.what === 'write');
      const quiet = ours.filter((t) => t.talk?.ours && way.calendar.between(t.talk.ours.at, now) > way.calendar.dayHours * HOUR_MS).length;
      return ours.length ? share(quiet, ours.length, 'tickets you work on have not heard from you in the last working day.', `You work on ${tickets(ours.length)} now. ${word(quiet)} ${has(quiet, 'has', 'have')} not heard from you in the last working day.`) : undefined;
    }
    case 'clock':
      return n ? share(waits.length, n, `open tickets ${has(waits.length, 'is', 'are')} with the customer now.`, `${tickets(n)} ${has(n, 'is', 'are')} open. ${word(waits.length)} ${has(waits.length, 'is', 'are')} with the customer.`) : undefined;
    case 'cover': {
      const people = new Set(all.flatMap((t) => (t.owner?.kind === 'user' ? [t.owner.id] : []))).size;
      const held = all.filter((t) => t.owner).length;
      return people ? count(held, `open tickets have a name on them, of ${people} ${has(people, 'person', 'people')}.`, `${people} ${has(people, 'person has', 'people have')} ${tickets(held)} between them.`) : undefined;
    }
    case 'help':
      return place.people ? count(place.people, `${has(place.people, 'person works', 'people work')} this desk.`, `${place.people} ${has(place.people, 'person works', 'people work')} this desk.`) : undefined;
    case 'late': {
      const late = all.filter((t) => t.owed.late !== undefined && t.owed.what !== 'chase').length;
      return n ? share(late, n, `open tickets ${has(late, 'is', 'are')} past the time you said.`, `${tickets(n)} ${has(n, 'is', 'are')} open. ${word(late)} ${has(late, 'is', 'are')} past the time you said.`) : undefined;
    }
    case 'asked': {
      const t = await toldSince(db, orgId, [place.id], new Date(now - MONTH * DAY_MS));
      if (!t.asked) return factOf(db, orgId, place, 'read', all, way, now);
      const rated = t.rates ? ` ${ratingsText(t.rates, t.stars)}.` : '';
      return share(t.yes, t.asked, `${has(t.asked, 'person', 'people')} asked in the last ${MONTH} days said yes.${rated}`, `In the last ${MONTH} days you asked ${t.asked} ${has(t.asked, 'person', 'people')} if it was solved. ${t.yes} said yes, and ${t.no} said no.${rated}`);
    }
    case 'read': {
      const { took } = await past();
      return took.length ? count(took.length, `ticket${took.length === 1 ? ' was' : 's were'} solved in the last ${MONTH} days.`, `${tickets(took.length)} ${has(took.length, 'was', 'were')} solved in the last ${MONTH} days.`) : undefined;
    }
    default:
      return undefined;
  }
}

/** What a row that comes up today is, by the question that brings it. */
const TODAY: Readonly<Record<string, string>> = { chase: 'a follow up', hears: 'a word from you', answer: 'a first answer' };

/** Who has these tickets, the most first: Kim has 5, Sam 4. */
async function whose(db: Db, orgId: string, all: readonly Ticket[]): Promise<string> {
  const [names, called] = await Promise.all([ownerLabels(db, all.map((t) => t.owner)), namesFor(db, orgId)]);
  const by = new Map<string, number>();
  for (const t of all) {
    const who = t.owner ? called(names.get(ownerKey(t.owner)) ?? 'Someone').split(' ')[0]! : 'Nobody';
    by.set(who, (by.get(who) ?? 0) + 1);
  }
  const rows = [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return `${listed(rows.map(([who, n], i) => (i ? `${who} ${n}` : `${who} has ${n}`)))}.`;
}

/** What an answer would change on the desk today, in a sentence or two. */
export async function changesOf(db: Db, orgId: string, spaceId: string, question: string, answer: Answer, now = Date.now()): Promise<string> {
  const trial = await tried(db, orgId, spaceId, question, answer);
  const [before, after] = await Promise.all([openTickets(db, orgId, [spaceId], now), openTickets(db, orgId, [spaceId], now, { trial })]);
  const was = new Map(before.map((t) => [t.id, t]));
  const moved = after.filter((t) => was.has(t.id));
  const closes = (t: Ticket): boolean => t.step.what === 'chase' && t.step.then === 'close';
  const tonight = +dayStartOf(dayOf(now + DAY_MS));
  // A wait that runs out today is a follow up to send today.
  const today = (t: Ticket): boolean => Date.parse(t.owed.at) < tonight && (t.step.what !== 'wait' || question === 'chase');
  const late = (t: Ticket): boolean => t.owed.late !== undefined && t.owed.what !== 'chase';
  const closing = moved.filter((t) => closes(t) && !closes(was.get(t.id)!));
  const due = TODAY[question] ? moved.filter((t) => !closes(t) && today(t) && !today(was.get(t.id)!)) : [];
  const nowLate = moved.filter((t) => late(t) && !late(was.get(t.id)!)).length;
  const saved = moved.filter((t) => !late(t) && late(was.get(t.id)!)).length;
  const out: string[] = [];
  if (closing.length) out.push(`${tickets(closing.length)} ${has(closing.length, 'closes', 'close')} in the next few minutes, since nobody answered.`);
  if (due.length) out.push(`${tickets(due.length)} ${has(due.length, 'gets', 'get')} ${TODAY[question]} to send today. ${await whose(db, orgId, due)}`);
  if (nowLate) out.push(`${tickets(nowLate)} ${has(nowLate, 'turns', 'turn')} late.`);
  if (saved) out.push(`${tickets(saved)} ${has(saved, 'is', 'are')} no longer late.`);
  if (question === 'order') {
    const [x, y] = [firstHigh(before, now), firstHigh(after, now)];
    if (y && x !== y) out.push(`The first High ticket moves from number ${x} to number ${y} in the queue.`);
  }
  if (question === 'take') {
    const none = after.filter((t) => !t.owner).length;
    if (none && trial.way.rules.given) out.push(`${tickets(none)} with nobody's name ${has(none, 'waits', 'wait')} for you to give ${has(none, 'it', 'them')} out.`);
  }
  if (question === 'who-asks') out.push(answer.pick[0] === 'everyone' ? 'Everyone who signs in may open a ticket at once.' : 'People you did not name can no longer open a ticket. The tickets that are open stay open.');
  if (out.length) return out.join(' ');
  return DOES.has(question) ? 'Nothing that is open today moves. It holds from now on.' : `The team reads it in the Playbook.`;
}

/** The questions whose answer the desk itself works by; the team alone keeps to the others. */
const DOES: ReadonlySet<string> = new Set(['who-asks', 'hours', 'call-back', 'order', 'answer', 'solve', 'take', 'chase', 'hears', 'clock', 'help', 'late', 'asked']);
