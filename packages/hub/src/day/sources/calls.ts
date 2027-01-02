/**
 * The calls to the queues a person answers or runs, in their day. The
 * estate's catalog holds each call as its phone system told it: who took
 * it, whom it rang, how long they talked, and for one nobody took, whether
 * the caller was reached since, by whom, and how. The day tells the
 * person's own calls (those they took, those that rang them, and those
 * missed on a queue they answer) and, for one who runs a queue, every call
 * to it. A missed call stays owed until someone reaches the caller, for at
 * most four days, so one from an earlier day still shows while it is owed.
 *
 * Read from the catalog as the person, so it says what they may see. A
 * person on no queue has no calls and no lane.
 */
import type { Activity, DaySource, DayWindow } from '../activity.ts';
import { numberText, type Line, type PhoneCall, type ReachedBy } from '../phone.ts';
import { dayCalls, type DayCalls } from '../calls/setting.ts';
import { every, firstName, numberAt, refsAt, some, textAt, thingsOf, type Filter, type Ref, type Thing } from '../calls/catalog.ts';
import { entityPage, readerFor, type Reader } from '../../widgets/panel/orrery.ts';
import { HttpError } from '../../http.ts';

/** How long a missed call is owed. */
export const OWED_MS = 4 * 86_400_000;
/** A number that calls again within this many hours is calling about the same thing. */
const AGAIN_MS = 48 * 3_600_000;

const FIELDS = ['started_at', 'answered_at', 'ended_at', 'talk_seconds', 'outcome', 'caller_number', 'callback', 'repeat', 'voicemail', 'returned_at', 'returned_talk_seconds'] as const;
const HOW: Readonly<Record<string, ReachedBy>> = { called_back: 'phone', emailed: 'mail', caller_returned: 'check' };

/** Which calls are the person's by their own part in them, by key. */
export interface MyPart {
  readonly took: ReadonlySet<string>;
  readonly rang: ReadonlySet<string>;
  readonly returned: ReadonlySet<string>;
}

const minutesOf = (seconds: number | undefined): number | undefined => (seconds ? Math.max(1, Math.round(seconds / 60)) : undefined);

/** A call's relations to who called: the person, and the customer as the catalog or a person says it. */
export const callerRelations = (s: DayCalls): readonly string[] => [s.customer.relation, ...(s.customer.said ? [s.customer.said] : []), ...(s.contact ? [s.contact.relation] : [])];

/** The customer who called: the one a person said, else the one the catalog worked out. */
export const customerOf = (t: Thing, s: DayCalls): Ref | undefined => refsAt(t, s.customer.said)[0] ?? refsAt(t, s.customer.relation)[0];

/** Calls as the day's activity. `calls` reaches back past the window, so a number that called before is known, and one still owed is carried in. */
export function callsOf(calls: readonly Thing[], lines: readonly Line[], part: MyPart, s: DayCalls, w: DayWindow, page: (key: string) => string | undefined): Activity[] {
  const byLine = new Map(lines.map((l) => [l.id, l]));
  const began = (t: Thing): number => Date.parse(textAt(t, 'started_at') ?? '');
  const sorted = calls.filter((t) => Number.isFinite(began(t))).sort((a, b) => began(a) - began(b));
  return sorted.flatMap((t): Activity[] => {
    const at = began(t);
    const queue = refsAt(t, 'queue')[0];
    const line = queue ? byLine.get(queue.key) : undefined;
    const number = textAt(t, 'caller_number');
    const missed = textAt(t, 'outcome') === 'unanswered';
    const took = part.took.has(t.key);
    const mine = took || part.rang.has(t.key) || (missed && !!line?.mine);
    if (at >= w.end.getTime() || (!mine && !line?.owned)) return [];
    const callback = textAt(t, 'callback');
    const back = textAt(t, 'returned_at');
    const how = callback ? HOW[callback] : undefined;
    // A missed call with no way to reach its caller is owed nothing.
    const until = missed && callback ? (back ? Date.parse(back) : how ? undefined : at + OWED_MS) : undefined;
    if (at < w.start.getTime() && !(until !== undefined && until > w.start.getTime())) return [];
    const customer = customerOf(t, s);
    const before = number ? sorted.filter((o) => o !== t && textAt(o, 'caller_number') === number && began(o) < at && at - began(o) <= AGAIN_MS).length : 0;
    const again = before ? before + 1 : textAt(t, 'repeat') === 'repeat' ? 2 : undefined;
    const by = took ? undefined : firstName(refsAt(t, 'agents')[0]);
    const talk = minutesOf(numberAt(t, 'talk_seconds'));
    const reachedBy = part.returned.has(t.key) ? 'You' : firstName(refsAt(t, 'returned_by')[0]);
    const backTalk = numberAt(t, 'returned_talk_seconds');
    const backMinutes = minutesOf(backTalk);
    const noCustomer = s.none ? t.fields[s.none] === true : false;
    const phone: PhoneCall = {
      line: queue?.key ?? '',
      lineName: line?.name ?? queue?.title ?? '',
      mine,
      owned: !!line?.owned,
      how: missed ? 'missed' : took ? 'took' : 'peer',
      ...(!missed && by ? { by } : {}),
      ...(!missed && talk ? { minutes: talk } : {}),
      ...(number ? { number } : {}),
      ...(customer?.title ? { customer: customer.title } : {}),
      ...(number && !customer && !noCustomer && s.name ? { who: true as const } : {}),
      ...(again ? { again } : {}),
      ...(missed ? { rang: refsAt(t, 'rang').length > 0, voicemail: textAt(t, 'voicemail') === 'left' } : {}),
      ...(callback === 'open' && !back ? { owed: true } : {}),
      ...(until !== undefined && !back ? { until: new Date(until).toISOString() } : {}),
      ...(missed && how ? { reached: { ...(back ? { at: new Date(back).toISOString() } : {}), how, ...(reachedBy ? { by: reachedBy } : {}), ...(backMinutes ? { minutes: backMinutes } : {}), ...(how === 'phone' && backTalk === 0 ? { unheard: true as const } : {}) } } : {}),
    };
    const href = page(t.key);
    const ended = textAt(t, 'ended_at');
    return [{ id: `call:${t.key}`, kind: 'phone', at: new Date(at).toISOString(), ...(!missed && ended ? { end: new Date(ended).toISOString() } : {}), title: customer?.title ?? (number ? numberText(number) : 'A colleague'), who: [], key: t.key, ...(href ? { href } : {}), phone }];
  });
}

