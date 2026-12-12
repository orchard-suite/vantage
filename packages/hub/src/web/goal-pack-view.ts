/**
 * A person's pack for a round of a checkpoint, as its page draws it
 * (VAN-3161): each goal with its fields, then the person's own,
 * every one with the text to copy into the estate's review system. A
 * drafted field names where its person's change goes; a manager's page
 * names none, so it changes nothing. Pure, so the browser draws it.
 */
import { packHref } from '../tracking/checkpoint-read.ts';
import type { Pack, PackField } from '../tracking/goal-pack.ts';
import { itemUrl } from './work-page.ts';

/** One field of the page: what the pack holds, and for a field its person may change, what a change sends. */
export interface PackFieldModel extends PackField {
  /** The item that keeps the field's words; absent for a computed field, and for a reader who changes nothing. */
  readonly keptOn?: string;
}

export interface PackGoalModel {
  readonly key: string;
  readonly url: string;
  readonly title: string;
  /** The workspace that keeps it. */
  readonly where: string;
  readonly weight?: number;
  readonly fields: readonly PackFieldModel[];
  /** The day its round was sent, and whether a field changed since. */
  readonly sent?: { readonly day: string; readonly changed: boolean };
  /** Why its number wants a look first. */
  readonly stale?: string;
  /** At a weekly check-in: its owner has not said how sure they are of it this week. */
  readonly unsure?: true;
  /** A field waits for a draft, and nothing was noted or measured since the last checkpoint to write it from. */
  readonly silent?: true;
}

export interface PackModel {
  /** The person's name, as the page head says it. */
  readonly name: string;
  readonly title: string;
  readonly checkpoint: string;
  readonly round: string;
  readonly due: string;
  /** Where the person pastes it. */
  readonly system?: string;
  readonly weekly: boolean;
  readonly readOnly: boolean;
  /** The person's goals for the round's year. */
  readonly goalsHref: string;
  /** The task that asks for the round: its key and page, whether it is done, and for its person the state that marks it done. */
  readonly ask?: { readonly key: string; readonly url: string; readonly done: boolean; readonly to?: string };
  readonly own: readonly PackFieldModel[];
  readonly goals: readonly PackGoalModel[];
  readonly sent: number;
  readonly closed: number;
  /** At a weekly check-in: the goals that need nothing this week. */
  readonly quiet: number;
  /** The checkpoints of the review year, to turn to another. */
  readonly rounds: readonly { readonly name: string; readonly href: string; readonly current: boolean }[];
}

/** The page of a person's pack; `doneState` is the state that marks its ask done, for its person only. */
export function packModel(v: Pack, year: number, doneState?: string): PackModel {
  const kept = (f: PackField, on: string | undefined): PackFieldModel => (f.how === 'computed' || v.readOnly || !on ? f : { ...f, keptOn: on });
  const c = v.checkpoint;
  return {
    name: v.person.name,
    title: `${v.readOnly ? `${v.person.name}'s` : 'My'} ${c.name}${c.every ? `, week of ${v.occurrence}` : ` ${v.occurrence}`}`,
    checkpoint: c.id,
    round: v.occurrence,
    due: v.due,
    ...(c.system ? { system: c.system } : {}),
    weekly: c.every !== undefined,
    readOnly: v.readOnly,
    goalsHref: `/w/${encodeURIComponent(v.workspace)}/goals?year=${year}`,
    ...(v.ask ? { ask: { key: v.ask.key, url: itemUrl(v.workspace, v.ask.key), done: v.ask.done, ...(doneState && !v.ask.done && !v.readOnly ? { to: doneState } : {}) } } : {}),
    own: v.own.map((f) => kept(f, v.ask && !v.ask.done ? v.ask.key : undefined)),
    goals: v.goals.map((g) => ({
      key: g.key,
      url: itemUrl(g.workspace, g.key),
      title: g.title,
      where: g.workspace,
      ...(g.weight !== undefined ? { weight: g.weight } : {}),
      fields: g.fields.map((f) => kept(f, g.key)),
      ...(g.sent ? { sent: { day: g.sent.at.slice(0, 10), changed: g.sent.changed } } : {}),
      ...(g.stale ? { stale: g.stale } : {}),
      ...(g.unsure ? { unsure: true as const } : {}),
      ...(g.silent ? { silent: true as const } : {}),
    })),
    sent: v.sent,
    closed: v.closed,
    quiet: v.quiet,
    // Another checkpoint opens at its own round for today; this one keeps the round it shows.
    rounds: v.checkpoints.map((x) => ({ name: x.name, href: x.id === c.id ? packHref(v.workspace, x.id, v.occurrence) : `/w/${encodeURIComponent(v.workspace)}/goals/pack/${encodeURIComponent(x.id)}`, current: x.id === c.id })),
  };
}
