/**
 * The Desk, the hub's home (VAN-5017): the queue of what waits on the reader
 * by what they must do, the review stage with the selected row drawn on what
 * it changes, and the Floor of their agents at work. On a phone it is one
 * review card at a time, with what comes next under it. Every row is a link
 * to the Desk with that row open, so the page works without a script; the
 * script (desk-script.ts) opens rows in place and runs the acts.
 */
import type { Desk, DeskRow, Lane } from '../desk/queue.ts';
import { ageOf, LANES, LANE_WORD } from '../desk/queue.ts';
import type { Mine } from '../tracking/mine.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { keyChip, segmented, systemFace } from './grammar.ts';
import { ring, seal, forWhom, noticeParts, spoken } from './marks.ts';
import { floorCard, money } from './floor-card.ts';
import { spendOf, type FloorRun } from '../floor/read.ts';
import { RAIL } from './shell-rail.ts';
import { askerLine } from './desk-stage.ts';
import { jobsSection, type DeskJobs } from './desk-jobs.ts';
import { plural } from './library.ts';
import { loadText } from '../people/load.ts';
import type { NotificationRow } from '../notify/notify.ts';

export type DeskTab = Lane | 'all' | 'mentioned';

/** How long a notice stays on the Desk. */
const TOLD_DAYS = 7;
/** The most notices the Desk lists. */
const TOLD_SHOWN = 8;

/** What the hub told the reader this week, folded: news, never an act, so it sits under the queue. Notices about one thing fold into its newest. */
export function toldSection(rows: readonly NotificationRow[], now: number): string {
  const folded = new Map<string, { readonly x: NotificationRow; readonly n: ReturnType<typeof noticeParts>; count: number }>();
  for (const x of rows.filter((t) => now - t.created_at.getTime() < TOLD_DAYS * 86_400_000)) {
    const n = noticeParts(spoken(forWhom(x.title)));
    const id = n.key || x.title;
    const had = folded.get(id);
    if (had) had.count++;
    else folded.set(id, { x, n, count: 1 });
  }
  if (!folded.size) return '';
  const items = [...folded.values()].slice(0, TOLD_SHOWN).map(({ x, n, count }) => `<li><span class="dq-told-t">${escapeHtml(n.outcome)}</span><span class="dq-told-w">${escapeHtml(`${n.key ? `${n.said ? `${n.said} ` : ''}${n.key}` : n.said || spoken(forWhom(x.body.split('\n')[0] ?? ''))}${count > 1 ? `, ${count} notices` : ''}`)}</span><time datetime="${x.created_at.toISOString()}">${escapeHtml(ageOf(x.created_at.toISOString(), now))}</time></li>`);
  return `<details class="dq-told"><summary>${ico('chat', 14)}Updates<span>${folded.size}</span></summary><ul>${items.join('')}</ul></details>`;
}

/** The reader's runs for the Floor column, and who reads it. */
export interface DeskFloor {
  readonly working: readonly FloorRun[];
  readonly stopped: readonly FloorRun[];
  readonly reader: string;
}

export interface DeskView {
  readonly desk: Desk;
  readonly mine: Mine;
  readonly floor: DeskFloor;
  /** What the hub told the reader lately. */
  readonly told?: readonly NotificationRow[];
  /** What jobs did for the reader (VAN-5022). */
  readonly jobs?: DeskJobs;
  readonly tab: DeskTab;
  /** The open row's id. */
  readonly open?: string;
  /** The stage already drawn for the open row. */
  readonly stage: string;
  readonly names: (slug: string) => string;
  readonly now?: number;
}

/** The rows a tab lists. */
export function rowsOf(desk: Desk, tab: DeskTab): readonly DeskRow[] {
  return tab === 'all' ? desk.rows : tab === 'mentioned' ? desk.mentioned : desk.rows.filter((r) => r.lane === tab);
}

/** The Desk's address with a tab and a row open. */
export function deskHref(tab: DeskTab, open?: string): string {
  const p = new URLSearchParams();
  if (tab !== 'all') p.set('tab', tab);
  if (open) p.set('open', open);
  const q = p.toString();
  return q ? `/?${q}` : '/';
}

function markOf(r: DeskRow): string {
  switch (r.form) {
    case 'record':
      return seal('proposed');
    case 'conflict':
      return `<span class="dq-pair">${seal('proposed')}${seal('proposed')}</span>`;
    case 'proposal':
      return ring('proposed');
    case 'approval':
      return systemFace(r.key, 'sm');
    case 'mention':
      return `<span class="dq-ico">${ico('at', 14)}</span>`;
    case 'stale':
      return `<span class="dq-ico">${ico('link', 14)}</span>`;
    case 'due':
      return `<span class="dq-ico">${ico('clock', 14)}</span>`;
    case 'unproven':
      return ring('done');
    case 'freed':
      return ring('not-started');
    default:
      return ring('in-progress');
  }
}

