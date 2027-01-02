/**
 * The hours and the holidays a desk's phone queues keep (VAN-3224), read
 * from the estate's catalog as the person who looks. They fill in the
 * Playbook's answer to when the desk is open; the desk works by them once
 * its manager decides so. A day is closed when every queue of the desk that
 * names holidays names it.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { dayOf } from '../../day.ts';
import { textsAt, thingsOf } from '../../day/calls/catalog.ts';
import { dayCalls } from '../../day/calls/setting.ts';
import { expectedOn, timeSetting, WEEKDAYS, type TimeSetting, type Weekday } from '../../time/settings.ts';
import type { WorkCalendar } from '../../time/working.ts';
import { asThey, readerFor } from '../../widgets/panel/orrery.ts';
import { workspaceById } from '../../workspace-by-id.ts';
import { phonesOf } from '../calls.ts';
import { answersIn } from './answers.ts';
import { daysOf, questionOf, WEEKS, type Answer, type Week } from './questions.ts';
import { clockText, dateText, listed } from './words.ts';

const DAY_MS = 86_400_000;
/** The most closed days one answer holds. */
const MOST = 30;
/** How long before a holiday its manager hears that the Playbook lacks it. */
const AHEAD_DAYS = 60;

const LINE = /^(sun|mon|tue|wed|thu|fri|sat) ([0-2]\d:[0-5]\d)-([0-2]\d:[0-5]\d)$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What one queue says: `mon 08:00-17:00` for each stretch it is open, and each day it is closed. */
export interface QueueHours {
  readonly hours: readonly string[];
  readonly holidays: readonly string[];
}

export interface PhoneHours {
  /** From the first queue that opens to the last that closes; none where no queue says. */
  readonly open?: { readonly opens: string; readonly closes: string; readonly week: Week; /** Each day they work runs from the one to the other. */ readonly even: boolean };
  /** The days to come they are closed, in order. */
  readonly closed: readonly string[];
}

const weekOf = (days: ReadonlySet<Weekday>): Week => (days.has('sun') ? 'every' : days.has('sat') ? 'mon-sat' : 'mon-fri');
const SIZE: Readonly<Record<Week, number>> = { 'mon-fri': 5, 'mon-sat': 6, every: 7 };

/** The hours these queues keep between them, and the days all of them are closed: pure. */
export function phoneHours(queues: readonly QueueHours[], today: string): PhoneHours | undefined {
  const days = new Map<Weekday, { opens: string; closes: string }>();
  for (const line of queues.flatMap((q) => q.hours)) {
    const m = LINE.exec(line.trim().toLowerCase());
    if (!m || m[2]! >= m[3]!) continue;
    const [day, opens, closes] = [m[1] as Weekday, m[2]!, m[3]!];
    const had = days.get(day);
    days.set(day, { opens: had && had.opens < opens ? had.opens : opens, closes: had && had.closes > closes ? had.closes : closes });
  }
  const named = queues.filter((q) => q.holidays.length);
  const closed = [...new Set(named.flatMap((q) => q.holidays))].filter((d) => DAY.test(d) && d >= today && named.every((q) => q.holidays.includes(d))).sort().slice(0, MOST);
  const spans = [...days.values()];
  if (!spans.length) return closed.length ? { closed } : undefined;
  const opens = spans.map((s) => s.opens).sort()[0]!;
  const closes = spans.map((s) => s.closes).sort().at(-1)!;
  const week = weekOf(new Set(days.keys()));
  return { open: { opens, closes, week, even: days.size === SIZE[week] && spans.every((s) => s.opens === opens && s.closes === closes) }, closed };
}

/** The hours a desk's phones keep, in words. */
const openText = (o: NonNullable<PhoneHours['open']>): string => `${clockText(o.opens)} to ${clockText(o.closes)}, ${WEEKS[o.week]}`;

/** The nearest time a question offers: the latest one at or before an opening, the earliest at or after a closing. */
function offered(id: 'opens' | 'closes', time: string): string {
  const all = questionOf('hours')!.details.find((d) => d.id === id)!.options.map((o) => o.value);
  return (id === 'opens' ? all.filter((v) => v <= time).at(-1) ?? all[0] : all.find((v) => v >= time) ?? all.at(-1))!;
}

/** The organization's own working day says the same. */
const isOrg = (org: TimeSetting, o: NonNullable<PhoneHours['open']>): boolean => {
  // A week in which each weekday falls once.
  const works = WEEKDAYS.filter((_, i) => expectedOn(org, new Date(Date.UTC(2027, 0, 3 + i)).toISOString().slice(0, 10)) > 0);
  return o.even && org.workday.from === o.opens && org.workday.to === o.closes && works.length === SIZE[o.week] && weekOf(new Set(works)) === o.week;
};

