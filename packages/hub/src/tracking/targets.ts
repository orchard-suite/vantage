/**
 * How fast a team answers and resolves a request (VAN-3155 point 16). A
 * lane of the space may promise its askers a first answer and a resolve,
 * each in working hours (time/working.ts). A target is worked out when it
 * is read, from the request's own events and its lane as it stands, and
 * nothing of it is kept.
 *
 * The first answer is the first public word from a person on the team, or
 * the first move the asker is told of. What the hub or an agent wrote is
 * one only when the asker says it solved it (`SOLVED_HEAD`). The resolve
 * holds for a question and a problem; a change shows its work's forecast
 * instead. The clock stands still while the request is closed, and while it
 * is with the asker as its space's Playbook counts that (VAN-3223): while a
 * question waits on them, and while the team said it waits for them, until
 * the time it set.
 */
import type { LaneTargets, RequestNature } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { waysOf, type DeskWay } from '../service-desk/playbook/answers.ts';
import { isHigh, type DeskRules } from '../service-desk/rules.ts';
import { HOUR_MS, type WorkCalendar } from '../time/working.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { SOLVED, SOLVED_HEAD } from './hub-questions.ts';
import { kindById, rootOf, type KindDef } from './kinds.ts';
import { itemLanes, spaceLanes } from './lanes.ts';
import { outsideWord } from './next-step.ts';
import { movesStep } from './request-steps.ts';
import { natureOf } from './request-types.ts';
import { deskSql, writerSql } from './sql-rules.ts';
import type { EventData, ItemState } from './state.ts';
import type { ActorKind } from './store.ts';
import { trackerCourse } from './tracker-course.ts';

export type TargetName = 'answer' | 'resolve';
/** Each target as a person reads it. */
export const TARGET_WORDS: Readonly<Record<TargetName, string>> = { answer: 'first answer', resolve: 'resolve' };

/** The share of a target that has passed when its team is told it runs out. */
const SOON = 0.75;

/** One event of a request as its targets read it. */
export interface TargetEvent {
  readonly position: number;
  readonly at: number;
  readonly data: EventData;
  readonly actorId: string | null;
  readonly actorKind: ActorKind;
  /** Whoever made it works requests here: they write in the space, or own the request. */
  readonly team: boolean;
}

/** One promise of a lane, on one request. */
export interface Target {
  readonly what: TargetName;
  /** The working hours the lane names. */
  readonly hours: number;
  /** `running`, or `waiting` while it stands still for the asker; `met` or `missed` once it is over; a running one past its time is `missed` too. */
  readonly state: 'running' | 'waiting' | 'met' | 'missed';
  /** When it was answered or closed; absent while it is open. */
  readonly ended?: number;
  /** When a quarter of the time is left, and when none is; absent while it stands still short of it. */
  readonly soon?: number;
  readonly due?: number;
  /** Working time left, in milliseconds; below zero once late. */
  readonly left: number;
}

/** What a request's lane promises its asker, and how it stands. */
export interface RequestTargets {
  readonly lane: string;
  readonly nature: RequestNature;
  readonly type: string | null;
  readonly closed: boolean;
  /** It waits on the asker: a question stands to them, or the team said it waits for them. */
  readonly onAsker: boolean;
  readonly targets: readonly Target[];
  /** The hours of one working day here, so a time reads in days. */
  readonly dayHours: number;
}

/** The open target that runs out first. One that stands still has no such time and comes last. */
export function nearest(t: RequestTargets | undefined): Target | undefined {
  return t?.targets.filter((x) => x.ended === undefined).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.left - b.left)[0];
}

/** What a request's log says of its clock: when it ran, and when it was answered and closed. */
interface Course {
  readonly ran: readonly { readonly from: number; readonly to?: number }[];
  readonly answered?: number;
  readonly closed?: { readonly at: number; readonly byAsker: boolean };
  readonly onAsker: boolean;
  /** It stands still now, for the asker. */
  readonly still: boolean;
}

