/**
 * The missed calls a desk owes (VAN-3224), read from the estate's catalog as
 * the person who looks, so it says what they may see, and kept nowhere here.
 * A call is the desk's when it came to a phone queue the desk names, or to
 * one the person answers or runs. It stands in the queue until someone
 * reaches the caller, for as long as their own day owes it (day/sources/calls.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayCalls, type DayCalls } from '../day/calls/setting.ts';
import { every, firstName, numberAt, refsAt, some, textAt, thingsOf, type Thing } from '../day/calls/catalog.ts';
import { numberText } from '../day/phone.ts';
import { callerRelations, customerOf, linesOf, OWED_MS } from '../day/sources/calls.ts';
import { asThey, readerFor, type Reader } from '../widgets/panel/orrery.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { ownerLabels } from '../tracking/owner.ts';
import { customerRef, wroteBack, wroteTo, type Wrote } from './customers/known.ts';
import { numberKey } from './customers/shape.ts';
import { CALL, callsGiven } from './give.ts';
import { waysOf, type DeskWay } from './playbook/answers.ts';
import type { MyDesk } from './roster.ts';
import { byOwed, type DeskRow } from './rows.ts';

/** The fields a missed call's row is made from. */
export const CALL_FIELDS = ['started_at', 'outcome', 'caller_number', 'callback', 'voicemail', 'voicemail_seconds', 'returned_at'] as const;

/** The phone queues a desk names, by the catalog's key. */
export const phonesOf = (settings: Readonly<Record<string, unknown>> | undefined): readonly string[] => {
  const v = settings?.['phones'];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
};

/** A missed call as a row of the queue; none when nothing is owed on it: someone rang back, or answered the one who called on their ticket. */
export function callRow(t: Thing, s: DayCalls, { rules, calendar }: DeskWay, desk: string | undefined, now: number, wrote?: ReadonlyMap<string, readonly Wrote[]>): DeskRow | undefined {
  const at = Date.parse(textAt(t, 'started_at') ?? '');
  const number = textAt(t, 'caller_number');
  if (!Number.isFinite(at) || !number || textAt(t, 'outcome') !== 'unanswered' || textAt(t, 'callback') !== 'open' || textAt(t, 'returned_at') || now - at > OWED_MS || wroteBack(t, s.contact?.relation, at, wrote)) return undefined;
  const customer = customerRef(customerOf(t, s));
  const contact = refsAt(t, s.contact?.relation)[0];
  const who = firstName(contact);
  const left = textAt(t, 'voicemail') === 'left';
  const seconds = left ? numberAt(t, 'voicemail_seconds') : undefined;
  const due = calendar.after(at, rules.call);
  const late = calendar.between(at, now) - rules.call;
  return {
    id: `${CALL}${t.key}`,
    kind: 'call',
    title: `${left ? 'Voicemail' : 'Missed call'} from ${who ?? customer?.name ?? numberText(number)}`,
    number,
    customer: customer ?? { key: numberKey(number), name: numberText(number) },
    ...(who && customer ? { from: customer.name } : {}),
    ...(contact ? { contact: contact.key } : {}),
    ...(seconds ? { seconds } : {}),
    since: new Date(at).toISOString(),
    says: refsAt(t, 'rang').length ? 'It rang, and nobody could pick up.' : 'It rang nobody.',
    ...(desk ? { desk } : {}),
    ...(due !== undefined ? { owed: { what: 'call' as const, at: new Date(due).toISOString(), ...(late >= 0 ? { late } : {}) } } : {}),
  };
}

/** The phone queues whose calls are these desks': the ones a desk names, and the ones the reader answers or runs. */
export async function linesFor(ctx: AppContext, r: Reader, s: DayCalls, desks: readonly MyDesk[]): Promise<{ readonly named: ReadonlyMap<string, MyDesk>; readonly lines: readonly string[] }> {
  const named = new Map<string, MyDesk>();
  for (const d of desks) for (const key of phonesOf((await workspaceById(ctx.dbRead, d.id))?.settings)) named.set(key, d);
  const own = await asThey(() => linesOf(r, s), []);
  return { named, lines: [...new Set([...named.keys(), ...own.map((l) => l.id)])] };
}

/** The calls these desks owe, the one that runs out first at the top; none where the estate keeps no calls in its catalog. */
export async function callsOwed(ctx: AppContext, p: Principal, desks: readonly MyDesk[], now = Date.now()): Promise<DeskRow[]> {
  const s = dayCalls(ctx.config);
  const r = s && desks.length ? await readerFor(ctx, p) : undefined;
  if (!s || !r) return [];
  const { named, lines } = await linesFor(ctx, r, s, desks);
  if (!lines.length) return [];
  const [ways, given, wrote, got] = await Promise.all([
    waysOf(ctx.dbRead, p.orgId, desks.map((d) => d.id)),
    callsGiven(ctx.dbRead, desks.map((d) => d.id)),
    wroteTo(ctx, r, desks.map((d) => d.id), now - OWED_MS),
    asThey(
      () =>
        thingsOf(r, s.call, {
          filter: every({ field: 'started_at', op: 'gte', value: new Date(now - OWED_MS).toISOString() }, { field: 'outcome', op: 'eq', value: 'unanswered' }, { field: 'callback', op: 'eq', value: 'open' }, some(...lines.map((l) => ({ relation: 'queue', target: `${s.queue}:${l}` })))),
          fields: [...CALL_FIELDS],
          relations: ['queue', 'rang', ...callerRelations(s)],
        }),
      { things: [], total: 0 },
    ),
  ]);
  const rows = got.things
    .flatMap((t) => {
      const queue = refsAt(t, 'queue')[0];
      const of = queue ? named.get(queue.key) : undefined;
      // A call to a phone of the person's own follows the first desk they work.
      const row = callRow(t, s, ways.get((of ?? desks[0]!).id)!, desks.length > 1 && queue ? (of?.name ?? queue.title ?? undefined) : undefined, now, wrote);
      return row ? [row] : [];
    })
    .sort(byOwed(now));
  return withGiven(ctx, p, rows, given);
}

/** These calls with whom a manager gave each to. */
export async function withGiven(ctx: AppContext, p: Principal, rows: readonly DeskRow[], given: ReadonlyMap<string, string>): Promise<DeskRow[]> {
  const to = (r: DeskRow): string | undefined => given.get(r.id.slice(CALL.length));
  const labels = await ownerLabels(ctx.dbRead, rows.flatMap((r) => (to(r) ? [{ kind: 'user' as const, id: to(r)! }] : [])));
  return rows.map((r) => {
    const id = to(r);
    return id ? { ...r, of: id, owner: labels.get(`user:${id}`) ?? 'someone', ...(id === p.userId ? { mine: true as const } : {}) } : r;
  });
}

/** Every phone queue the catalog shows this person, by name: what a desk may name. */
export async function phonesToPick(ctx: AppContext, p: Principal): Promise<readonly { readonly id: string; readonly name: string }[]> {
  const s = dayCalls(ctx.config);
  const r: Reader | undefined = s ? await readerFor(ctx, p) : undefined;
  if (!s || !r) return [];
  const got = await asThey(() => thingsOf(r, s.queue, { fields: [], relations: [] }), { things: [], total: 0 });
  return got.things.map((q) => ({ id: q.key, name: q.title ?? q.key })).sort((a, b) => a.name.localeCompare(b.name));
}
