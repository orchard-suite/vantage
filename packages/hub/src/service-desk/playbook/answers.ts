/**
 * What each Playbook says now (VAN-3223): the newest answer to each
 * question, and how the desks they belong to work by them. An answer that
 * is a setting of the space is read from the setting, so the Playbook and
 * the space's settings never say two things.
 */
import type { Db } from '../../db/db.ts';
import { shared } from '../../shared/held.ts';
import { timeSetting, WEEKDAYS, type TimeSetting, type Weekday } from '../../time/settings.ts';
import { organizationDaysOff, WorkCalendar } from '../../time/working.ts';
import { workspaceById } from '../../workspace-by-id.ts';
import type { FollowUp } from '../../tracking/request-types.ts';
import { followed, isHigh, rulesFrom, spanOf, type Answers, type DeskRules } from '../rules.ts';
import { daysOf, questionOf, wholeAnswer, type Answer, type Week } from './questions.ts';
import { LANE_QUESTIONS, ownTime, settledIn } from './settings.ts';

/** One answer as it was given. */
export interface Given {
  readonly answer: Answer;
  readonly by: string | null;
  readonly at: string;
}

interface Row extends Given {
  readonly workspace_id: string;
  readonly question: string;
}

/** The newest answer to each question, by space. */
const allGiven = (db: Db, orgId: string): Promise<ReadonlyMap<string, ReadonlyMap<string, Given>>> =>
  shared(db, orgId, ['rules'], 'playbook-answers', async () => {
    const rows = await db.query<Omit<Row, 'at'> & { at: Date }>('select distinct on (workspace_id, question) workspace_id, question, answer, by, at from playbook_answers where org_id = $1 order by workspace_id, question, at desc, id desc', [orgId]);
    const out = new Map<string, Map<string, Given>>();
    for (const r of rows) out.set(r.workspace_id, (out.get(r.workspace_id) ?? new Map<string, Given>()).set(r.question, { answer: r.answer, by: r.by, at: new Date(r.at).toISOString() }));
    return out;
  });

const NOTHING: ReadonlyMap<string, Given> = new Map();

/** What one space's people answered, by question. */
export const givenIn = async (db: Db, orgId: string, workspaceId: string): Promise<ReadonlyMap<string, Given>> => (await allGiven(db, orgId)).get(workspaceId) ?? NOTHING;

/** How a desk works: its rules, and the hours it keeps. */
export interface DeskWay {
  readonly rules: DeskRules;
  readonly calendar: WorkCalendar;
  /** The questions its people answered; the rest stand on their usual answer. */
  readonly decided: ReadonlySet<string>;
}

const wayFrom = (answers: Answers, calendar: WorkCalendar): DeskWay => ({ rules: rulesFrom(answers, calendar.dayHours), calendar, decided: new Set(answers.keys()) });

const WORKED: Readonly<Record<Week, readonly Weekday[]>> = { 'mon-fri': ['mon', 'tue', 'wed', 'thu', 'fri'], 'mon-sat': ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], every: WEEKDAYS };

/** The hours a desk keeps by its answer, over the organization's. */
export function calendarFrom(org: TimeSetting, orgOff: readonly string[], a: Answer | undefined): WorkCalendar {
  const whole = wholeAnswer(questionOf('hours')!, a);
  const off = [...orgOff, ...daysOf(whole.with['closed'])];
  if (whole.pick[0] !== 'own') return new WorkCalendar(org, off);
  const days = WORKED[whole.with['week'] as Week];
  // Any hours at all make a day worked; the clock times say how many.
  const expected = Object.fromEntries(WEEKDAYS.map((d) => [d, days.includes(d) ? 8 : 0])) as Record<Weekday, number>;
  return new WorkCalendar({ ...org, workday: { from: whole.with['opens']!, to: whole.with['closes']! }, expected }, off);
}

/** What a space answered, and the hours it keeps: each answer that is a setting is read from the setting. */
export async function answersIn(db: Db, orgId: string, workspaceId: string): Promise<{ readonly answers: Answers; readonly calendar: WorkCalendar }> {
  const [given, space, org, off] = await Promise.all([givenIn(db, orgId, workspaceId), workspaceById(db, workspaceId), timeSetting(db, orgId), organizationDaysOff(db, orgId)]);
  const answers = new Map([...given].map(([q, g]) => [q, g.answer] as const));
  const calendar = calendarFrom(org, off, answers.get('hours'));
  const settled = new Map(settledIn(space, calendar.dayHours));
  for (const q of LANE_QUESTIONS) {
    const pick = settled.get(q);
    if (pick) answers.set(q, { pick: [pick], with: answers.get(q)?.with ?? {} });
    // The settings took the promise away since, so the answer no longer holds.
    else if (!ownTime(space, calendar.dayHours, q)) answers.delete(q);
  }
  return { answers, calendar };
}

/** A desk as it would work on other answers, to show what one changes before it is given. */
export interface Trial {
  readonly workspaceId: string;
  readonly way: DeskWay;
}

/** How a desk would work with one answer in place of its own. */
export async function tried(db: Db, orgId: string, workspaceId: string, question: string, answer: Answer): Promise<Trial> {
  const [{ answers }, org, off] = await Promise.all([answersIn(db, orgId, workspaceId), timeSetting(db, orgId), organizationDaysOff(db, orgId)]);
  const all = new Map([...answers, [question, answer] as const]);
  const calendar = calendarFrom(org, off, all.get('hours'));
  return { workspaceId, way: wayFrom(all, calendar) };
}

/** How each of these spaces works its tickets. */
export async function waysOf(db: Db, orgId: string, workspaceIds: readonly string[], trial?: Trial): Promise<ReadonlyMap<string, DeskWay>> {
  return new Map(
    await Promise.all(
      [...new Set(workspaceIds)].map(async (id) => {
        if (trial?.workspaceId === id) return [id, trial.way] as const;
        const { answers, calendar } = await answersIn(db, orgId, id);
        return [id, wayFrom(answers, calendar)] as const;
      }),
    ),
  );
}

export const wayOf = async (db: Db, orgId: string, workspaceId: string): Promise<DeskWay> => (await waysOf(db, orgId, [workspaceId])).get(workspaceId)!;

/** When a desk asks whoever asked again, if they say nothing: as its type says, else as its Playbook does. */
export async function chaseAt(db: Db, orgId: string, workspaceId: string, priority: unknown, now: number, follow?: FollowUp): Promise<number> {
  const { rules, calendar } = await wayOf(db, orgId, workspaceId);
  const ms = spanOf(followed(rules, follow, calendar.dayHours).chase, isHigh(priority));
  return calendar.after(now, ms) ?? now + ms;
}
