/**
 * The tickets of a desk person's queue (VAN-5108): every open request of
 * every desk they work, each with its next step and the time it has left
 * (VAN-3094 point 9). What is late and what runs out next comes first, so
 * the next thing to do is the first row.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { workCalendar, type WorkCalendar } from '../time/working.ts';
import { SOLVED_HEAD } from '../tracking/hub-questions.ts';
import { blankSays, LOOK_TEXT } from '../tracking/look-shape.ts';
import { looksOf } from '../tracking/needs-look.ts';
import type { StandingStep } from '../tracking/next-step.ts';
import { isOwner, ownerKey, ownerLabels } from '../tracking/owner.ts';
import { requestTargets, type RequestTargets } from '../tracking/targets.ts';
import type { ItemState, Owner, Question } from '../tracking/state.ts';
import { itemHref } from '../web/item-href.ts';
import { nameOf } from '../web/people.ts';
import { desksOf, works, type MyDesk } from './roster.ts';
import { byOwed, whenSaid, type DeskRow, type Owed } from './rows.ts';
import { isHigh, usualRules, type DeskRules } from './rules.ts';
import { stepOf, talkOn, type Step, type Talk } from './step.ts';

/** The most tickets one queue reads. */
const MOST = 500;

interface Ticket {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly class: ItemState['class'];
  readonly workspace_id: string;
  readonly owner_kind: Owner['kind'] | null;
  readonly owner_id: string | null;
  readonly asker_id: string | null;
  readonly next: StandingStep | null;
  readonly questions: readonly Question[] | null;
  readonly priority: string | null;
  readonly created_at: Date;
}

const ownerOfRow = (t: Ticket): Owner | null => (t.owner_kind && t.owner_id ? { kind: t.owner_kind, id: t.owner_id } : null);

const capital = (v: string): string => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();

/** When the oldest question that waits on whoever asked was asked; the hub's own of whether it is solved waits on nobody. */
const askedAt = (t: Ticket): number | undefined =>
  (t.questions ?? []).filter((q) => q.to.some((o) => o.kind === 'user' && o.id === t.asker_id) && !(q.by === null && (q.header ?? '') === SOLVED_HEAD)).map((q) => Date.parse(q.at)).sort((a, b) => a - b)[0];

const firstName = (who: string): string => nameOf(who).split(' ')[0]!;

/** Where a ticket stands, in one whole sentence. */
function saysOf(step: Step, talk: Talk | undefined, rules: DeskRules, about: { readonly who: string; readonly mine: boolean; /** Someone on the desk, as the sentence starts. */ readonly us: (by: string | null | undefined) => string }, now: number): string {
  const { who, mine, us } = about;
  const since = talk?.ours ? whenSaid(talk.ours.at, now) : '';
  switch (step.what) {
    case 'first':
      return 'Nobody has answered yet.';
    case 'reply':
      return `${talk!.theirs!.outside ? firstName(talk!.theirs!.outside) : who} ${mine ? 'answered you' : 'wrote back'} ${whenSaid(talk!.theirs!.at, now)}.`;
    case 'write':
      return step.said ? `${us(step.said.by)} said ${us(step.said.by) === 'We' ? 'we' : us(step.said.by) === 'You' ? 'you' : 'they'} would write by ${dayTime(step.at, now)}.` : `${us(talk?.ours?.by)} last wrote ${since}.`;
    case 'wait':
      return `We ask again ${whenSaid(step.at, now)}.`;
    case 'chase':
      return (talk?.tries ?? 1) > rules.tries ? `${who} has not answered ${talk!.tries} messages. Call them.` : `${who} has not answered since ${mine ? 'you' : 'we'} wrote${since ? ` ${since}` : ''}.`;
  }
}

/** A time a person promised: the minute today, else the day. */
const dayTime = (at: number, now: number): string => whenSaid(at, now).replace(/^(at|on) /, '');

