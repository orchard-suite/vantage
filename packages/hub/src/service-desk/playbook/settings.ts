/**
 * The Playbook answers that are settings of their space (VAN-3223): who may
 * ask, and how soon its groups of askers are answered and solved. One home
 * for each: an answer writes the setting, the space's settings show it, and
 * what someone sets there is what the Playbook says.
 */
import type { Lane } from '@vantage/model';
import { addFiler, dropFiler } from '../../filers.ts';
import { maybe, type Db } from '../../db/db.ts';
import { HOUR_MS } from '../../time/working.ts';
import { spaceLanes, type LanedSpace } from '../../tracking/lanes.ts';
import { lengthMs, type Length } from './words.ts';
import { questionOf, type Answer } from './questions.ts';

const TARGETS = { answer: 'answer', solve: 'resolve' } as const;
type Promised = keyof typeof TARGETS;
/** The questions a space's groups of askers answer. */
export const LANE_QUESTIONS = Object.keys(TARGETS) as readonly Promised[];
type LaneTarget = (typeof TARGETS)[Promised];

const hoursOf = (pick: string, dayHours: number): number | undefined => (pick === 'none' ? undefined : lengthMs(pick, dayHours) / HOUR_MS);

/** The time the lanes of a space all promise, and whether they differ. */
const promisedBy = (lanes: readonly Lane[], what: Promised): { readonly same: boolean; readonly hours?: number } => {
  const all = lanes.map((l) => l.targets?.[TARGETS[what]]);
  return { same: all.every((h) => h === all[0]), ...(all[0] !== undefined ? { hours: all[0] } : {}) };
};

/** What a space's settings answer already, by question: only where they say one thing that a question offers. A working day is as long as the desk's own. */
export function settledIn(space: LanedSpace | undefined, dayHours: number): readonly (readonly [string, string])[] {
  if (!space) return [];
  const lanes = spaceLanes(space);
  return LANE_QUESTIONS.flatMap((q) => {
    const p = promisedBy(lanes, q);
    const choice = p.same && p.hours !== undefined ? questionOf(q)!.choices.find((c) => hoursOf(c.id, dayHours) === p.hours) : undefined;
    return choice ? [[q, choice.id] as const] : [];
  });
}

/** What a space's settings say that no choice does: one time the question does not offer, or a time for each group, in words. */
export function ownTime(space: LanedSpace | undefined, dayHours: number, question: string): { readonly all: Length } | { readonly each: string } | undefined {
  if (!space || !(question in TARGETS)) return undefined;
  const lanes = spaceLanes(space);
  const p = promisedBy(lanes, question as Promised);
  if (p.same && (p.hours === undefined || settledIn(space, dayHours).some(([q]) => q === question))) return undefined;
  if (p.same) return { all: `${p.hours!}h` };
  return { each: lanes.map((l) => `${l.name}: ${l.targets?.[TARGETS[question as Promised]] !== undefined ? `${l.targets[TARGETS[question as Promised]]} hours` : 'no promise'}`).join(', ') };
}

/** Whether the whole organization may ask this space. */
export const asksAll = async (db: Db, orgId: string, workspaceId: string): Promise<boolean> => !!(await maybe(db, "select 1 as x from filers where workspace_id = $1 and subject_kind = 'org' and subject_id = $2", [workspaceId, orgId]));

const keepLanes = (tx: Db, spaceId: string, lanes: readonly Lane[]): Promise<unknown> => tx.query("update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{lanes}', $2::jsonb) where id = $1", [spaceId, JSON.stringify(lanes)]);

/** A lane that promises this time, or none. */
function promises(l: Lane, what: LaneTarget, hours: number | undefined): Lane {
  const { [what]: _, ...rest } = l.targets ?? {};
  const targets = hours === undefined ? rest : { ...rest, [what]: hours };
  const { targets: __, ...lane } = l;
  return Object.keys(targets).length ? { ...lane, targets } : lane;
}

/** Writes an answer that is a setting of its space, in the caller's transaction; any other answer has none to write. */
export async function writeSetting(tx: Db, orgId: string, space: LanedSpace & { readonly id: string }, dayHours: number, question: string, a: Answer): Promise<void> {
  if (question === 'who-asks') await (a.pick[0] === 'everyone' ? addFiler(tx, orgId, space.id, 'org', orgId) : dropFiler(tx, space.id, 'org', orgId));
  if (question in TARGETS) await keepLanes(tx, space.id, spaceLanes(space).map((l) => promises(l, TARGETS[question as Promised], hoursOf(a.pick[0]!, dayHours))));
}

/** Keeps each time a space promised in working days as many days, when a day of its desk grew or shrank. */
export async function carried(tx: Db, space: LanedSpace & { readonly id: string }, was: number, dayHours: number): Promise<void> {
  const settled = new Map(settledIn(space, was));
  if (!settled.size) return;
  await keepLanes(tx, space.id, spaceLanes(space).map((l) => LANE_QUESTIONS.reduce((lane, q) => (settled.has(q) ? promises(lane, TARGETS[q], hoursOf(settled.get(q)!, dayHours)) : lane), l)));
}
