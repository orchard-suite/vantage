/**
 * What the estate's catalog says of a desk's team (VAN-5108, VAN-3224):
 * the calls each person took today and the one they are on, whether they
 * are free, and when calls come in and nobody answers. Read as the person
 * who looks, and kept nowhere. A call that came while the desk was closed
 * is counted apart and never against anyone.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf, instantOf } from '../day.ts';
import { dayCalls } from '../day/calls/setting.ts';
import { every, refsAt, some, textAt, thingsOf, type Thing } from '../day/calls/catalog.ts';
import { callerRelations, customerOf } from '../day/sources/calls.ts';
import { asThey, entityPage, readerFor, type Reader } from '../widgets/panel/orrery.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { awayOn } from './away.ts';
import { CALL_FIELDS, callRow, phonesOf, withGiven } from './calls.ts';
import { callsGiven } from './give.ts';
import { wroteTo } from './customers/known.ts';
import { mailRows } from './mail.ts';
import { wayOf, waysOf } from './playbook/answers.ts';
import { phonesDiffer } from './playbook/phone-hours.ts';
import { whoIs } from './numbers/catalog.ts';
import { deskPresence } from './presence-setting.ts';
import { staffOf, type MyDesk, type Staff } from './roster.ts';
import { byOwed, whenSaid, type DeskRow } from './rows.ts';
import { coverNeed, dayStart, HERE_MINUTES } from './team.ts';
import { ticketsOf } from './queue.ts';
import { ownerLabels } from '../tracking/owner.ts';
import { namesFor } from '../web/people.ts';
import { capital, countWord, hourText, STATUSES, type CallHour, type CallHours, type LivePerson, type Need, type OnPhones, type Status, type TeamLive } from './team-shape.ts';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** How many working days the calls by hour count. */
const DAYS = 5;
/** How far back those days are looked for. */
const LOOK_BACK = 21;
/** A call that began longer ago than this and has no end lost it, so nobody is on it. */
export const LONGEST_CALL_MS = 4 * HOUR_MS;
/** A status the catalog has not read for this long says nothing of now. */
const STATUS_MS = 15 * 60_000;
/** Fewer missed calls than this say nothing about an hour. */
const ENOUGH = 3;

type Worked = { between(from: number, to: number): number };

/** The latest working days up to now, as the first instant of each, the newest first: pure. */
export function workingDays(calendar: Worked, now: number, n = DAYS): number[] {
  const out: number[] = [];
  const today = Date.parse(`${dayOf(now)}T00:00:00Z`);
  for (let i = 0; i < LOOK_BACK && out.length < n; i++) {
    const [from, to] = [+instantOf(today - i * DAY_MS), +instantOf(today - (i - 1) * DAY_MS)];
    if (calendar.between(from, Math.min(to, now)) > 0) out.push(from);
  }
  return out;
}

const began = (t: Thing): number => Date.parse(textAt(t, 'started_at') ?? '');
const unanswered = (t: Thing): boolean => textAt(t, 'outcome') === 'unanswered';
const hourAt = (at: number): number => Math.floor((at - +instantOf(Date.parse(`${dayOf(at)}T00:00:00Z`))) / HOUR_MS);