/** What a ticket owes next, and by when: its step, or its solve when that runs out sooner. */
function owedOn(step: Step, t: RequestTargets | undefined, cal: WorkCalendar, now: number): Owed {
  const answer = step.what === 'first' ? t?.targets.find((x) => x.what === 'answer' && x.ended === undefined)?.due : undefined;
  const at = answer ?? step.at;
  const solve = step.what === 'wait' ? undefined : t?.targets.find((x) => x.what === 'resolve' && x.ended === undefined)?.due;
  const first = solve !== undefined && solve < at;
  const due = first ? solve : at;
  return { what: first ? 'resolve' : step.what === 'first' ? 'answer' : step.what === 'wait' || step.what === 'chase' ? 'chase' : 'word', at: new Date(due).toISOString(), ...(due <= now ? { late: cal.between(due, now) } : {}) };
}

export interface DeskQueue {
  readonly rows: readonly DeskRow[];
  /** The hours of one working day here, so a length of time reads in days. */
  readonly dayHours: number;
  /** How the desk works, which every step follows. */
  readonly rules: DeskRules;
}

/** The desks the caller works, by name. */
export const worked = async (ctx: AppContext, p: Principal): Promise<readonly MyDesk[]> => (await desksOf(ctx.dbRead, p)).filter(works);

/** Every open ticket of these desks, the one owed most first; or the ones named alone. */
export async function ticketsOf(ctx: AppContext, p: Principal, desks: readonly MyDesk[], now = Date.now(), only?: readonly string[]): Promise<DeskQueue> {
  const db = ctx.dbRead;
  const [calendar, tickets] = await Promise.all([
    workCalendar(db, p.orgId),
    desks.length
      ? db.query<Ticket>(
          `select i.id, i.key, i.title, i.class, i.workspace_id, i.owner_kind, i.owner_id, i.asker_id, i.next, i.questions, i.labels ->> 'priority' as priority, i.created_at
             from items i join item_kinds k on k.id = i.kind_id
            where i.org_id = $1 and i.workspace_id = any($2::text[]) and k.root = 'request' and i.class not in ('done', 'parked') and ($3::text[] is null or i.id = any($3))
            order by i.created_at limit ${MOST}`,
          [p.orgId, desks.map((d) => d.id), only ? [...only] : null],
        )
      : Promise.resolve([]),
  ]);
  const ids = tickets.map((t) => t.id);
  const [looks, targets, talks, labels] = await Promise.all([looksOf(db, ids), requestTargets(db, p.orgId, ids, now), talkOn(db, ids), ownerLabels(db, tickets.flatMap((t) => [ownerOfRow(t), t.asker_id ? { kind: 'user' as const, id: t.asker_id } : null]))]);
  const byId = new Map(desks.map((d) => [d.id, d]));
  const rules = usualRules(calendar.dayHours);
  const rows = tickets.map((t): DeskRow => {
    const owner = ownerOfRow(t);
    const talk = talks.get(t.id);
    const high = isHigh(t.priority);
    const step = stepOf({ created: +t.created_at, cls: t.class, next: t.next, asked: askedAt(t), talk, high }, rules, calendar, now);
    const desk = byId.get(t.workspace_id)!;
    const who = t.asker_id ? labels.get(`user:${t.asker_id}`) : undefined;
    const label = owner ? labels.get(ownerKey(owner)) : undefined;
    const mine = isOwner(owner, p);
    const look = looks.get(t.id)?.map((b) => b.title);
    return {
      id: t.id,
      kind: 'ticket',
      title: t.title,
      key: t.key,
      href: itemHref(desk.slug, t.key),
      since: new Date(t.created_at).toISOString(),
      ...(who ? { who } : {}),
      ...(high ? { priority: capital(t.priority!) } : {}),
      ...(look ? { look } : {}),
      says: [saysOf(step, talk, rules, { who: who ? firstName(who) : 'The one who asked', mine, us: (by) => (by === p.userId ? 'You' : by && owner?.kind === 'user' && owner.id === by && label ? firstName(label) : 'We') }, now), ...(look ? [`${LOOK_TEXT}: ${blankSays(look)}.`] : [])].join(' '),
      ...(desks.length > 1 ? { desk: desk.name } : {}),
      ...(owner ? { owner: label ?? 'someone' } : {}),
      ...(mine ? { mine: true as const } : {}),
      ...(step.what === 'wait' ? { waits: true as const } : {}),
      owed: owedOn(step, targets.get(t.id), calendar, now),
    };
  });
  return { rows: rows.sort(byOwed(now)), dayHours: calendar.dayHours, rules };
}
