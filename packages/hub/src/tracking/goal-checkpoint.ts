/**
 * A checkpoint's own arithmetic (VAN-3161), pure: which round of a
 * checkpoint a day falls in and when that round is due, what a computed
 * field says of a goal in the estate's own words, a person's overall
 * percent by review weight, and what a goal's `checkpoint` events fold to.
 */
import { fractions } from './goal-parts.ts';
import type { GoalView } from './goal.ts';
import type { Confidence } from './goal-owner.ts';
import type { Checkpoint, CheckpointField, FieldMap } from './goal-settings.ts';

const DAY = 86_400_000;
const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The Monday of a day's week. */
export function mondayOf(day: string): string {
  const at = Date.parse(`${day}T00:00:00Z`);
  return iso(at - ((new Date(at).getUTCDay() + 6) % 7) * DAY);
}

/** The round of a checkpoint a day falls in: a yearly one's is the year, a weekly one's the Monday of the week. */
export const occurrenceOf = (c: Pick<Checkpoint, 'every'>, year: number, day: string): string => (c.every === 'week' ? mondayOf(day) : String(year));

/** Whether a round is one this checkpoint has: a year for a yearly one, a Monday for a weekly one. */
export const isOccurrence = (c: Pick<Checkpoint, 'every'>, occurrence: string): boolean => (c.every === 'week' ? /^\d{4}-\d{2}-\d{2}$/.test(occurrence) && mondayOf(occurrence) === occurrence : /^\d{4}$/.test(occurrence));

/** The day a round is due: the month and day of its year, the month's last day when none is named; a weekly round's Friday. */
export function dueOf(c: Pick<Checkpoint, 'due' | 'every'>, occurrence: string): string {
  if (c.every === 'week' || !c.due) return iso(Date.parse(`${occurrence}T00:00:00Z`) + 4 * DAY);
  const year = Number(occurrence);
  const last = new Date(Date.UTC(year, c.due.month, 0)).getUTCDate();
  return iso(Date.UTC(year, c.due.month - 1, Math.min(c.due.day ?? last, last)));
}

/** The facts of a goal a computed field may read. */
export interface GoalFacts {
  /** Its progress, 0 to 100. */
  readonly percent?: number | undefined;
  readonly value?: number | undefined;
  readonly target?: number | undefined;
  readonly unit?: string | undefined;
  /** Its state's id. */
  readonly state: string;
  readonly confidence?: Confidence | undefined;
  readonly title: string;
  readonly weight?: number | undefined;
  readonly category?: string | undefined;
}

const amount = (n: number, unit?: string): string => `${n.toLocaleString('en-US')}${unit ? ` ${unit}` : ''}`;

/** The line of a map a fact falls on: the greatest `from` at or under a number, or the `is` that matches a word. */
function mapped(map: readonly FieldMap[], fact: number | string): string | undefined {
  if (typeof fact === 'string') return map.find((m) => m.is !== undefined && m.is.toLowerCase() === fact.toLowerCase())?.says;
  return [...map].filter((m) => m.from !== undefined && m.from <= fact).sort((a, b) => b.from! - a.from!)[0]?.says;
}

/** What a computed field says of a goal: its fact through the field's map, or as it stands; nothing while the goal has no such fact. */
export function computed(f: Pick<CheckpointField, 'reads' | 'map'>, g: GoalFacts): string | undefined {
  if (!f.reads) return undefined;
  const fact: number | string | undefined = f.reads === 'percent' ? g.percent : f.reads === 'value' ? g.value : f.reads === 'target' ? g.target : f.reads === 'weight' ? g.weight : g[f.reads];
  if (fact === undefined) return undefined;
  const said = f.map ? mapped(f.map, fact) : undefined;
  if (said !== undefined) return said;
  if (typeof fact === 'string') return fact;
  if (f.reads === 'percent') return `${Math.round(fact)}%`;
  return amount(fact, f.reads === 'weight' ? undefined : g.unit);
}

/** A person's overall percent: their goals' percents by review weight, the same when none is weighted; nothing while none is measured. */
export function overallPercent(goals: readonly { readonly percent?: number | undefined; readonly weight?: number | undefined }[]): number | undefined {
  const measured = goals.filter((g) => g.percent !== undefined);
  const parts = fractions(measured.map((g) => g.weight));
  return measured.length && parts.length ? Math.round(measured.reduce((t, g, i) => t + g.percent! * parts[i]!, 0) * 10) / 10 : undefined;
}

/** One `checkpoint` event of a goal, as the log keeps it. */
export interface KeptEvent {
  readonly at: string;
  readonly fields: Readonly<Record<string, string>>;
  /** A job wrote it from the record; absent for the person's own words, or an agent's at their ask. */
  readonly draft?: true | undefined;
  readonly sent?: true | undefined;
}

/** One field of a round as it stands. */
export interface KeptField {
  readonly text: string;
  /** A job drafted it and the person has not written over it. */
  readonly draft: boolean;
  readonly at: string;
}

/** What one round of a checkpoint holds for a goal. */
export interface Kept {
  readonly fields: Readonly<Record<string, KeptField>>;
  /** When the person marked it sent, and whether they changed a field since. */
  readonly sent?: { readonly at: string; readonly changed: boolean };
}

/** A round's events folded, oldest first: the newest words win, and a draft never takes the place of a field its person wrote. */
export function keptOf(events: readonly KeptEvent[]): Kept {
  const fields: Record<string, KeptField> = {};
  let sent: { at: string; changed: boolean } | undefined;
  for (const e of events) {
    for (const [id, text] of Object.entries(e.fields)) {
      if (e.draft && fields[id] && !fields[id].draft) continue;
      fields[id] = { text, draft: e.draft === true, at: e.at };
    }
    if (e.sent) sent = { at: e.at, changed: false };
    else if (sent && !e.draft && Object.keys(e.fields).length) sent = { ...sent, changed: true };
  }
  return { fields, ...(sent ? { sent } : {}) };
}

/** A goal's facts, from its state and its progress as a reader sees it. */
export function factsOf(s: { readonly title: string; readonly state: string; readonly weight?: number | undefined; readonly category?: string | undefined }, g: Pick<GoalView, 'progress' | 'measure' | 'confidence'>): GoalFacts {
  return { percent: g.progress !== undefined ? Math.round(g.progress * 1000) / 10 : undefined, value: g.measure.current, target: g.measure.target, unit: g.measure.unit, state: s.state, confidence: g.confidence?.level, title: s.title, weight: s.weight, category: s.category };
}

/** The days a number a person sets by hand stays fresh. */
export const STALE_DAYS = 30;

/** Why a goal's number should be looked at before its checkpoint goes anywhere, in words; nothing while it is fresh. A number a source or a rollup keeps is always fresh. */
export function staleText(g: Pick<GoalView, 'basis' | 'measure'>, day: string): string | undefined {
  if (g.basis === 'none') return 'nothing measures it yet';
  if (g.basis !== 'measure' || g.measure.how !== 'manual') return undefined;
  const last = g.measure.last?.slice(0, 10);
  if (!last) return 'it was never measured';
  const days = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${last}T00:00:00Z`)) / DAY);
  return days > STALE_DAYS ? `its number was last measured ${last}, ${days} days ago` : undefined;
}
