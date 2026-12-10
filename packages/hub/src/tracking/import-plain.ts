/**
 * A plain import (VAN-3154): tickets brought with no mapping of their
 * states land on the base for people's work, each tracker state placed on
 * the state of that base that says the same thing, and its type, priority,
 * and labels on the labels that say the same. A value it cannot place is
 * answered as unmapped, as any mapping's is. A tracker's project that keeps
 * its own workflow brings a mapping and cuts over with it (VAN-3076).
 */
import type { Ticket } from '@vantage/connectors';
import type { Mapping } from './import-map.ts';
import { onPeopleWork, type KindRow } from './kinds.ts';

/** A tracker's word for a state, to the state of the base for people's work it means; any other word is matched to a state's own name. */
const SAME: Readonly<Record<string, string>> = {
  open: 'todo',
  new: 'todo',
  selected: 'todo',
  'selected for development': 'todo',
  started: 'in-progress',
  doing: 'in-progress',
  'in development': 'in-progress',
  review: 'review',
  'code review': 'review',
  closed: 'done',
  resolved: 'done',
  complete: 'done',
  completed: 'done',
  fixed: 'done',
  cancelled: 'canceled',
  "won't do": 'canceled',
  "won't fix": 'canceled',
  duplicate: 'canceled',
  declined: 'canceled',
  rejected: 'canceled',
};

/** A tracker's word for a type, to the type it means; an epic or a subtask is the hub's parent and part, so it keeps no type. */
const SAME_TYPE: Readonly<Record<string, string>> = { task: 'task', bug: 'bug', defect: 'bug', story: 'story', 'user story': 'story', feature: 'story', improvement: 'task', chore: 'task' };

/** A tracker's word for a priority, to the root's priority it means; no priority keeps the label empty. */
const SAME_PRIORITY: Readonly<Record<string, string>> = { highest: 'highest', urgent: 'highest', blocker: 'highest', critical: 'highest', high: 'high', major: 'high', medium: 'medium', normal: 'medium', low: 'low', minor: 'low', lowest: 'lowest', trivial: 'lowest' };

/** The tracker fields a plain import reads beside the state: its type field, a priority, and its labels. */
const PRIORITY_FIELDS = ['Priority', 'priority'];
const TAG_FIELDS = ['Labels', 'labels', 'Tags', 'tags'];

const plain = (s: string): string => s.toLowerCase().replace(/[-_\s]+/g, ' ').trim();

/** The state a tracker's state lands on, or undefined when nothing says the same. */
export function sameState(kind: Pick<KindRow, 'definition'>, from: string): string | undefined {
  const word = plain(from);
  const byName = kind.definition.states.find((s) => plain(s.id) === word || plain(s.text) === word);
  if (byName) return byName.id;
  const same = SAME[word];
  return same !== undefined && kind.definition.states.some((s) => s.id === same) ? same : undefined;
}

/** The mapping with every state, type, priority, and tag it leaves unplaced, for a kind on the base for people's work, placed by its words; a kind on any other base keeps the mapping as it is. */
export function plainMapping(m: Mapping, kind: KindRow | undefined, tickets: readonly Ticket[]): Mapping {
  if (!kind || !onPeopleWork(kind.definition)) return m;
  const own = { ...(m.states[kind.address] ?? {}) };
  const values = (field: string): string[] => [...new Set(tickets.flatMap((t) => { const v = t.fields[field]; return v?.type === 'choice' ? v.values : []; }))];
  for (const from of values(m.state)) {
    if (from in own) continue;
    const to = sameState(kind, from);
    if (to !== undefined) own[from] = to;
  }
  const words = (field: string, same: Readonly<Record<string, string>>) => Object.fromEntries(values(field).flatMap((v) => (same[plain(v)] ? [[v, same[plain(v)]!]] : [])));
  const labels = { ...m.labels };
  const field = (names: readonly string[]) => names.find((n) => !(n in labels) && tickets.some((t) => t.fields[n]));
  const type = m.type && !Object.keys(m.kinds).length ? m.type : undefined;
  if (type && !(type in labels)) labels[type] = { label: 'type', values: words(type, SAME_TYPE) };
  const priority = field(PRIORITY_FIELDS);
  if (priority) labels[priority] = { label: 'priority', values: words(priority, SAME_PRIORITY) };
  const tags = field(TAG_FIELDS);
  if (tags) labels[tags] = { label: 'tags' };
  const out: Mapping = { ...m, labels, states: { ...m.states, [kind.address]: own } };
  // The type field fills the type label; with no kinds to pick, it picks none.
  if (type) delete out.type;
  return out;
}
