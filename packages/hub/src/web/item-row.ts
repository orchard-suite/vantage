/**
 * One item as a row of a flat list, for lists drawn without groups, such as
 * a saved query: its ring, its title, its key and why it is there, and its
 * due pill and day. Styles are look-rows.ts.
 */
import type { Row } from '../tracking/read.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import { calendarDay } from '../day.ts';
import { itemUrl } from './work-views.ts';
import { lookOf, type Look } from '../tracking/look.ts';

export interface FlatRow {
  readonly key: string;
  readonly url: string;
  readonly title: string;
  readonly cls: Row['class'];
  readonly look: Look;
  readonly workspace: string;
  /** Its owner's address, when it has one. */
  readonly owner?: string;
  /** The agent working on it, and whether it beats now. */
  readonly agent?: { readonly shown: AgentShown; readonly now: boolean };
  readonly due?: { readonly tone: 'bad' | 'warn'; readonly text: string; readonly date: string };
  readonly updated: { readonly at: string; readonly day: string };
}

export function flatRowOf(r: Row): FlatRow {
  const due = r.due?.overdue ? { tone: 'bad' as const, text: 'Overdue', date: r.due.date } : r.due?.soon ? { tone: 'warn' as const, text: 'Due soon', date: r.due.date } : undefined;
  return {
    key: r.key,
    url: itemUrl(r.workspace, r.key),
    title: r.title,
    cls: r.class,
    look: lookOf({ class: r.class, grade: r.grade, live: !!r.run || r.holders.length > 0 }),
    workspace: r.workspace,
    ...(r.owner ? { owner: r.owner } : {}),
    ...(r.run ? { agent: { shown: r.agentShown ?? { label: 'an agent' }, now: r.beats === true } } : {}),
    ...(due ? { due } : {}),
    updated: { at: r.updated, day: calendarDay(r.updated) },
  };
}
