/**
 * A person's own work page at /work, linked from the sidebar on every page:
 * what they own first, then what waits on them (items and proposed
 * records), what their agents work now, what of theirs is overdue or due soon, what they
 * watch, and the notices the hub sent them. It draws the Inbox's list and
 * pane (inbox.ts): a record or an item opens beside the list.
 */
import type { Mine, MineList } from '../tracking/mine.ts';
import type { Row } from '../tracking/read.ts';
import type { NotificationRow } from '../notify/notify.ts';
import { escapeHtml } from './html.ts';
import { clockOf } from '../day.ts';
import { ico } from './icons.ts';
import { conflictLine, elsewhereLines, group, itemLine, listPage, recordLine, runLines, staleLines, type Line, type SpaceNames } from './inbox.ts';
import { agentFace, forWhom, named, spoken } from './marks.ts';
import { plural, when } from './library.ts';
import { loadText } from '../people/load.ts';

function lines(l: MineList, why: (r: Row) => string): Line[] {
  return l.rows.map((r) => itemLine(r, why(r)));
}

function told(rows: readonly NotificationRow[], now: number): Line[] {
  return rows.map((n) => ({ href: '/settings/notifications', pane: false, mark: `<span class="ib-ico">${ico('chat', 14)}</span>`, title: spoken(forWhom(n.title)), why: spoken(forWhom(n.body.split('\n')[0] ?? '')), side: `<time datetime="${n.created_at.toISOString()}" title="${escapeHtml(clockOf(n.created_at))}">${escapeHtml(when(n.created_at, now))}</time>` }));
}

/** The page body; the route wraps it in the app frame. */
export function mineBody(m: Mine, notices: readonly NotificationRow[], now = Date.now(), names: SpaceNames = (slug) => slug): string {
  const w = m.waiting;
  const where = (r: Row): string => [names(r.workspace), r.owner ? `owner ${named(r.owner)}` : 'no owner'].join(' · ');
  const away = elsewhereLines(m.elsewhere, now);
  const waits = [...w.conflicts.rows.map(conflictLine), ...w.records.rows.map((r) => recordLine(r, names)), ...away.lines, ...lines(w, (r) => `${names(r.workspace)} · waits for you to ${(w.why[r.key] ?? ['look']).join(' or ')}`), ...staleLines(w.stale, names)];
  const running = runLines(m.running.rows, m.stopped.rows, names, (r, live) => agentFace(r.agent ?? 'An agent', live));
  const more = (l: MineList): number => l.total - l.rows.length;
  const head = `<header class="ib-head"><h1>My work</h1><p>${plural(m.owned.total, 'open item')} you own${m.running.total ? ` · ${plural(m.running.total, 'agent')} at work` : ''}</p>${m.load.open ? `<p class="mine-load${m.load.over ? ' over' : ''}" title="Open work items you own in every workspace, mirrored ones too, against the pace you finished items at">Your load: ${escapeHtml(loadText(m.load))}${m.load.over ? '. More than you can finish soon at your pace.' : ''}</p>` : ''}</header>`;
  const groups = [
    group('mine-own', 'You own', lines(m.owned, (r) => names(r.workspace)), more(m.owned)),
    group('mine-wait', 'Waits on you', waits, w.total + w.records.total - w.records.rows.length + w.conflicts.total - w.conflicts.rows.length - w.rows.length + away.more, undefined, away.note),
    group('mine-run', 'Your agents work now', running, more(m.running) + more(m.stopped)),
    group('mine-due', 'Overdue or due soon', lines(m.due, where), more(m.due)),
    group('mine-watch', 'You watch', lines(m.watched, where), more(m.watched)),
    group('mine-told', 'What the hub told you', told(notices, now)),
  ].join('');
  return listPage('My work', head, groups || '<p class="none-here"><b>Nothing here yet.</b> Items you own, hold, or watch show up here.</p>');
}
