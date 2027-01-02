/**
 * The open tickets of service desks (VAN-5108), each with its next step and
 * the time it has left, worked out by how its own desk works (VAN-3223).
 * It reads for no one in particular: the queue says it to a person, and the
 * hub closes what its customer left by the same answer.
 */
import type { Db } from '../db/db.ts';
import { SOLVED_HEAD } from '../tracking/hub-questions.ts';
import type { StandingStep } from '../tracking/next-step.ts';
import { requestTargets, type RequestTargets } from '../tracking/targets.ts';
import type { ItemState, Owner, Question } from '../tracking/state.ts';
import { waysOf, type DeskWay, type Trial } from './playbook/answers.ts';
import { isHigh } from './rules.ts';
import type { Owed } from './rows.ts';
import { stepOf, talkOn, type Step, type Talk } from './step.ts';

/** The most tickets one read takes. */
const MOST = 500;

interface Row {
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
  readonly working: boolean;
}

export interface Ticket {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly workspaceId: string;
  readonly owner: Owner | null;
  readonly askerId: string | null;
  readonly priority: string | null;
  readonly high: boolean;
  readonly created: number;
  readonly talk: Talk | undefined;
  readonly step: Step;
  readonly owed: Owed;
  /** How its desk works. */
  readonly way: DeskWay;
}

/** When the oldest question that waits on whoever asked was asked; the hub's own of whether it is solved waits on nobody. */
const askedAt = (t: Row): number | undefined =>
  (t.questions ?? []).filter((q) => q.to.some((o) => o.kind === 'user' && o.id === t.asker_id) && !(q.by === null && (q.header ?? '') === SOLVED_HEAD)).map((q) => Date.parse(q.at)).sort((a, b) => a - b)[0];

/** What a ticket owes next, and by when: its step, or its solve when that runs out sooner. */
function owedOn(step: Step, t: RequestTargets | undefined, high: boolean, { calendar }: DeskWay, now: number): Owed {
  const answer = step.what === 'first' ? t?.targets.find((x) => x.what === 'answer' && x.ended === undefined)?.due : undefined;
  // A High ticket takes the desk's own shorter time where its group is promised a longer one.
  const at = answer === undefined ? step.at : high ? Math.min(answer, step.at) : answer;
  const solve = step.what === 'wait' ? undefined : t?.targets.find((x) => x.what === 'resolve' && x.ended === undefined)?.due;
  const first = solve !== undefined && solve < at;
  const due = first ? solve : at;
  const quiet = step.what === 'wait' || step.what === 'chase';
  return {
    what: first ? 'resolve' : step.what === 'first' ? 'answer' : quiet ? 'chase' : 'word',
    ...(!first && quiet && step.then && step.then !== 'ask' ? { then: step.then } : {}),
    at: new Date(due).toISOString(),
    ...(due <= now ? { late: calendar.between(due, now) } : {}),
  };
}

/** Every open ticket of these desks, or the ones named alone, in the order they came. */
export async function openTickets(db: Db, orgId: string, desks: readonly string[], now = Date.now(), o: { readonly only?: readonly string[] | undefined; readonly trial?: Trial | undefined } = {}): Promise<readonly Ticket[]> {
  if (!desks.length) return [];
  const [ways, rows] = await Promise.all([
    waysOf(db, orgId, desks, o.trial),
    db.query<Row>(
      `select i.id, i.key, i.title, i.class, i.workspace_id, i.owner_kind, i.owner_id, i.asker_id, i.next, i.questions, i.labels ->> 'priority' as priority, i.created_at,
              exists (select 1 from item_links l join items x on x.id = l.item_id where l.rel = 'came-from' and l.target = i.id and x.class not in ('done', 'parked')) as working
         from items i join item_kinds k on k.id = i.kind_id
        where i.org_id = $1 and i.workspace_id = any($2::text[]) and k.root = 'request' and i.class not in ('done', 'parked') and ($3::text[] is null or i.id = any($3))
        order by i.created_at limit ${MOST}`,
      [orgId, [...desks], o.only ? [...o.only] : null],
    ),
  ]);
  const ids = rows.map((t) => t.id);
  const [targets, talks] = await Promise.all([requestTargets(db, orgId, ids, now, ways), talkOn(db, ids)]);
  return rows.map((t): Ticket => {
    const way = ways.get(t.workspace_id)!;
    const talk = talks.get(t.id);
    const high = isHigh(t.priority);
    const step = stepOf({ created: +t.created_at, cls: t.class, next: t.next, asked: askedAt(t), talk, high, working: t.working }, way.rules, way.calendar, now);
    return { id: t.id, key: t.key, title: t.title, workspaceId: t.workspace_id, owner: t.owner_kind && t.owner_id ? { kind: t.owner_kind, id: t.owner_id } : null, askerId: t.asker_id, priority: t.priority, high, created: +t.created_at, talk, step, owed: owedOn(step, targets.get(t.id), high, way, now), way };
  });
}