/** When calls come in over a desk's latest working days, and what became of them: pure. */
export function callHours(calls: readonly Thing[], calendar: Worked, now: number): CallHours {
  const days = new Set(workingDays(calendar, now).map((d) => dayOf(d)));
  const counted = calls.filter((t) => Number.isFinite(began(t)) && days.has(dayOf(began(t))) && textAt(t, 'outcome') !== undefined);
  const during = counted.filter((t) => calendar.between(began(t), began(t) + 1) > 0);
  const some_ = [...days][0];
  const start = some_ ? +instantOf(Date.parse(`${some_}T00:00:00Z`)) : 0;
  const worked = some_ ? Array.from({ length: 24 }, (_, h) => h).filter((h) => calendar.between(start + h * HOUR_MS, start + (h + 1) * HOUR_MS) > 0) : [];
  const hours = [...new Set([...worked, ...during.map((t) => hourAt(began(t)))])].sort((a, b) => a - b).map((hour): CallHour => {
    const here = during.filter((t) => hourAt(began(t)) === hour);
    const lost = here.filter(unanswered);
    const nobody = lost.filter((t) => !refsAt(t, 'rang').length).length;
    return { hour, answered: here.length - lost.length, missed: lost.length - nobody, nobody };
  });
  const lost = (h: CallHour | undefined): number => (h ? h.missed + h.nobody : 0);
  const all = hours.reduce((n, h) => n + lost(h), 0);
  const closed = counted.length - during.length;
  const also = closed ? ` ${capital(countWord(closed))} more came while the desk was closed.` : '';
  const pairs = hours.slice(0, -1).map((h, i) => ({ from: h.hour, n: lost(h) + lost(hours[i + 1]) }));
  const worst = pairs.sort((a, b) => b.n - a.n)[0];
  const base = { hours, days: days.size };
  if (!during.length) return { ...base, lead: 'No call came in.', rest: also };
  if (!all) return { ...base, lead: 'Every call was answered.', rest: also };
  const missed = (n: number): string => `missed ${n === 1 ? 'call' : 'calls'}`;
  if (!worst || all < ENOUGH || worst.n * 2 < all) return { ...base, lead: `${capital(countWord(all))} of ${countWord(during.length)} calls ${all === 1 ? 'was' : 'were'} missed.`, rest: also };
  const on = new Set(during.filter((t) => !unanswered(t) && hourAt(began(t)) >= worst.from && hourAt(began(t)) < worst.from + 2).flatMap((t) => refsAt(t, 'agents').map((a) => a.key))).size;
  return { ...base, lead: `${worst.n === all ? `All ${countWord(all)}` : `${capital(countWord(worst.n))} of the ${countWord(all)}`} ${missed(all)} came from ${hourText(worst.from)} to ${hourText(worst.from + 2)},`, rest: ` when ${on ? `${countWord(on)} ${on === 1 ? 'person' : 'people'}` : 'nobody'} took calls.${also}` };
}

/** What the catalog says of each of these people's status; nothing where it keeps none. */
async function statuses(ctx: AppContext, r: Reader, staff: readonly Staff[], now: number): Promise<Map<string, Pick<LivePerson, 'is' | 'since' | 'back'>>> {
  const s = deskPresence(ctx.config);
  const addresses = staff.flatMap((w) => w.addresses);
  if (!s || !addresses.length) return new Map();
  const got = await asThey(() => thingsOf(r, s.presence, { filter: some(...addresses.map((a) => ({ field: 'address', op: 'eq', value: a }))), fields: ['address', 'status', 'since', 'back', 'read_at'], relations: [] }), { things: [], total: 0 });
  const who = whoIs(staff);
  return new Map(
    got.things.flatMap((t) => {
      const [id, is, since, back, read] = [who(textAt(t, 'address')), textAt(t, 'status') as Status | undefined, textAt(t, 'since'), textAt(t, 'back'), Date.parse(textAt(t, 'read_at') ?? '')];
      if (!id || !is || !STATUSES.includes(is) || !(now - read < STATUS_MS)) return [];
      return [[id, { is, ...(since ? { since } : {}), ...(back ? { back: back.slice(0, 10) } : {}) }] as const];
    }),
  );
}

const keysOf = async (ctx: AppContext, desks: readonly MyDesk[]): Promise<string[]> => [...new Set((await Promise.all(desks.map(async (d) => phonesOf((await workspaceById(ctx.dbRead, d.id))?.settings)))).flat())];

