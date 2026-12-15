/**
 * The Changes room's model (VAN-5048 point 4): the organization's acts as
 * sentences, people apart from machines, by day; filters by who, kind of
 * act, workspace, and day; and an Undo on each act whose inverse holds.
 */
import type { AppContext } from '../context.ts';
import { dayOf, dayText } from '../day.ts';
import { kindWord, verbOf } from './change-words.ts';
import { changeOptions, clockText, dayBounds, machineHours, peopleActs, type ChangesAsk } from './changes-data.ts';
import type { Act, ChangesFilter, ChangesModel, Day, Fold } from './changes-shape.ts';

const WEEK = 7 * 86_400_000;
/** How many acts by people, and machine hours, the room lists. */
export const CHANGES_LISTED = 200;

/** The filter a request's query names, kept only where it names something real. */
export function changesFilter(q: (name: string) => string | undefined): ChangesFilter {
  const pick = (name: string): string | undefined => q(name)?.trim() || undefined;
  const day = pick('day');
  return {
    ...(pick('who') ? { who: pick('who')! } : {}),
    ...(pick('kind') ? { kind: pick('kind')! } : {}),
    ...(pick('workspace') ? { workspace: pick('workspace')! } : {}),
    ...(day && dayBounds(day) ? { day } : {}),
  };
}

/** A day as a heading reads it: Today, Yesterday, Tue, Dec 8. */
const dayLabel = (day: string, today: string): string => {
  const t = dayText(day, today);
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
};

const byDay = <T extends { readonly at: string }>(rows: readonly T[], today: string): Day<T>[] => {
  const days: Day<T>[] = [];
  for (const r of rows) {
    const day = dayOf(new Date(r.at));
    const last = days[days.length - 1];
    if (last?.day === day) (last.rows as T[]).push(r);
    else days.push({ day, label: dayLabel(day, today), rows: [r] });
  }
  return days;
};

export async function changesModel(ctx: AppContext, orgId: string, reader: string, seesAreas: boolean, filter: ChangesFilter, now = new Date()): Promise<ChangesModel> {
  const db = ctx.dbRead;
  const bounds = filter.day ? dayBounds(filter.day) : undefined;
  const window = bounds ?? { since: new Date(now.getTime() - WEEK) };
  const options = await changeOptions(db, orgId, {
    reader,
    seesAreas,
    ...window,
    limit: CHANGES_LISTED,
  });
  // A kind is a word in the filter; it may stand for more than one name (a connector and its source).
  const kinds = filter.kind ? options.kinds.filter((k) => kindWord(k) === filter.kind) : undefined;
  const ask: ChangesAsk = {
    reader,
    seesAreas,
    ...filter,
    ...window,
    ...(kinds ? { kinds: kinds.length ? kinds : ['-'] } : {}),
    limit: CHANGES_LISTED,
  };
  const [people, machines] = await Promise.all([peopleActs(db, orgId, ask), machineHours(db, orgId, ask)]);
  const today = dayOf(now);
  const acts = people.acts.map((a): Act => ({
    id: a.id,
    at: a.at.toISOString(),
    clock: clockText(a.at),
    who: a.who,
    ...(a.via ? { via: a.via } : {}),
    verb: a.whom ? verbOf(a.what).replace('someone', a.whom) : verbOf(a.what),
    ...(a.target ? { target: a.target } : {}),
    ...(a.undo ? { undo: a.undo } : {}),
  }));
  const folds = machines.map((m): Fold => ({
    at: m.hour.toISOString(),
    hour: clockText(m.hour),
    source: m.source,
    verb: verbOf(m.what),
    n: m.n,
    failed: m.failed,
  }));
  const words = [...new Set(options.kinds.map(kindWord))].sort();
  return {
    filter,
    options: {
      who: options.people.map((p) => ({ value: p.id, label: p.label })),
      kind: words.map((w) => ({ value: w, label: w })),
      workspace: options.workspaces.map((w) => ({
        value: w.id,
        label: w.label,
      })),
    },
    window: filter.day ? dayLabel(filter.day, today) : 'The last 7 days',
    people: byDay(acts, today),
    machines: byDay(folds, today),
    more: people.more,
  };
}