/** The queues the person answers or runs, by name; none for one on no queue. */
export async function linesOf(r: Reader, s: DayCalls): Promise<Line[]> {
  const at = (relation: string): Promise<readonly Thing[]> => thingsOf(r, s.queue, { filter: { relation, target: '@me' }, fields: [], relations: [] }).then((g) => g.things);
  const [answers, runs] = await Promise.all([at('agents'), at('owner')]);
  const mine = new Set(answers.map((q) => q.key));
  const owned = new Set(runs.map((q) => q.key));
  const names = new Map([...answers, ...runs].map((q) => [q.key, q.title ?? q.key]));
  return [...names].map(([id, name]) => ({ id, name, mine: mine.has(id), owned: owned.has(id) })).sort((a, b) => a.name.localeCompare(b.name));
}

export const callsSource: DaySource = {
  name: 'calls',
  live: true,
  own: true,
  kinds: ['phone'],
  async read(ctx, p, w) {
    const s = dayCalls(ctx.config);
    const r = s ? await readerFor(ctx, p) : undefined;
    if (!s || !r) return { activity: [], gap: 'off' };
    let lines: Line[];
    try {
      lines = await linesOf(r, s);
    } catch (err) {
      // The catalog knows no such person, or shows them no calls: they are on no queue.
      if (err instanceof HttpError && err.status < 500) return { activity: [], gap: 'off' };
      throw err;
    }
    if (!lines.length) return { activity: [], gap: 'off' };
    const when: Filter[] = [
      { field: 'started_at', op: 'gte', value: new Date(w.start.getTime() - OWED_MS).toISOString() },
      { field: 'started_at', op: 'lt', value: w.end.toISOString() },
    ];
    const me = (relation: string): Filter => ({ relation, target: '@me' });
    const keys = (relation: string): Promise<ReadonlySet<string>> => thingsOf(r, s.call, { filter: every(...when, me(relation)), fields: [], relations: [] }).then((g) => new Set(g.things.map((t) => t.key)));
    const [calls, took, rang, returned] = await Promise.all([
      thingsOf(r, s.call, {
        filter: every(...when, some(...lines.map((l) => ({ relation: 'queue', target: `${s.queue}:${l.id}` })), me('agents'), me('rang'))),
        fields: [...FIELDS, ...(s.none ? [s.none] : [])],
        relations: ['queue', 'agents', 'rang', 'returned_by', s.customer.relation, ...(s.customer.said ? [s.customer.said] : [])],
      }),
      keys('agents'),
      keys('rang'),
      keys('returned_by'),
    ]);
    return { activity: callsOf(calls.things, lines, { took, rang, returned }, s, w, (key) => entityPage(r, s.call, key)), lines };
  },
};