/** The people who answer the phones of these desks and are there, by name, the reader last; nothing while the desks are closed, or where none names a phone queue the catalog shows its reader. */
export async function onThePhones(ctx: AppContext, p: Principal, all: readonly MyDesk[], now = Date.now()): Promise<readonly OnPhones[] | undefined> {
  const s = dayCalls(ctx.config);
  const ways = s ? await waysOf(ctx.dbRead, p.orgId, all.map((d) => d.id)) : undefined;
  const desks = all.filter((d) => ways && ways.get(d.id)!.calendar.between(now, now + 1) > 0);
  const keys = s ? await keysOf(ctx, desks) : [];
  const r = s && keys.length ? await readerFor(ctx, p) : undefined;
  if (!s || !r) return undefined;
  const ids = desks.map((d) => d.id);
  const [staff, away, queues] = await Promise.all([staffOf(ctx.dbRead, ids), awayOn(ctx.dbRead, ids, dayOf(now)), asThey(() => thingsOf(r, s.queue, { fields: [], relations: ['agents'] }), { things: [], total: 0 })]);
  const who = whoIs(staff);
  const answers = new Set(queues.things.filter((q) => keys.includes(q.key)).flatMap((q) => refsAt(q, 'agents').flatMap((a) => who(a) ?? [])));
  const named = staff.filter((w) => answers.has(w.id));
  const [live, seen] = await Promise.all([statuses(ctx, r, named, now), ctx.dbRead.query<{ id: string }>("select user_id as id from desk_seen where user_id = any($1::text[]) and at > now() - make_interval(mins => $2)", [named.map((w) => w.id), HERE_MINUTES])]);
  const here = new Set(seen.map((x) => x.id));
  const on = named.filter((w) => {
    const is = live.get(w.id)?.is;
    return !away.some((a) => a.userId === w.id) && (is ? is !== 'off' && is !== 'away' : here.has(w.id));
  });
  const labels = await ownerLabels(ctx.dbRead, on.map((w) => ({ kind: 'user' as const, id: w.id })));
  return on.map((w) => ({ who: labels.get(`user:${w.id}`) ?? 'Someone', ...(w.id === p.userId ? { me: true as const } : {}) })).sort((a, b) => Number(a.me ?? false) - Number(b.me ?? false) || a.who.localeCompare(b.who));
}

/** What of the calls needs the manager: callers who wait longer than the desk said, and an hour that is not covered. */
function callNeeds(rows: readonly DeskRow[], hours: CallHours | undefined, queue: string | undefined, now: number): Need[] {
  const late = rows.filter((r) => r.kind === 'call' && r.owed?.late !== undefined);
  const gaps = (hours?.hours ?? []).filter((h) => h.nobody >= 2).sort((a, b) => b.nobody - a.nobody);
  const gap = gaps[0];
  return [
    ...(late[0] ? [{ id: 'callers', title: `${capital(countWord(late.length))} ${late.length === 1 ? 'caller has' : 'callers have'} waited past our time`, line: `The first called ${whenSaid(Date.parse(late[0].since), now)}`, act: { label: 'See them', rows: late.map((r) => r.id) } } satisfies Need] : []),
    ...(gap && queue ? [{ id: 'gap', title: `Calls rang nobody from ${hourText(gap.hour)} to ${hourText(gap.hour + 1)}`, line: `${capital(countWord(gap.nobody))} in the last ${countWord(hours!.days)} working days`, act: { label: 'Who answers', href: queue } } satisfies Need] : []),
  ];
}

/** The hours or the holidays the phones keep and the desk does not: until they agree, a call while it is closed counts as missed. */
async function hoursNeed(ctx: AppContext, p: Principal, desk: MyDesk, now: number): Promise<Need[]> {
  const d = await phonesDiffer(ctx, p, desk.id, now);
  return d ? [{ id: 'hours', title: d.title, line: d.line, act: { label: d.act, href: `/playbook/${encodeURIComponent(desk.slug)}/hours` } }] : [];
}