function courseOf(def: KindDef, askerId: string, events: readonly TargetEvent[], clock: DeskRules['clock'], now: number): Course {
  const gone = new Set(events.flatMap((e) => (e.data.type === 'note-retracted' ? [e.data.note] : [])));
  /** Notes a person on the team wrote and never took back, by position. */
  const words = new Set<number>();
  const asking = new Set<string>();
  const solved = new Set<string>();
  const ran: { from: number; to?: number }[] = [];
  let cls: ItemState['class'] | undefined;
  let closed: Course['closed'];
  let answered: number | undefined;
  /** When the team asks the asker again, while it waits for them. */
  let wait: number | undefined;
  const still = (): boolean => (clock !== 'never' && asking.size > 0) || (clock === 'with-them' && wait !== undefined);
  /** Runs the clock again from the moment a wait ran out. */
  const waited = (at: number): void => {
    if (wait === undefined || wait > at) return;
    if (clock === 'with-them' && cls !== undefined && !closed && !asking.size) ran.push({ from: wait });
    wait = undefined;
  };
  for (const e of events) {
    const d = e.data;
    waited(e.at);
    if (d.type === 'next') wait = d.step.what === 'wait' ? Date.parse(d.step.at) : undefined;
    else if (outsideWord({ askerId, askers: [] }, e)) wait = undefined;
    // Sent on to another space, it is a new request there: that team's time starts when it gets it.
    if (d.type === 'rekinded' && d.workspaceId) {
      ran.length = 0;
      words.clear();
      asking.clear();
      wait = undefined;
      answered = undefined;
    }
    const teamsWord = e.actorKind === 'person' && e.team && e.actorId !== askerId;
    let answers = false;
    if (d.type === 'noted' || (d.type === 'moved' && d.note)) {
      if (teamsWord && !gone.has(e.position)) words.add(e.position);
      answers = d.audience === 'public' && words.has(e.position);
    } else if (d.type === 'note-audience') answers = d.audience === 'public' && (words.has(d.note) || (!!d.sent && teamsWord));
    if (d.type === 'moved' && e.actorId !== askerId && (movesStep(def, d, cls) || (d.audience === 'public' && !!d.note && e.actorKind !== 'system'))) answers = true;
    if (d.type === 'asked' && d.to.some((o) => o.kind === 'user' && o.id === askerId)) {
      // The hub's own answer is not a wait on its asker: until they say it solved it, the team still owes one.
      if (e.actorKind === 'system' && d.header === SOLVED_HEAD) solved.add(d.id);
      else asking.add(d.id);
      if (teamsWord) answers = true;
    }
    if (d.type === 'answered' && solved.has(d.asked) && e.actorId === askerId && d.answer === SOLVED) answers = true;
    if (d.type === 'answered' || d.type === 'withdrawn') asking.delete(d.asked);
    if ('class' in d && d.class) {
      const over = d.class === 'done' || d.class === 'parked';
      if (over && !closed) closed = { at: e.at, byAsker: e.actorId === askerId };
      if (over) wait = undefined;
      if (!over) closed = undefined;
      if (d.class === 'done') asking.clear();
      cls = d.class;
    }
    if (answers) answered ??= e.at;
    const runs = cls !== undefined && !closed && !still();
    const last = ran.at(-1);
    if (runs && (!last || last.to !== undefined)) ran.push({ from: e.at });
    else if (!runs && last && last.to === undefined) last.to = e.at;
  }
  waited(now);
  return { ran, ...(answered !== undefined ? { answered } : {}), ...(closed ? { closed } : {}), onAsker: (asking.size > 0 || wait !== undefined) && !closed, still: still() && !closed };
}

/** One target on a request's course, at `now`; none when the asker closed the request before it was owed. */
function targetOn(what: TargetName, hours: number, c: Course, cal: WorkCalendar, now: number): Target | undefined {
  const whole = hours * HOUR_MS;
  const ended = what === 'answer' ? (c.answered ?? c.closed?.at) : c.closed?.at;
  const until = ended ?? now;
  const spent = c.ran.reduce((n, r) => (r.from >= until ? n : n + cal.between(r.from, Math.min(r.to ?? until, until))), 0);
  const left = whole - spent;
  // The instant this much of the clock has run, on the intervals it ran in; the last one, while open, runs on.
  const reaches = (ms: number): number | undefined => {
    let rest = ms;
    for (const r of c.ran) {
      const had = r.to === undefined ? Infinity : cal.between(r.from, r.to);
      if (rest <= had) return cal.after(r.from, rest);
      rest -= had;
    }
    return undefined;
  };
  const due = reaches(whole);
  const soon = reaches(whole * SOON);
  // An asker who closed it themselves, with time to spare, was owed nothing more.
  if (ended !== undefined && left >= 0 && c.closed?.byAsker && (what === 'resolve' || c.answered === undefined)) return undefined;
  const late = ended !== undefined ? left < 0 : left <= 0;
  return { what, hours, state: late ? 'missed' : ended !== undefined ? 'met' : c.still ? 'waiting' : 'running', left, ...(ended !== undefined ? { ended } : {}), ...(soon !== undefined ? { soon } : {}), ...(due !== undefined ? { due } : {}) };
}

/** A request's targets, from its log: the one function that says what a target is. */
export function targetsOf(input: { readonly def: KindDef; readonly askerId: string; readonly type: unknown; readonly lane: string; readonly promised: LaneTargets; readonly events: readonly TargetEvent[]; readonly calendar: WorkCalendar; readonly clock: DeskRules['clock']; readonly now: number }): RequestTargets {
  const nature = natureOf(input.def, input.type);
  const c = courseOf(input.def, input.askerId, input.events, input.clock, input.now);
  const at = (what: TargetName, hours: number | undefined): Target[] => {
    const t = hours === undefined ? undefined : targetOn(what, hours, c, input.calendar, input.now);
    return t ? [t] : [];
  };
  return {
    lane: input.lane,
    nature,
    type: typeof input.type === 'string' ? input.type : null,
    closed: c.closed !== undefined,
    onAsker: c.onAsker,
    targets: [...at('answer', input.promised.answer), ...(nature === 'change' ? [] : at('resolve', input.promised.resolve))],
    dayHours: input.calendar.dayHours,
  };
}

