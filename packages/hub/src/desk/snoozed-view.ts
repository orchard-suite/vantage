/**
 * The Desk and lists as the reader sees them with their snoozes (VAN-3141).
 * Snoozes are read when the page is, never folded into the worker's row,
 * so one that runs out returns the item at once, with no job to wake it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Mine, MineList } from '../tracking/mine.ts';
import type { Row } from '../tracking/read.ts';
import type { DeskParts } from './read.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { ITEM_FORMS, type DeskRow } from './queue.ts';
import { choicesOf, snoozesOf, type Snoozed } from './snooze.ts';

/** The space a row about one item sits in. */
export function spaceOf(row: DeskRow, workspaces: readonly AccessibleWorkspace[]): AccessibleWorkspace | undefined {
  const slug = ITEM_FORMS.has(row.form) ? /^\/w\/([^/]+)\/work\//.exec(row.keyHref)?.[1] : undefined;
  return slug ? workspaces.find((w) => w.slug === decodeURIComponent(slug)) : undefined;
}

/** What a row's card offers to snooze it with: its space's choices; none for a row about no item. */
export function snoozeOf(row: DeskRow, workspaces: readonly AccessibleWorkspace[]): { readonly snooze?: readonly string[] } {
  const ws = spaceOf(row, workspaces);
  return ws ? { snooze: choicesOf(ws.settings).map((c) => c.label) } : {};
}

/** The reader's own work without what they snoozed, and what they snoozed, soonest back first. */
export async function snoozeMine(ctx: AppContext, p: Principal, m: Mine, parts?: Pick<DeskParts, 'freed'>): Promise<Mine> {
  const w = m.waiting;
  const asks = (r: Row): boolean => (w.why[r.key] ?? []).includes('answer its question') || w.approvals.includes(r.key);
  const urgent = new Set([...m.due.rows, ...m.stopped.rows].map((r) => r.key));
  // An item snoozes itself only when it asks nothing else of the reader.
  const candidates = [...new Set([...m.owned.rows, ...w.rows.filter((r) => !asks(r)), ...(parts?.freed ?? [])].map((r) => r.key))].filter((k) => !urgent.has(k));
  const { now: snoozed, back } = await snoozesOf(ctx.dbRead, p, candidates);
  if (!snoozed.size && !back.size) return m.snoozed ? { ...m, snoozed: [] } : m;
  // An item back from a snooze comes back as new: its row reads from when it came back.
  const fresh = (r: Row): Row => {
    const at = back.get(r.key);
    return at && at > r.updated ? { ...r, updated: at } : r;
  };
  const keep = (l: MineList): MineList => {
    const rows = l.rows.filter((r) => !snoozed.has(r.key)).map(fresh);
    return { rows, total: l.total - (l.rows.length - rows.length) };
  };
  const waitRows = keep(w);
  return {
    ...m,
    owned: keep(m.owned),
    watched: keep(m.watched),
    due: keep(m.due),
    waiting: { ...w, ...waitRows },
    // One that follows its work has no day, so it sorts last.
    snoozed: [...snoozed.values()].sort((a: Snoozed, b: Snoozed) => (a.until ?? '~').localeCompare(b.until ?? '~')),
  };
}

/** The Desk's other lists without what the reader snoozed; an ask back from a snooze began to wait again when it came back. */
export function snoozeParts<P extends Pick<DeskParts, 'freed' | 'orphan' | 'since'>>(parts: P, m: Mine): P {
  const hidden = new Set((m.snoozed ?? []).map((s) => s.key));
  // Only a row back from a snooze reads from an instant; any other reads from a day.
  const back = m.waiting.rows.flatMap((r) => (r.updated.includes('T') ? [[r.key, r.updated] as const] : []));
  const since = back.length && parts.since ? { since: new Map([...parts.since, ...back]) } : {};
  const keep = (rows: readonly Row[]): readonly Row[] => (hidden.size ? rows.filter((r) => !hidden.has(r.key)) : rows);
  return { ...parts, ...since, freed: keep(parts.freed), orphan: keep(parts.orphan) };
}