export interface Filled {
  /** The answer with what the phones say filled in. */
  readonly answer: Answer;
  /** What they say, and what was filled in, in whole sentences. */
  readonly says: string;
}

/** The answer to when a desk is open, with what its phones say filled in: all of it while nobody decided, and after that the holidays the answer lacks. None when it adds nothing: pure. */
export function filledIn(phones: PhoneHours, answer: Answer, decided: boolean, org: TimeSetting, lacks: readonly string[]): Filled | undefined {
  const closed = [...new Set([...daysOf(answer.with['closed']), ...lacks])].sort().slice(-MOST).join(',');
  const days = listed(lacks.map(dateText));
  if (decided) return lacks.length ? { answer: { ...answer, with: { ...answer.with, closed } }, says: `Your phones are closed on ${days}, and this answer did not say so. ${lacks.length === 1 ? 'That day is' : 'Those days are'} filled in below.` } : undefined;
  const o = phones.open;
  if (!o && !lacks.length) return undefined;
  const own = o !== undefined && !isOrg(org, o);
  const hours = o ? `Your phones are open ${openText(o)}${o.even ? '' : ', though not for all of each day'}.` : '';
  return {
    answer: own ? { pick: ['own'], with: { opens: offered('opens', o.opens), closes: offered('closes', o.closes), week: o.week, closed } } : { ...answer, with: { ...answer.with, closed } },
    says: [hours, lacks.length ? `${o ? 'They' : 'Your phones'} are closed on ${days}.` : '', 'That is filled in below.'].filter(Boolean).join(' '),
  };
}

/** The days the phones are closed and the desk is open, by the calendar it works by. */
export const lacking = (phones: PhoneHours, calendar: Pick<WorkCalendar, 'works'>): readonly string[] => phones.closed.filter((d) => calendar.works(d));

/** What the phone queues a desk names say of their hours; none where its reader sees no queue that does. */
export async function phoneHoursOf(ctx: AppContext, p: Principal, workspaceId: string, now = Date.now()): Promise<PhoneHours | undefined> {
  const s = dayCalls(ctx.config);
  const keys = s ? phonesOf((await workspaceById(ctx.dbRead, workspaceId))?.settings) : [];
  const r = keys.length ? await readerFor(ctx, p) : undefined;
  if (!s || !r) return undefined;
  const got = await asThey(() => thingsOf(r, s.queue, { fields: ['hours', 'holidays'], relations: [] }), { things: [], total: 0 });
  return phoneHours(got.things.filter((q) => keys.includes(q.key)).map((q) => ({ hours: textsAt(q, 'hours'), holidays: textsAt(q, 'holidays').map((d) => d.slice(0, 10)) })), dayOf(now));
}

/** What the phones fill in of the answer to when a desk is open, as it stands. */
export async function filledFor(ctx: AppContext, p: Principal, workspaceId: string, stand: { readonly answer: Answer; readonly decided: boolean }): Promise<Filled | undefined> {
  const [phones, { calendar }, org] = await Promise.all([phoneHoursOf(ctx, p, workspaceId), answersIn(ctx.dbRead, p.orgId, workspaceId), timeSetting(ctx.dbRead, p.orgId)]);
  return phones && filledIn(phones, stand.answer, stand.decided, org, lacking(phones, calendar));
}

/** Where a desk's hours are not its phones' hours, as whoever runs it is told: while nobody answered, the hours the phones keep, and always a holiday that comes soon and the desk does not keep. */
export async function phonesDiffer(ctx: AppContext, p: Principal, workspaceId: string, now: number): Promise<{ readonly title: string; readonly line: string; readonly act: string } | undefined> {
  const phones = await phoneHoursOf(ctx, p, workspaceId, now);
  if (!phones) return undefined;
  const [{ answers, calendar }, org] = await Promise.all([answersIn(ctx.dbRead, p.orgId, workspaceId), timeSetting(ctx.dbRead, p.orgId)]);
  if (phones.open && !answers.has('hours') && !isOrg(org, phones.open)) return { title: `The phones are open ${openText(phones.open)}`, line: 'The Playbook has other hours', act: 'Set our hours' };
  const days = lacking(phones, calendar).filter((d) => d <= dayOf(now + AHEAD_DAYS * DAY_MS));
  return days.length ? { title: `The phones are closed on ${listed(days.map(dateText))}`, line: 'The Playbook says that we work', act: `Add the ${days.length === 1 ? 'day' : 'days'}` } : undefined;
}