/** The events a target reads. */
const READS = ['created', 'moved', 'mirrored', 'restated', 'rekinded', 'noted', 'note-retracted', 'note-audience', 'asked', 'answered', 'withdrawn', 'next'];

interface Asked {
  readonly id: string;
  readonly workspace_id: string;
  readonly kind_id: string;
  readonly asker_id: string;
  readonly type: unknown;
  readonly priority: unknown;
}

/** The spaces among these with a lane that promises anything, so a request elsewhere costs no read. */
export async function promising(db: Db, workspaceIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(workspaceIds)];
  const rows = await Promise.all(ids.map((id) => workspaceById(db, id)));
  return new Set(ids.filter((_, i) => spaceLanes(rows[i]).some((l) => l.targets?.answer !== undefined || l.targets?.resolve !== undefined)));
}

/** What a request is promised: its lane's times, and a High one's first answer by the sooner time its space's Playbook names. */
function promisedTo(r: Pick<Asked, 'priority'> & { readonly promised: LaneTargets }, { rules, decided }: DeskWay): LaneTargets {
  const answer = r.promised.answer;
  return answer === undefined || !decided.has('answer') || !isHigh(r.priority) ? r.promised : { ...r.promised, answer: Math.min(answer, rules.reply.high / HOUR_MS) };
}

/** The targets of these items by id, all in one read: only a request with an asker whose lane promises something has any. Each is counted in its space's own hours, or the ones handed in. */
export async function requestTargets(db: Db, orgId: string, ids: readonly string[], now = Date.now(), known?: ReadonlyMap<string, DeskWay>): Promise<Map<string, RequestTargets>> {
  if (!ids.length) return new Map();
  const asked = await db.query<Asked>("select id, workspace_id, kind_id, asker_id, labels -> 'type' as type, labels -> 'priority' as priority from item_rows where org_id = $1 and id = any($2::text[]) and asker_id is not null", [orgId, [...ids]]);
  const spaces = await promising(db, asked.map((r) => r.workspace_id));
  const defs = new Map<string, KindDef>();
  for (const id of new Set(asked.map((r) => r.kind_id))) {
    const def = (await kindById(db, id))?.definition;
    if (def && rootOf(def) === 'request') defs.set(id, def);
  }
  const some = asked.filter((r) => spaces.has(r.workspace_id) && defs.has(r.kind_id));
  if (!some.length) return new Map();
  const lanes = await itemLanes(db, some.map((r) => r.id));
  const held = some.flatMap((r) => {
    const lane = lanes.get(r.id)?.[0];
    return lane?.targets ? [{ ...r, lane: lane.name, promised: lane.targets }] : [];
  });
  if (!held.length) return new Map();
  const [ways, rows] = await Promise.all([
    known ?? waysOf(db, orgId, held.map((r) => r.workspace_id)),
    db.query<{ item_id: string; position: string | number; at: Date; data: EventData; actor_id: string | null; actor_kind: ActorKind; team: boolean }>(
      `select e.item_id, e.position, e.at, e.data, e.actor_id, e.actor_kind,
              e.actor_kind = 'person' and (${writerSql('i.workspace_id', 'e.actor_id')} or ${deskSql('i.workspace_id', 'e.actor_id')} or (i.owner_kind = 'user' and i.owner_id = e.actor_id)
                or (i.owner_kind = 'team' and exists (select 1 from team_members m where m.team_id = i.owner_id and m.user_id = e.actor_id))) as team
         from item_events e join item_rows i on i.id = e.item_id
        where e.item_id = any($1::text[]) and e.type = any($2::text[]) order by e.position`,
      [held.map((r) => r.id), READS],
    ),
  ]);
  const logs = new Map<string, TargetEvent[]>();
  for (const r of rows) logs.set(r.item_id, [...(logs.get(r.item_id) ?? []), { position: Number(r.position), at: r.data.type === 'created' && r.data.came?.at ? Date.parse(r.data.came.at) : +r.at, data: r.data, actorId: r.actor_id, actorKind: r.actor_kind, team: r.team }]);
  return new Map(
    held.map((r) => {
      const way = ways.get(r.workspace_id)!;
      return [r.id, targetsOf({ def: defs.get(r.kind_id)!, askerId: r.asker_id, type: r.type, lane: r.lane, promised: promisedTo(r, way), events: trackerCourse(r.asker_id, logs.get(r.id) ?? []), calendar: way.calendar, clock: way.rules.clock, now })];
    }),
  );
}