/** One row: its mark, its lane, its key, what it asks, who wants it, and how long it has waited. */
function row(r: DeskRow, tab: DeskTab, open: string | undefined, now: number): string {
  const key = r.form === 'approval' ? `<span class="dq-src">from ${escapeHtml(r.key)}</span>` : r.also ? `${keyChip(r.key, r.keyHref)}<span class="dq-and">and</span>${keyChip(r.also.key, r.also.href)}` : keyChip(r.key, r.keyHref);
  const cur = r.id === open ? ' aria-current="true"' : '';
  return `<li class="dq-row"${cur} data-row="${escapeHtml(r.id)}"><span class="dq-mark">${markOf(r)}</span><span class="dq-top"><span class="dq-lane lane-${r.lane}">${LANE_WORD[r.lane]}</span>${key}<span class="dq-what">${escapeHtml(r.what)}</span><time datetime="${escapeHtml(r.at)}">${escapeHtml(ageOf(r.at, now))}</time></span><a class="dq-open" href="${escapeHtml(deskHref(tab, r.id))}" data-stage="/desk/stage?row=${encodeURIComponent(r.id)}">${escapeHtml(r.title)}</a><span class="dq-who">${askerLine(r.who)}<span class="dq-where">${escapeHtml(r.where)}</span></span></li>`;
}

/** The tabs: All, Decide, Approve, Answer, Check, each with its count. */
function tabs(d: Desk, tab: DeskTab): string {
  const lanes: readonly (Lane | 'all')[] = ['all', ...LANES];
  return segmented('What waits on you', lanes.map((l) => ({ label: l === 'all' ? 'All' : LANE_WORD[l], count: d.counts[l], href: deskHref(l), pressed: tab === l || (tab === 'mentioned' && l === 'all') })));
}

/** The Floor column: the reader's agents at work now, then the ones that stopped before they finished, each as the Floor card. */
export function floorColumn(f: DeskFloor, jobs = ''): string {
  const spend = spendOf([...f.working, ...f.stopped]).map((x) => money(x.amount, x.currency)).join(', ');
  const head = `<header class="df-head">${ico('floor', 16)}<h2>Floor</h2><span>${f.working.length ? `${f.working.length} at work` : 'nobody at work'}</span>${spend ? `<span class="df-spend">${escapeHtml(spend)}</span>` : ''}<a class="link" href="${RAIL.floor}">All runs</a></header>`;
  const cards = (runs: readonly FloorRun[]): string => (runs.length ? `<div class="fcards">${runs.map((r) => floorCard(r, { reader: f.reader })).join('')}</div>` : '');
  const none = !f.working.length && !f.stopped.length ? '<p class="df-none">No agents are working. Open an item and hand it to an agent.</p>' : '';
  return `<aside class="df" aria-label="Floor" data-live="floor">${jobs}${head}${cards(f.working)}${f.stopped.length ? `<h3 class="df-sub">Stopped before it finished</h3>${cards(f.stopped)}` : ''}${none}</aside>`;
}

export function deskBody(v: DeskView): string {
  const now = v.now ?? Date.now();
  const d = v.desk;
  const list = rowsOf(d, v.tab);
  const at = Math.max(0, list.findIndex((r) => r.id === v.open));
  const head = `<header class="dq-head"><h1>${d.counts.all ? `${d.counts.all} ${d.counts.all === 1 ? 'waits' : 'wait'} on you` : 'Nothing waits on you'}</h1><span class="dq-sub"><span class="dq-of">${list.length ? `${at + 1} of ${list.length}` : ''}</span></span></header>`;
  const filter = v.tab === 'all' || v.tab === 'mentioned' ? (d.mentioned.length ? `<p class="dq-filter">${v.tab === 'mentioned' ? `<a class="link" href="/">${ico('left', 12)}Everything that waits</a><span>${plural(d.mentioned.length, 'mention')}, no reply needed</span>` : `<a class="link" href="${deskHref('mentioned')}">${ico('at', 12)}Mentions, no reply needed ${d.mentioned.length}</a>`}</p>` : '') : '';
  const note = d.more ? `<p class="dq-more">${ico('chevron', 12)}${escapeHtml(`${d.more} more not shown`)}</p>` : '';
  const elsewhere = v.mine.elsewhere?.error ? `<p class="dq-more" role="status">${ico('warn', 12)}${escapeHtml(`Approvals from other systems are not shown: ${v.mine.elsewhere.error}.`)}</p>` : '';
  const empty = list.length ? '' : `<p class="dq-none">${v.tab === 'all' ? 'Nothing waits on you.' : v.tab === 'mentioned' ? 'No mentions here.' : `Nothing to ${LANE_WORD[v.tab as Lane].toLowerCase()}.`}</p>`;
  const load = v.mine.load.open ? `<p class="dq-load${v.mine.load.over ? ' over' : ''}" title="Your open items, against how fast you usually finish.">${escapeHtml(`Your load: ${loadText(v.mine.load)}${v.mine.load.over ? '. More than you usually finish soon.' : ''}`)}</p>` : '';
  const queue = `<section class="dq" aria-label="Queue" data-live="queue">${head}${tabs(d, v.tab)}${filter}${list.length > 1 ? '<h2 class="dq-next">Up next</h2>' : ''}<ol class="dq-list" aria-label="${escapeHtml(v.tab === 'all' ? 'Everything that waits on you' : v.tab === 'mentioned' ? 'Mentions, no reply needed' : LANE_WORD[v.tab])}">${list.map((r) => row(r, v.tab, v.open, now)).join('')}</ol>${empty}${note}${elsewhere}${v.tab === 'all' ? toldSection(v.told ?? [], now) : ''}${load}</section>`;
  return `<div class="desk" data-tab="${escapeHtml(v.tab)}"><div class="ds" id="desk-stage" aria-live="polite">${v.stage}</div>${queue}${floorColumn(v.floor, v.jobs ? jobsSection(v.jobs, now) : '')}</div>`;
}