/** A desk's team as the catalog tells it. */
export async function teamLive(ctx: AppContext, p: Principal, desk: MyDesk, now = Date.now()): Promise<TeamLive> {
  const s = dayCalls(ctx.config);
  const r = await readerFor(ctx, p);
  if (!r) return { rows: [], people: {}, needs: [] };
  const db = ctx.dbRead;
  const [way, staff, keys, given, mail, hoursDue] = await Promise.all([wayOf(db, p.orgId, desk.id), staffOf(db, [desk.id]), keysOf(ctx, [desk]), callsGiven(db, [desk.id]), mailRows(ctx, p, [desk], now), hoursNeed(ctx, p, desk, now)]);
  const from = workingDays(way.calendar, now).at(-1) ?? dayStart(now);
  const [live, wrote, calls] = await Promise.all([
    statuses(ctx, r, staff, now),
    s && keys.length ? wroteTo(ctx, r, [desk.id], from) : undefined,
    s && keys.length
      ? asThey(
          () =>
            thingsOf(r, s.call, {
              filter: every({ field: 'started_at', op: 'gte', value: new Date(Math.min(from, dayStart(now))).toISOString() }, some(...keys.map((k) => ({ relation: 'queue', target: `${s.queue}:${k}` })))),
              fields: [...new Set([...CALL_FIELDS, 'answered_at', 'ended_at'])],
              relations: ['queue', 'rang', 'agents', 'returned_by', ...callerRelations(s)],
              sort: '-started_at',
            }),
          { things: [], total: 0 },
        ).then((g) => g.things)
      : undefined,
  ]);
  const who = whoIs(staff);
  const people: Record<string, LivePerson> = {};
  const put = (id: string | undefined, change: (had: LivePerson) => LivePerson): void => void (id && (people[id] = change(people[id] ?? { calls: 0 })));
  for (const [id, is] of live) put(id, (had) => ({ ...had, ...is }));
  const today = dayStart(now);
  for (const t of calls ?? []) {
    const taken = textAt(t, 'answered_at');
    if (began(t) >= today && !unanswered(t)) for (const a of refsAt(t, 'agents')) put(who(a), (had) => ({ ...had, calls: had.calls + 1 }));
    if (Date.parse(textAt(t, 'returned_at') ?? '') >= today) for (const a of refsAt(t, 'returned_by')) put(who(a), (had) => ({ ...had, calls: had.calls + 1 }));
    if (taken && !textAt(t, 'ended_at') && now - Date.parse(taken) < LONGEST_CALL_MS) {
      const customer = customerOf(t, s!)?.title;
      for (const a of refsAt(t, 'agents')) put(who(a), (had) => ({ ...had, call: { since: new Date(taken).toISOString(), ...(customer ? { with: customer } : {}) } }));
    }
  }
  const owed = calls ? await withGiven(ctx, p, calls.flatMap((t) => callRow(t, s!, way, undefined, now, wrote) ?? []), given) : [];
  const rows = [...owed, ...mail].sort(byOwed(now));
  const hours = calls ? callHours(calls, way.calendar, now) : undefined;
  if (desk.standing !== 'manager') return { rows, people, ...(hours ? { calls: hours } : {}), needs: [] };
  // Someone the phone system knows is off, and whom nobody here said so of, leaves tickets nobody looks at.
  const quiet = [...live].filter(([, x]) => x.is === 'off').map(([id]) => id);
  const unsaid = quiet.length ? await Promise.all([ticketsOf(ctx, p, [desk], now), awayOn(db, [desk.id], dayOf(now)), ownerLabels(db, quiet.map((id) => ({ kind: 'user' as const, id }))), namesFor(db, p.orgId)]) : undefined;
  const off = unsaid ? quiet.filter((id) => !unsaid[1].some((a) => a.userId === id)).flatMap((id) => coverNeed({ id, who: unsaid[2].get(`user:${id}`) ?? 'Someone' }, live.get(id)?.back, unsaid[0].rows, now, unsaid[3])) : [];
  const page = s && keys.length ? entityPage(r, s.queue, keys[0]!) : undefined;
  return { rows, people, ...(hours ? { calls: hours } : {}), needs: [...off, ...callNeeds(rows, hours, page, now), ...hoursDue] };
}

