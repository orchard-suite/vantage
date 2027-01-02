/**
 * The tickets of a desk person's queue (VAN-5108): every open request of
 * every desk they work, each with its next step and the time it has left
 * (VAN-3094 point 9). What is late and what runs out next comes first, so
 * the next thing to do is the first row.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { blankSays, LOOK_TEXT } from '../tracking/look-shape.ts';
import { looksOf } from '../tracking/needs-look.ts';
import { dayOf } from '../day.ts';
import { isOwner, ownerKey, ownerLabels } from '../tracking/owner.ts';
import { itemHref } from '../web/item-href.ts';
import { nameOf } from '../web/people.ts';
import { awayOn } from './away.ts';
import { desksOf, works, type MyDesk } from './roster.ts';
import { byOwed, dayWord, whenSaid, type DeskRow } from './rows.ts';
import type { Step, Talk } from './step.ts';
import { openTickets, type Ticket } from './tickets.ts';

const capital = (v: string): string => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();

/** Turns an address into a name, as the page or the route that asks names people. */
type Namer = (raw: string) => string;

/** What the desk does when a customer stays quiet, before its time. */
const WILL: Readonly<Record<NonNullable<Step['then']>, (when: string) => string>> = { ask: (when) => `We ask again ${when}.`, call: (when) => `We call them ${when}.`, close: (when) => `It closes ${when} if they say nothing.`, owner: (when) => `We decide what becomes of it ${when} if they say nothing.` };

/** Where a ticket stands, in one whole sentence. */
function saysOf(step: Step, talk: Talk | undefined, about: { readonly who: string; readonly mine: boolean; /** Someone on the desk, as the sentence starts. */ readonly us: (by: string | null | undefined) => string; readonly first: Namer }, now: number): string {
  const { who, mine, us } = about;
  const since = talk?.ours ? whenSaid(talk.ours.at, now) : '';
  switch (step.what) {
    case 'first':
      return 'Nobody has answered yet.';
    case 'reply':
      return `${talk!.theirs!.outside ? about.first(talk!.theirs!.outside) : who} ${mine ? 'answered you' : 'wrote back'} ${whenSaid(talk!.theirs!.at, now)}.`;
    case 'write':
      return step.said ? `${us(step.said.by)} said ${us(step.said.by) === 'We' ? 'we' : us(step.said.by) === 'You' ? 'you' : 'they'} would write by ${dayTime(step.at, now)}.` : `${us(talk?.ours?.by)} last wrote ${since}.`;
    case 'wait':
      return WILL[step.then ?? 'ask'](whenSaid(step.at, now));
    case 'chase':
      if (step.then === 'close') return `${who} never answered, so it closes by itself.`;
      if (step.then === 'owner') return `${who} has not answered ${talk!.tries} messages. Say what becomes of it.`;
      return step.then === 'call' ? `${who} has not answered ${talk!.tries} messages. Call them.` : `${who} has not answered since ${mine ? 'you' : 'we'} wrote${since ? ` ${since}` : ''}.`;
  }
}

/** A time a person promised: the minute today, else the day. */
const dayTime = (at: number, now: number): string => whenSaid(at, now).replace(/^(at|on) /, '');

export interface DeskQueue {
  readonly rows: readonly DeskRow[];
  /** The hours of one working day here, so a length of time reads in days. */
  readonly dayHours: number;
  /** The tickets the rows were made from, by id. */
  readonly tickets: ReadonlyMap<string, Ticket>;
  /** Those whose owner is away and whose desk lets anyone take them, each with that owner. */
  readonly freed: ReadonlyMap<string, string>;
}

/** A working day on a page with no ticket to say its own. */
const USUAL_DAY = 8;

/** The desks the caller works, by name. */
export const worked = async (ctx: AppContext, p: Principal): Promise<readonly MyDesk[]> => (await desksOf(ctx.dbRead, p)).filter(works);

/** Every open ticket of these desks, the one owed most first; or the ones named alone. */
export async function ticketsOf(ctx: AppContext, p: Principal, desks: readonly MyDesk[], now = Date.now(), only?: readonly string[], name: Namer = nameOf): Promise<DeskQueue> {
  const firstName = (who: string): string => name(who).split(' ')[0]!;
  const ids = desks.map((d) => d.id);
  const [tickets, away] = await Promise.all([openTickets(ctx.dbRead, p.orgId, ids, now, { only }), awayOn(ctx.dbRead, ids, dayOf(now))]);
  const [looks, labels] = await Promise.all([looksOf(ctx.dbRead, tickets.map((t) => t.id)), ownerLabels(ctx.dbRead, tickets.flatMap((t) => [t.owner, t.askerId ? { kind: 'user' as const, id: t.askerId } : null]))]);
  const byId = new Map(desks.map((d) => [d.id, d]));
  const dayHours = tickets[0]?.way.calendar.dayHours ?? USUAL_DAY;
  const freed = new Map<string, string>();
  const rows = tickets.map((t): DeskRow => {
    const { step, way } = t;
    const out = t.owner?.kind === 'user' ? away.find((a) => a.workspaceId === t.workspaceId && a.userId === t.owner!.id) : undefined;
    const covered = out?.cover === p.userId;
    const free = out !== undefined && !out.cover && way.rules.cover === 'desk';
    if (free) freed.set(t.id, out.userId);
    const owner = free ? null : t.owner;
    const desk = byId.get(t.workspaceId)!;
    const who = t.askerId ? labels.get(`user:${t.askerId}`) : undefined;
    const label = t.owner ? labels.get(ownerKey(t.owner)) : undefined;
    const gone = out && (covered || free) ? `${firstName(label ?? 'someone')} is off until ${dayWord(out.back, now)}${covered ? ', and you cover' : ''}.` : undefined;
    const mine = isOwner(owner, p);
    const look = looks.get(t.id)?.map((b) => b.title);
    return {
      id: t.id,
      kind: 'ticket',
      title: t.title,
      key: t.key,
      href: itemHref(desk.slug, t.key),
      since: new Date(t.created).toISOString(),
      ...(who ? { who } : {}),
      ...(t.high ? { priority: capital(t.priority!) } : {}),
      ...(look ? { look } : {}),
      says: [saysOf(step, t.talk, { who: who ? firstName(who) : 'The one who asked', mine, first: firstName, us: (by) => (by === p.userId ? 'You' : by && owner?.kind === 'user' && owner.id === by && label ? firstName(label) : 'We') }, now), ...(gone ? [gone] : []), ...(look ? [`${LOOK_TEXT}: ${blankSays(look)}.`] : [])].join(' '),
      ...(desks.length > 1 ? { desk: desk.name } : {}),
      ...(owner ? { owner: label ?? 'someone' } : way.rules.given && desk.standing !== 'manager' ? { held: true as const } : {}),
      ...(mine || covered ? { mine: true as const } : {}),
      ...(covered ? { covered: true as const } : {}),
      ...(owner?.kind === 'user' ? { of: owner.id } : {}),
      // A ticket that is about to close by itself asks nothing of anyone.
      ...(step.what === 'wait' || (step.what === 'chase' && step.then === 'close') ? { waits: true as const } : {}),
      ...(way.rules.highFirst && t.high ? { ahead: true as const } : {}),
      ...(way.calendar.dayHours === dayHours ? {} : { dayHours: way.calendar.dayHours }),
      owed: t.owed,
    };
  });
  return { rows: rows.sort(byOwed(now)), dayHours, tickets: new Map(tickets.map((t) => [t.id, t])), freed };
}
